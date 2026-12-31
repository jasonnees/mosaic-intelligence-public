"""Reconcile Monthly Treasury Statement Tables 9 and 3 in integer US cents.

Table 9 groups receipts by source and net outlays by function. Table 3
independently reports the signed balance. Budget estimates are excluded.
"""
from calendar import monthrange
from datetime import date
from decimal import Decimal
import re


API = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/'
OVERVIEW = 'https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/'
PERIODS = {'month': 'current_month_rcpt_outly_amt', 'fytd': 'current_fytd_rcpt_outly_amt'}
SUMMARY = {'receipts': 'Total Receipts', 'outlays': 'Total Outlays',
           'balance': 'Surplus (+) or Deficit (-)'}
# The social-insurance heading has three children. Do not sum headers or totals.
LAYOUT = {
    'receipts': ('1.1', '1.2', '1.3.1', '1.3.2', '1.3.3', '1.4', '1.5', '1.6', '1.7'),
    'outlays': tuple(f'2.{i}' for i in range(1, 20)),
}
TOTALS = {'receipts': '1.8', 'outlays': '2.20'}


def _cents(value):
    if not isinstance(value, str) or not re.fullmatch(r'-?[0-9]{1,14}(?:\.[0-9]{1,2})?', value):
        raise ValueError('Expected a Treasury dollar amount with at most two decimals')
    cents = int(Decimal(value) * 100)
    if abs(cents) > 2**53 - 1:
        raise ValueError('Amount outside the exact browser integer range')
    return cents


def _rows(payload, number, end):
    rows, meta = payload['data'], payload['meta']
    if (not isinstance(rows, list) or not rows or meta['total-pages'] != 1 or
            meta['count'] != len(rows) or meta['total-count'] != len(rows)):
        raise ValueError('Incomplete MTS table')
    fiscal_year = end.year + int(end.month >= 10)
    if any(r['table_nbr'] != str(number) or r['record_date'] != end.isoformat() or
           r['record_fiscal_year'] != str(fiscal_year) for r in rows):
        raise ValueError('Mismatched Treasury statement or period')
    return rows


def reconcile(table9, table3, end, as_of):
    """Return signed components and totals. A partial or mixed statement is unusable."""
    if not isinstance(end, date) or end.day != monthrange(end.year, end.month)[1] or end >= as_of:
        raise ValueError('Expected an elapsed calendar month')
    detail = _rows(table9, 9, end)
    summary = _rows(table3, 3, end)
    by_code = {r['sequence_number_cd']: r for r in detail}
    expected = {'1', '1.3', '2', *TOTALS.values(), *LAYOUT['receipts'], *LAYOUT['outlays']}
    if len(by_code) != len(detail) or set(by_code) != expected:
        raise ValueError('Duplicate or changed Treasury hierarchy')
    if any(by_code[k]['data_type_cd'] != 'S' for k in ('1', '1.3', '2')):
        raise ValueError('Unrecognized Treasury section')
    controls = {}
    for key, name in SUMMARY.items():
        matches = [r for r in summary if r['classification_desc'] == name and
                   r['data_type_cd'] == 'T' and r['record_type_cd'] == 'SLB']
        if len(matches) != 1:
            raise ValueError('Missing or ambiguous Table 3 control')
        controls[key] = matches[0]
    periods = {}
    for period, field in PERIODS.items():
        totals = {key: _cents(row[field]) for key, row in controls.items()}
        if totals['receipts'] - totals['outlays'] != totals['balance']:
            raise ValueError('Signed Treasury balance does not reconcile')
        result = {'totals': totals}
        for side, keys in LAYOUT.items():
            total = by_code[TOTALS[side]]
            if total['data_type_cd'] != 'T' or _cents(total[field]) != totals[side]:
                raise ValueError('Tables 3 and 9 disagree')
            entries = []
            for key in keys:
                item = by_code[key]
                name = item['classification_desc']
                if (item['data_type_cd'] != 'D' or item['record_type_cd'] !=
                        ('RSG' if side == 'receipts' else 'F') or
                        not isinstance(name, str) or not name.strip() or len(name) > 160):
                    raise ValueError('Invalid Treasury category')
                entries.append({'id': key, 'label': name.strip(), 'cents': _cents(item[field])})
            if len({entry['label'] for entry in entries}) != len(entries):
                raise ValueError('Duplicate category')
            if sum(entry['cents'] for entry in entries) != totals[side]:
                raise ValueError('Treasury categories do not reconcile')
            result[side] = entries
        periods[period] = result
    return {'period_end': end.isoformat(), 'fiscal_year': end.year + int(end.month >= 10),
            'unit': 'USD cents', 'periods': periods}


def _fetch(url):
    from urllib.request import Request, build_opener, HTTPRedirectHandler

    class NoRedirect(HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    req = Request(url, headers={'User-Agent': 'Mosaic Income (mosaicincome.com)', 'Accept': 'application/json'})
    with build_opener(NoRedirect).open(req, timeout=10) as response:
        if response.status != 200 or response.geturl() != url:
            raise ValueError('Unexpected response')
        return response.read(500001)


def build_budget(now, offline=False, fetch=None):
    """Optional exhibit. Fetch only the latest statement and never fall back silently."""
    from http.client import HTTPException
    import hashlib
    import json
    from datetime import timezone

    base = {'schema': 1, 'generated': now.isoformat(), 'source': OVERVIEW, 'status': 'unavailable'}
    if offline:
        return base
    as_of = now.astimezone(timezone.utc).date()
    hashes = {}

    def get(query):
        raw = (fetch or _fetch)(API + query)
        if len(raw) > 500000:
            raise ValueError('Oversized Treasury response')
        hashes['latest' if '?fields=' in query else query.split('?')[0]] = hashlib.sha256(raw).hexdigest()
        return json.loads(raw)

    try:
        latest = get('mts_table_9?fields=record_date&sort=-record_date&page%5Bsize%5D=1')
        end = date.fromisoformat(latest['data'][0]['record_date'])
        if (as_of - end).days > 55 or end >= as_of:
            return base
        query = '?filter=record_date:eq:' + end.isoformat() + '&page%5Bsize%5D=1000'
        data = reconcile(get('mts_table_9' + query), get('mts_table_3' + query), end, as_of)
        return {**base, **data, 'status': 'available', 'sha256': hashes}
    except (HTTPException, OSError, ValueError, KeyError, IndexError, TypeError, OverflowError):
        return base


def valid_budget(budget, generated):
    """Recheck stored signed totals and source evidence before displaying a release."""
    try:
        if (budget['schema'] != 1 or budget['source'] != OVERVIEW or budget['generated'] != generated):
            return False
        if budget['status'] == 'unavailable':
            return set(budget) == {'schema', 'source', 'status', 'generated'}
        end = date.fromisoformat(budget['period_end'])
        age = (date.fromisoformat(generated[:10]) - end).days
        if (budget['status'] != 'available' or budget['unit'] != 'USD cents' or
                not 0 < age <= 55 or end.day != monthrange(end.year, end.month)[1] or
                budget['fiscal_year'] != end.year + int(end.month >= 10) or
                any(not re.fullmatch(r'[0-9a-f]{64}', budget['sha256'][key])
                    for key in ('latest', 'mts_table_3', 'mts_table_9'))):
            return False
        for period in PERIODS:
            data = budget['periods'][period]
            totals = data['totals']
            if any(type(totals[key]) is not int or abs(totals[key]) > 2**53-1 for key in SUMMARY):
                return False
            if totals['receipts'] - totals['outlays'] != totals['balance']:
                return False
            for name, codes in LAYOUT.items():
                rows = data[name]
                if (tuple(r['id'] for r in rows) != codes or
                        any(type(r['cents']) is not int or not isinstance(r['label'], str)
                            or not 1 <= len(r['label'].strip()) <= 160 for r in rows) or
                        len({r['label'] for r in rows}) != len(rows) or
                        sum(abs(r['cents']) for r in rows) > 2**53-1 or
                        sum(r['cents'] for r in rows) != totals[name]):
                    return False
        return True
    except (KeyError, TypeError, ValueError, AttributeError):
        return False
