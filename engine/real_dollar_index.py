"""Official monthly Board of Governors real broad dollar index via FRED.

A separate research companion, not a new core risk feed or watch rule.
"""
import csv
from datetime import date, datetime, timedelta, timezone
import hashlib
import io
import math
import os
import re
from zoneinfo import ZoneInfo

from fred_observations import API_URL, FRED_ZONE, FredError, fetch_observations

FIRST = date(2006, 1, 1)
MAX_AGE_DAYS = 70  # reference-month age budget; not a verified release calendar
MAX_BYTES = 100_000
MAX_MONTHS = 1200
ET = ZoneInfo('America/New_York')
SOURCE_URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=RTWEXBGS'
SOURCE = {
    'publisher': 'Board of Governors of the Federal Reserve System (US)',
    'distributor': 'FRED, Federal Reserve Bank of St. Louis',
    'series_id': 'RTWEXBGS',
    'url': 'https://fred.stlouisfed.org/series/RTWEXBGS',
    'csv_url': SOURCE_URL,
    'unit': 'Index Jan 2006=100',
    'frequency': 'monthly',
    'seasonal_adjustment': 'not seasonally adjusted',
    'method_url': 'https://www.federalreserve.gov/releases/H10/summary/default.htm',
    'reuse': 'Public Domain: Citation Requested',
    'history_from': FIRST.isoformat(),
    'freshness_budget_days': MAX_AGE_DAYS,
}
API_SOURCE = {k: v for k, v in SOURCE.items() if k != 'csv_url'}
API_SOURCE['api_url'] = API_URL
UNAVAILABLE = 'Official FRED source unavailable or not verified.'
OFFLINE = 'Offline preview; source not fetched.'


def month(value):
    d = date.fromisoformat(value)
    if d.isoformat() != value or d.day != 1:
        raise ValueError('Expected canonical monthly reference date')
    return d


def next_month(d):
    return date(d.year + (d.month == 12), d.month % 12 + 1, 1)


def month_list(last):
    d, result = FIRST, []
    while d <= last:
        if len(result) >= MAX_MONTHS:
            raise ValueError('Monthly coverage exceeds budget')
        result.append(d)
        d = next_month(d)
    return result


def valid_number(value):
    return type(value) in (int, float) and math.isfinite(value) and value > 0


def parse_source(raw, today):
    if not raw or len(raw) > MAX_BYTES:
        raise ValueError('Invalid FRED response size')
    rows = csv.reader(io.StringIO(raw.decode('utf-8-sig'), newline=''), strict=True)
    if next(rows, None) != ['observation_date', 'RTWEXBGS']:
        raise ValueError('Wrong FRED series or format')
    values = {}
    prior = None
    for row in rows:
        if len(row) != 2:
            raise ValueError('Malformed FRED row')
        d, raw_value = month(row[0]), row[1]
        if not FIRST <= d < today.replace(day=1) or (prior and d <= prior):
            raise ValueError('Future, duplicate or unordered monthly date')
        if raw_value in ('', '.'):
            value = None
        elif re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', raw_value) and valid_number(float(raw_value)):
            value = float(raw_value)
        else:
            raise ValueError('Invalid FRED observation')
        values[d], prior = value, d
    if not values or not any(v is not None for v in values.values()):
        raise ValueError('No usable FRED observations')
    # Preserve explicit and omitted months as null; never carry a prior level.
    return [{'date': d.isoformat(), 'value': values.get(d)} for d in month_list(prior)]


def _empty(now, error):
    return {'schema': 1, 'generated': now.isoformat(), 'source': SOURCE,
            'retrieved': None, 'sha256': None, 'error': error, 'points': []}


def build_real_dollar(now, offline=False, get=None):
    if offline:
        return _empty(now, OFFLINE)
    if get is None and os.environ.get('FRED_API_KEY'):
        digests = {}
        try:
            sid = SOURCE['series_id']
            rows = fetch_observations(sid, start=FIRST, as_of=now.astimezone(FRED_ZONE).date(), digests=digests)
            table = io.StringIO()
            writer = csv.writer(table)
            writer.writerow(['observation_date', sid])
            writer.writerows(rows)
            points = parse_source(table.getvalue().encode(), now.astimezone(ET).date())
            return {**_empty(now, None), 'source': API_SOURCE, 'retrieved': datetime.now(timezone.utc).isoformat(),
                    'sha256': digests[sid], 'points': points}
        except (ValueError, UnicodeError, csv.Error, OverflowError) as exc:
            reason = str(exc) if isinstance(exc, FredError) else 'validation'
            print(f'FRED real broad dollar unavailable ({reason})', flush=True)
            return {**_empty(now, UNAVAILABLE), 'source': API_SOURCE}
    try:
        import requests
    except ImportError:
        return _empty(now, UNAVAILABLE)
    try:
        with (get or requests.get)(SOURCE_URL, allow_redirects=False, timeout=(8, 25),
                                    stream=True, headers={'Accept': 'text/csv, application/csv',
                                    'User-Agent': 'MosaicIncome/0.1 (https://mosaicincome.com)'}) as response:
            if (response.url != SOURCE_URL or response.history or response.status_code != 200
                    or response.headers.get('Content-Type', '').split(';')[0].strip().lower()
                    not in ('text/csv', 'application/csv')):
                raise ValueError('FRED source identity not verified')
            raw = bytearray()
            for chunk in response.iter_content(chunk_size=8192):
                raw.extend(chunk)
                if len(raw) > MAX_BYTES:
                    raise ValueError('FRED response exceeds byte budget')
            points = parse_source(raw, now.astimezone(ET).date())
        return {**_empty(now, None), 'retrieved': datetime.now(timezone.utc).isoformat(),
                'sha256': hashlib.sha256(raw).hexdigest(), 'points': points}
    except (requests.RequestException, OSError, ValueError, UnicodeError, csv.Error, OverflowError):
        return _empty(now, UNAVAILABLE)


def _stamp(value):
    if not isinstance(value, str) or not re.fullmatch(
            r'\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)', value):
        raise ValueError('Invalid timestamp')
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def validate_real_dollar(data, now, generated):
    if (not isinstance(data, dict) or set(data) != {'schema', 'generated', 'source', 'retrieved', 'sha256', 'error', 'points'}
            or data.get('source') not in (SOURCE, API_SOURCE) or type(data.get('schema')) is not int
            or data['schema'] != 1 or data.get('generated') != generated):
        raise ValueError('Invalid real dollar source or generation')
    generation = _stamp(generated)
    if generation > now + timedelta(minutes=5):
        raise ValueError('Future generation')
    points = data['points']
    if not isinstance(points, list) or len(points) > MAX_MONTHS:
        raise ValueError('Invalid monthly points')
    if not points:
        if data['error'] not in (OFFLINE, UNAVAILABLE) or any(data[k] is not None for k in ('retrieved', 'sha256')):
            raise ValueError('Unverified source cannot have observation evidence')
        return
    if (data['error'] is not None or not isinstance(data['sha256'], str)
            or not re.fullmatch(r'[0-9a-f]{64}', data['sha256'])):
        raise ValueError('Missing source evidence')
    checked = _stamp(data['retrieved'])
    if not generation <= checked <= now + timedelta(minutes=5):
        raise ValueError('Invalid retrieval time')
    if any(not isinstance(p, dict) or set(p) != {'date', 'value'} for p in points):
        raise ValueError('Invalid monthly row')
    dates = [month(p['date']) for p in points]
    if (dates != month_list(dates[-1]) or dates[-1] >= generation.astimezone(ET).date().replace(day=1)
            or any(p['value'] is not None and not valid_number(p['value']) for p in points)
            or not any(p['value'] is not None for p in points)):
        raise ValueError('Invalid monthly source history')
    # A malformed but finite level must not produce nonfinite derived results.
    if (len(points) >= 13 and points[-1]['value'] is not None and points[-13]['value'] is not None
            and not math.isfinite(100 * (points[-1]['value'] / points[-13]['value'] - 1))):
        raise ValueError('Invalid twelve-month arithmetic')


def assess_real_dollar(data, now):
    points = data['points']
    if not points:
        return {'status': 'unavailable', 'latest_reference_month': None, 'reference_age_days': None,
                'latest_observation': None, 'age_days': None, 'missing_months': None, 'missing_prior_year': True, 'prior_year_date': None}
    latest = points[-1]
    latest_actual = next(p for p in reversed(points) if p['value'] is not None)
    today = now.astimezone(ET).date()
    reference_age = (today - month(latest['date'])).days
    age = (today - month(latest_actual['date'])).days
    missing = sum(p['value'] is None for p in points)
    previous = points[-13] if len(points) >= 13 else None
    prior_missing = previous is None or previous['value'] is None
    status = ('late' if age > MAX_AGE_DAYS else 'partial' if missing or len(points) < 13 else 'within_window')
    return {'status': status, 'latest_reference_month': latest['date'], 'reference_age_days': reference_age,
            'latest_observation': latest_actual['date'], 'age_days': age,
            'missing_months': missing, 'missing_prior_year': prior_missing,
            'prior_year_date': previous['date'] if previous else None}
