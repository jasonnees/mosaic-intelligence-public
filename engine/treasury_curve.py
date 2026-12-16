"""Strict U.S. Treasury published par-curve CSVs (nominal and TIPS).

This is descriptive context, independent of the core catalog/watch quorums.
Dates refer to Treasury's rate observations, not file publication timestamps.
"""
from __future__ import annotations

import csv
import hashlib
from http.client import HTTPException
import io
import math
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlsplit

SOURCE = 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates'
METHODOLOGY = 'https://home.treasury.gov/policy-issues/treasury-borrowing/interest-rate-statistics/treasury-yield-curve-methodology'
FRESHNESS_DAYS = 7  # Operational allowance for weekends/holidays, not a publication deadline.
MAX_BYTES = 1024 * 1024
UNIT = '% annualized, bond-equivalent par yield'
SPECS = {
    'nominal': (('1 Mo', 1), ('1.5 Month', 1.5), ('2 Mo', 2), ('3 Mo', 3),
                ('4 Mo', 4), ('6 Mo', 6), ('1 Yr', 12), ('2 Yr', 24),
                ('3 Yr', 36), ('5 Yr', 60), ('7 Yr', 84), ('10 Yr', 120),
                ('20 Yr', 240), ('30 Yr', 360)),
    'real': (('5 YR', 60), ('7 YR', 84), ('10 YR', 120), ('20 YR', 240), ('30 YR', 360)),
}


def source_url(kind, year):
    type_name = 'daily_treasury_yield_curve' if kind == 'nominal' else 'daily_treasury_real_yield_curve'
    return f'{SOURCE}/daily-treasury-rates.csv/{year}/all?type={type_name}&field_tdr_date_value={year}&page&_format=csv'


def _date(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        raise ValueError('Invalid ISO date')
    return date.fromisoformat(value)


def _instant(value):
    stamp = datetime.fromisoformat(value)
    if stamp.tzinfo is None:
        raise ValueError('Timestamp requires timezone')
    return stamp


def _value(value, kind):
    if isinstance(value, bool) or not isinstance(value, (float, int)) or not math.isfinite(value):
        raise ValueError('Invalid yield')
    if not (-100 if kind == 'real' else 0) <= value <= 100:
        raise ValueError('Yield outside defensive bounds')
    return value


def parse_curve_csv(raw, kind, year, today):
    if not isinstance(raw, bytes) or len(raw) > MAX_BYTES:
        raise ValueError('Invalid Treasury response size')
    reader = csv.reader(io.StringIO(raw.decode('utf-8-sig')), strict=True)
    spec = SPECS[kind]
    header = next(reader, None)
    if header != ['Date', *(label for label, _ in spec)]:
        raise ValueError('Unexpected Treasury curve schema')
    rows = {}
    for cells in reader:
        if len(cells) != len(header) or not re.fullmatch(r'\d{2}/\d{2}/\d{4}', cells[0]):
            raise ValueError('Malformed Treasury row')
        observed = datetime.strptime(cells[0], '%m/%d/%Y').date()
        if observed.year != year or observed > today or observed.weekday() >= 5 or observed in rows:
            raise ValueError('Invalid or duplicate Treasury observation date')
        values = []
        for cell in cells[1:]:
            cell = cell.strip()
            if cell in ('', 'N/A'):
                values.append(None)
            else:
                # Treasury rates are decimal percentages, not proportions or basis points.
                if not re.fullmatch(r'-?\d+(?:\.\d+)?', cell):
                    raise ValueError('Malformed Treasury yield')
                values.append(_value(float(cell), kind))
        rows[observed] = values
    return [{'date': d.isoformat(), 'values': rows[d]} for d in sorted(rows)]


def fetch_curve_bytes(url):
    import requests
    # One bounded retry for a transport/server failure, not for malformed data
    # or permanent authentication / HTTP client errors.
    for attempt in range(2):
        try:
            with requests.get(url, timeout=(5, 20), stream=True) as response:
                response.raise_for_status()
                final = urlsplit(response.url)
                if final.scheme != 'https' or final.netloc != 'home.treasury.gov':
                    raise ValueError('Unexpected Treasury download host')
                raw = bytearray()
                for part in response.iter_content(16 * 1024):
                    raw.extend(part)
                    if len(raw) > MAX_BYTES:
                        raise ValueError('Treasury response exceeds size limit')
            return bytes(raw)
        except (requests.Timeout, requests.ConnectionError):
            if attempt:
                raise
        except requests.HTTPError as error:
            if attempt or error.response is None or error.response.status_code not in (502, 503, 504):
                raise


def build_curve_context(now, get=fetch_curve_bytes, offline=False):
    def load(task):
        kind, year = task
        url = source_url(kind, year)
        entry = {'kind': kind, 'year': year, 'source_url': url, 'retrieved': None,
                 'source_sha256': None, 'error': None, 'rows': []}
        if offline:
            entry['error'] = 'Offline preview; source not requested.'
            return entry
        try:
            raw = get(url)
            entry['rows'] = parse_curve_csv(raw, kind, year, now.date())
            entry['retrieved'] = datetime.now(timezone.utc).isoformat()
            entry['source_sha256'] = hashlib.sha256(raw).hexdigest()
        except (ValueError, TypeError, OSError, HTTPException, csv.Error):
            entry['error'] = 'Treasury download or schema could not be verified.'
        return entry

    tasks = [(kind, year) for kind in SPECS for year in (now.year - 1, now.year)]
    with ThreadPoolExecutor(max_workers=4) as pool:
        sources = list(pool.map(load, tasks))
    return {'schema': 1, 'generated': now.isoformat(), 'unit': UNIT,
            'sources': sources}


def assess_curve_context(payload, kind, now):
    """A failed current-year request never makes prior-year data current."""
    entries = [s for s in payload['sources'] if s['kind'] == kind]
    # Use release year, not viewing year: a December snapshot can be viewed Jan 1.
    release = _instant(payload['generated'])
    latest_source = next(s for s in entries if s['year'] == release.year)
    rows = sorted((r for source in entries for r in source['rows']), key=lambda r: r['date'])
    latest = rows[-1] if rows else None
    status = 'unavailable'
    if not latest_source['error'] and latest and any(v is not None for v in latest['values']):
        age = (now.date() - _date(latest['date'])).days
        if age < 0:
            status = 'unavailable'
        elif age > FRESHNESS_DAYS:
            status = 'late'
        elif any(v is None for v in latest['values']):
            status = 'partial'
        else:
            status = 'current'
    return {'status': status, 'latest_observation': latest['date'] if latest else None,
            'history_incomplete': any(s['error'] or not s['rows'] for s in entries if s is not latest_source)}


def validate_curve_context(payload, now, generated):
    if type(payload.get('schema')) is not int or payload.get('schema') != 1 or payload.get('generated') != generated or payload.get('unit') != UNIT:
        raise ValueError('Invalid curve release')
    release = _instant(generated)
    if release > now + timedelta(minutes=5):
        raise ValueError('Future curve release')
    sources = payload.get('sources')
    expected = {(kind, year) for kind in SPECS for year in (release.year - 1, release.year)}
    if not isinstance(sources, list) or len(sources) != len(expected) or {(s['kind'], s['year']) for s in sources} != expected:
        raise ValueError('Invalid curve source inventory')
    for s in sources:
        kind, year, rows = s['kind'], s['year'], s['rows']
        if type(year) is not int or s['source_url'] != source_url(kind, year) or not isinstance(rows, list) or len(rows) > 366:
            raise ValueError('Invalid curve metadata')
        if s['error'] is not None:
            if s['error'] not in ('Offline preview; source not requested.', 'Treasury download or schema could not be verified.') or rows or s['retrieved'] is not None or s['source_sha256'] is not None:
                raise ValueError('Failed curve request contains source data')
            continue
        if not isinstance(s['source_sha256'], str) or not re.fullmatch('[a-f0-9]{64}', s['source_sha256']):
            raise ValueError('Curve source digest missing')
        retrieved = _instant(s['retrieved'])
        if not release <= retrieved <= now + timedelta(minutes=5):
            raise ValueError('Curve retrieval timestamp invalid')
        dates = [_date(r['date']) for r in rows]
        if dates != sorted(set(dates)) or any(d.year != year or d > release.date() or d.weekday() >= 5 for d in dates):
            raise ValueError('Invalid curve history dates')
        for row in rows:
            values = row['values']
            if not isinstance(values, list) or len(values) != len(SPECS[kind]):
                raise ValueError('Curve maturity inventory mismatch')
            for value in values:
                if value is not None:
                    _value(value, kind)
    return True
