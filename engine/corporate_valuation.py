"""Federal Reserve Z.1 valuation context; quarterly aggregates, not index P/E."""
from __future__ import annotations

import csv
from datetime import date
import hashlib
from http.client import HTTPException
import io
import math
import os
import re
from urllib.parse import urlsplit
from urllib.request import urlopen

from fred_observations import API_URL, FRED_ZONE, FredError, fetch_observations
from research_context import make_metric, period_end, regular_points, utc_now, validate_context

PUBLISHER = 'Federal Reserve Board (Z.1), via FRED'
TABLE = 'https://www.federalreserve.gov/releases/Z1/current/html/S11_1_b.htm'
BASE = 'https://fred.stlouisfed.org/series/'
METRICS = {
    'NCBCEPNW': ('Market equity / net worth', '% of net worth', 'Domestic nonfinancial corporate business assets minus liabilities'),
    'NCBCMDPNWMV': ('Debt / net worth', '% of net worth', 'Domestic nonfinancial corporate business assets minus liabilities'),
    'NCBCMDPMVCE': ('Debt / market equity', '% of market equity', 'Domestic nonfinancial corporate business total equity at market value'),
}
CSV_URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=' + ','.join(METRICS)
BUDGET = 210  # Same conservative quarterly reference-period age budget as other research contexts.
MAX_BYTES = 1024 * 1024
REUSE = 'FRED Public Domain: Citation Requested; cite Federal Reserve Board (Z.1), via FRED.'
METHOD = ('Federal Reserve Z.1 S11.1.b (formerly B.103), lines 48–50. Domestic nonfinancial corporations, '
          'including publicly traded and closely held corporations; total equity includes foreign direct investment '
          'equity; debt is debt securities plus loans. Net worth is assets minus non-equity liabilities; nonfinancial assets use current-cost/market '
          'valuations, not solely historical accounting book value. Not S&P 500 P/E, public-stock price/book, '
          'a trading signal, or a return forecast. Quarterly amounts are period-end, not seasonally adjusted. '
          'FRED dates each quarterly observation at period start; Mosaic displays the actual quarter end. '
          'Sparse early history and unavailable measurements are left null. The CSV does not establish its original publication date.')
API_METHOD = METHOD.replace('The CSV', 'The API response')


def fetch_csv(url):
    with urlopen(url, timeout=30) as response:
        final = urlsplit(response.geturl())
        if final.scheme != "https" or final.netloc != "fred.stlouisfed.org":
            raise ValueError("Unexpected valuation download host")
        raw = response.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError('Z.1 download exceeds bounded size')
    return raw


def _ratio(value):
    if value.strip() in ('', '.'):
        return None
    v = float(value)
    if not math.isfinite(v) or v < 0:
        raise ValueError('Invalid Z.1 ratio')
    # Ratios are percentages of independently valued quantities, not shares.
    # Values exceeding 100 are legitimate; no scaling or clipping is performed.
    return v


def _check_identity(rows):
    """Verify the published ratios are consistent when all three are available."""
    for values in zip(*(rows[sid] for sid in METRICS)):
        dates = {p['date'] for p in values}
        if len(dates) != 1:
            raise ValueError('Z.1 date grids disagree')
        equity_net, debt_net, debt_equity = (p['value'] for p in values)
        if all(v is not None for v in (equity_net, debt_net, debt_equity)):
            # Allow modest publisher rounding, not a 100x unit or mismatched-vintage error.
            if not math.isclose(debt_net, equity_net * debt_equity / 100, rel_tol=1e-5, abs_tol=0.001):
                raise ValueError('Z.1 valuation identity mismatch')


def parse_valuation(raw, today):
    if len(raw) > MAX_BYTES:
        raise ValueError('Z.1 download exceeds bounded size')
    reader = csv.DictReader(io.StringIO(raw.decode('utf-8-sig')))
    headers = ['observation_date', *METRICS]
    if set(reader.fieldnames or []) != set(headers) or len(reader.fieldnames) != len(headers):
        raise ValueError('Unexpected Z.1 series inventory')
    points = {sid: {} for sid in METRICS}
    periods = set()
    for row in reader:
        if None in row or any(row[k] is None for k in headers):
            raise ValueError('Malformed Z.1 table row')
        raw_date = row['observation_date']
        if not re.fullmatch(r'\d{4}-(01|04|07|10)-01', raw_date):
            raise ValueError('Not a quarterly start date')
        start = date.fromisoformat(raw_date)
        end = period_end(f'{start.year:04d}Q{(start.month - 1) // 3 + 1}')
        if end.year < 1945 or end > today or end in periods:
            raise ValueError('Invalid, future or duplicate quarter')
        periods.add(end)
        for sid in METRICS:
            points[sid][end] = _ratio(row[sid])
    if not periods:
        raise ValueError('No Z.1 rows')
    rows = {sid: regular_points(values, 3) for sid, values in points.items()}
    _check_identity(rows)
    return rows


def _bundle_digest(digests):
    inventory = ''.join(f'{sid} {digests[sid]}\n' for sid in METRICS)
    return hashlib.sha256(inventory.encode('ascii')).hexdigest()


def _api_valuation(now):
    vintage = now.astimezone(FRED_ZONE).date()
    digests, series = {}, {}
    for sid in METRICS:
        series[sid] = fetch_observations(sid, start=date(1945, 1, 1), as_of=vintage, digests=digests)
    # Preserve gaps, but never pair values by position across different quarters.
    table = io.StringIO()
    writer = csv.writer(table)
    writer.writerow(['observation_date', *METRICS])
    for quarter in zip(*series.values(), strict=True):
        if len({day for day, _ in quarter}) != 1:
            raise ValueError('Different quarterly grids')
        writer.writerow([quarter[0][0], *(value for _, value in quarter)])
    return parse_valuation(table.getvalue().encode(), vintage), digests


def valuation_context(now, get=None, offline=False):
    use_api = not offline and get is None and bool(os.environ.get('FRED_API_KEY'))
    rows, digests, digest, retrieved, error = {}, {}, None, None, None
    try:
        if offline:
            raise ValueError('Offline preview')
        if use_api:
            rows, digests = _api_valuation(now)
            digest = _bundle_digest(digests)
        else:
            raw = (get or fetch_csv)(CSV_URL)
            rows = parse_valuation(raw, now.date())
            digest = hashlib.sha256(raw).hexdigest()
        retrieved = utc_now()
    except (ValueError, KeyError, TypeError, AttributeError, OverflowError, UnicodeError, OSError, HTTPException, csv.Error) as exc:
        if use_api:
            reason = str(exc) if isinstance(exc, FredError) else 'validation'
            print(f'FRED corporate valuation unavailable ({reason})', flush=True)
        rows, digests, digest = {}, {}, None
        error = 'Offline preview; source not requested.' if offline else 'Z.1 valuation download or schema could not be verified.'
    metrics = []
    for sid, spec in METRICS.items():
        metric = make_metric(sid, spec, rows.get(sid, []), PUBLISHER, now, BUDGET,
                             digest, error, BASE + sid, retrieved)
        metric.update(reuse=REUSE, download_url=API_URL if use_api else CSV_URL)
        if digests:
            metric['response_sha256'] = digests[sid]
        metrics.append(metric)
    return {'schema': 1, 'generated': now.isoformat(), 'method': API_METHOD if use_api else METHOD, 'metrics': metrics}


def validate_valuation(payload, now, generated):
    validate_context(payload, METRICS, now, generated)
    api = payload.get('method') == API_METHOD
    if not api and payload.get('method') != METHOD:
        raise ValueError('Valuation definition mismatch')
    rows, responses = {}, {}
    retrievals, digests, errors = set(), set(), set()
    for m in payload['metrics']:
        if (m.get('publisher'), m.get('source_url'), m.get('download_url'), m.get('cadence'),
            m.get('reuse'), m.get('publication_date')) != (
                PUBLISHER, BASE + m['id'], API_URL if api else CSV_URL, 'Quarterly', REUSE, None):
            raise ValueError('Valuation source metadata mismatch')
        if m['freshness_budget_days'] != BUDGET:
            raise ValueError('Valuation freshness budget mismatch')
        digest, error = m.get('source_sha256'), m.get('error')
        if error is None:
            if not isinstance(digest, str) or not re.fullmatch(r'[a-f0-9]{64}', digest):
                raise ValueError('Successful valuation source must have a verified digest')
        elif not isinstance(error, str) or not error.strip() or digest is not None:
            raise ValueError('Valuation retrieval failure must be explicit and unverified')
        if api and error is None:
            response_digest = m.get('response_sha256')
            if not isinstance(response_digest, str) or not re.fullmatch(r'[a-f0-9]{64}', response_digest):
                raise ValueError('Missing API response digest')
            responses[m['id']] = response_digest
        elif 'response_sha256' in m:
            raise ValueError('Unexpected API evidence')
        dates = [date.fromisoformat(p['date']) for p in m['points']]
        if any(d.year < 1945 or d.month not in (3, 6, 9, 12) for d in dates):
            raise ValueError('Valuation reference period mismatch')
        if dates and dates != [date.fromisoformat(p['date']) for p in regular_points({d: None for d in dates}, 3)]:
            raise ValueError('Valuation history grid must include gaps explicitly')
        rows[m['id']] = m['points']
        retrievals.add(m.get('retrieved'))
        digests.add(m.get('source_sha256'))
        errors.add(m.get('error'))
    if len(retrievals) != 1 or len(digests) != 1 or len(errors) != 1 or len({len(p) for p in rows.values()}) != 1:
        raise ValueError('Valuation snapshot does not share one retrieval')
    if responses and digests != {_bundle_digest(responses)}:
        raise ValueError('API response inventory mismatch')
    _check_identity(rows)
    return True
