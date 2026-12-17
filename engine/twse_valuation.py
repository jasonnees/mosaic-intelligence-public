"""Official TWSE after-hours valuation snapshot for fixed Taiwan local listings."""
from __future__ import annotations

import calendar
import csv
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
import errno
import hashlib
from http.client import HTTPException, IncompleteRead
import io
import math
import re
import socket
import ssl
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

URL = 'https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?response=open_data'
DATASET = 'https://data.gov.tw/en/datasets/11764'
LICENSE = 'https://data.gov.tw/en/license'
METHODOLOGY = 'https://www.twse.com.tw/en/trading/historical/bwibbu.html'
ATTRIBUTION = ('Securities and Futures Bureau, Financial Supervisory Commission, Executive Yuan, R.O.C. (2017 dataset publication); '
               'After-hours information Individual stock price-to-earnings ratio, dividend yield, and price-to-book ratio '
               '(search by date), dataset 11764; Taiwan Stock Exchange. Open Government Data License, version 1.0. '
               'Use is subject to the terms and conditions of that license.')
METHOD = ('Fixed, illustrative Taiwan Stock Exchange local listings (not ADRs, not a market index or representative sample). '
          'TWSE after-hours reported close is in TWD per share; there is no intraday quote. When a closing price is unavailable, '
          'TWSE may substitute a rule-determined price (Operating Rules Article 58-3, paragraph 2, item 2). The CSV does not establish '
          'whether a given price was substituted. P/E uses the exchange-reported price and reported earnings per share over '
          'the four most recent financial quarters; nonpositive EPS does not yield a P/E. '
          'P/B uses the most recently reported quarter book value per share. Dividend yield uses closing price and recent '
          'cash and stock dividends per share, as reported by TWSE. Dividend year and financial-report quarter are separate '
          'from the trading date; issuer financial reporting is not real time. The source may omit valuations or estimate them '
          'when standardized reporting is incomplete. Missing fields are not zero, and Mosaic does not infer the reason for each omission. '
          'These observations are descriptive, not return forecasts or recommendations.')
CADENCE = 'Trading-day after-hours snapshot'
# Lunar New Year closures can span multiple weekdays. No verified TWSE holiday
# calendar is available here; a conservative age window is not a daily SLA.
BUDGET = 14
FRESHNESS_NOTE = ('A 14-calendar-day age window allows extended exchange holidays; the exact expected session is not '
                  'calendar-assessed. Always read the trading date. A snapshot within this window is not proof of the latest trading session.')
TAIPEI = timezone(timedelta(hours=8))
MAX_BYTES = 2 * 1024 * 1024
MAX_ATTEMPTS = 2
MAX_RETRY_WAIT = 5
_RETRY_HTTP = frozenset({429, 500, 502, 503, 504})
_OFFLINE = 'Offline preview; source not requested.'
_LEGACY_ERROR = 'TWSE download or schema could not be verified.'
_RESPONSE_ERROR = 'TWSE source URL or response could not be verified.'
_HTTP_ERROR = 'TWSE returned a non-retryable HTTP response.'
_TLS_ERROR = 'TWSE TLS connection could not be verified.'
_TRANSPORT_ERROR = 'TWSE transport could not be verified.'
_TRANSIENT_ERROR = 'TWSE temporary connection or incomplete read.'
_RATE_ERROR = 'TWSE returned HTTP 429 (rate limited).'
_SERVER_ERROR = 'TWSE returned a retryable HTTP server error.'
_DEFERRED_ERROR = 'TWSE requested a retry interval outside the bounded retry policy.'
_MIME_ERROR = 'TWSE response was not the expected CSV content type.'
_SIZE_ERROR = 'TWSE source exceeded the CSV size limit.'
_SCHEMA_ERROR = 'TWSE CSV data or schema could not be verified.'
_EXHAUSTED = ' The two-attempt retry budget was exhausted.'
_ERROR_MESSAGES = frozenset({
    _OFFLINE, _LEGACY_ERROR, _RESPONSE_ERROR, _HTTP_ERROR, _TLS_ERROR, _TRANSPORT_ERROR,
    _TRANSIENT_ERROR, _RATE_ERROR, _SERVER_ERROR, _DEFERRED_ERROR, _MIME_ERROR, _SIZE_ERROR, _SCHEMA_ERROR,
    *[message + _EXHAUSTED for message in (_TRANSIENT_ERROR, _RATE_ERROR, _SERVER_ERROR)],
})
HEADERS = ('日期', '證券代號', '證券名稱', '收盤價', '殖利率(%)', '股利年度', '本益比', '股價淨值比', '財報年/季')
LISTINGS = {
    '2330': ('Taiwan Semiconductor Manufacturing (TSMC)', '台積電'),
    '2317': ('Hon Hai Precision Industry', '鴻海'),
    '2454': ('MediaTek', '聯發科'),
}
FIELDS = ('close_twd', 'yield_pct', 'dividend_year', 'pe', 'pb', 'report_quarter')
METADATA = dict(source_url=URL, dataset_url=DATASET, license_url=LICENSE, methodology_url=METHODOLOGY,
                attribution=ATTRIBUTION, method=METHOD, cadence=CADENCE, age_budget_days=BUDGET,
                freshness_note=FRESHNESS_NOTE, timezone='Asia/Taipei', currency='TWD')


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class _DownloadFailure(ValueError):
    """Only fixed, public-safe error labels cross the export boundary."""
    def __init__(self, reason, delay=None):
        super().__init__(reason)
        self.reason = reason
        self.delay = delay


def _retry_delay(headers, now):
    # Honor a short server-supplied wait, or defer instead of retrying early.
    values = headers.get_all('Retry-After', []) if headers is not None else []
    if not values:
        return 1
    if len(values) != 1:
        return None
    value = values[0].strip()
    if re.fullmatch(r'[0-9]+', value):
        normalized = value.lstrip('0') or '0'
        if len(normalized) > len(str(MAX_RETRY_WAIT)):
            return None
        delay = int(normalized)
    else:
        try:
            requested = parsedate_to_datetime(value)
            if requested.tzinfo is None:
                return None
            delay = math.ceil((requested - now).total_seconds())
        except (ValueError, TypeError, AttributeError, OverflowError):
            return None
    return max(1, delay) if delay <= MAX_RETRY_WAIT else None


def _http_failure(status, actual_url, headers):
    if actual_url != URL or 300 <= status < 400:
        return _DownloadFailure(_RESPONSE_ERROR)
    if status not in _RETRY_HTTP:
        return _DownloadFailure(_HTTP_ERROR)
    delay = _retry_delay(headers, datetime.now(timezone.utc))
    if delay is None:
        return _DownloadFailure(_DEFERRED_ERROR)
    return _DownloadFailure(_RATE_ERROR if status == 429 else _SERVER_ERROR, delay)


def _network_failure(exc):
    underlying = exc.reason if isinstance(exc, URLError) else exc
    if isinstance(underlying, ssl.SSLError):
        return _DownloadFailure(_TLS_ERROR)
    if (isinstance(underlying, (TimeoutError, ConnectionError, IncompleteRead))
            or isinstance(underlying, socket.gaierror) and underlying.errno == socket.EAI_AGAIN
            or isinstance(underlying, OSError) and underlying.errno in {
                errno.ETIMEDOUT, errno.ECONNRESET, errno.ECONNABORTED, errno.ECONNREFUSED,
                errno.EPIPE, errno.ENETUNREACH, errno.EHOSTUNREACH,
            }):
        return _DownloadFailure(_TRANSIENT_ERROR, 1)
    return _DownloadFailure(_TRANSPORT_ERROR)


def _fetch_once(url):
    req = Request(url, headers={'User-Agent': 'MosaicIncome research (https://mosaicincome.com)'})
    try:
        with build_opener(_NoRedirect()).open(req, timeout=25) as response:
            if response.geturl() != URL:
                raise _DownloadFailure(_RESPONSE_ERROR)
            if response.status != 200:
                raise _http_failure(response.status, response.geturl(), response.headers)
            if response.headers.get_content_type() != 'text/csv':
                raise _DownloadFailure(_MIME_ERROR)
            # A bounded read can return fewer bytes than Content-Length without
            # raising IncompleteRead. Never parse a known incomplete download.
            lengths = response.headers.get_all('Content-Length', [])
            expected = None
            if lengths:
                if len(lengths) != 1 or response.headers.get('Transfer-Encoding') or not re.fullmatch(r'[0-9]+', lengths[0].strip()):
                    raise _DownloadFailure(_RESPONSE_ERROR)
                normalized = lengths[0].strip().lstrip('0') or '0'
                if len(normalized) > len(str(MAX_BYTES)) or int(normalized) > MAX_BYTES:
                    raise _DownloadFailure(_SIZE_ERROR)
                expected = int(normalized)
            raw = response.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise _DownloadFailure(_SIZE_ERROR)
        if expected is not None and len(raw) != expected:
            if len(raw) < expected:
                raise _DownloadFailure(_TRANSIENT_ERROR, 1)
            raise _DownloadFailure(_RESPONSE_ERROR)
        return raw
    except HTTPError as exc:
        try:
            failure = _http_failure(exc.code, exc.geturl(), exc.headers)
        finally:
            exc.close()
        raise failure from None
    except (OSError, HTTPException) as exc:
        raise _network_failure(exc) from None


def fetch_csv(url, *, wait=sleep):
    if url != URL:
        raise ValueError('Unapproved TWSE source URL')
    # The retry belongs to the verified download, not CSV parsing. A second
    # response is subject to the same endpoint, MIME, size and schema requirements.
    for attempt in range(MAX_ATTEMPTS):
        try:
            return _fetch_once(url)
        except _DownloadFailure as exc:
            if exc.delay is None:
                raise
            if attempt == MAX_ATTEMPTS - 1:
                raise _DownloadFailure(exc.reason + _EXHAUSTED) from None
            wait(exc.delay)


def _decimal(value, *, strictly_positive=False):
    if value == '':
        return None
    if not re.fullmatch(r'\d+(?:\.\d+)?', value):
        raise ValueError('Invalid TWSE numeric field')
    num = float(value)
    if not math.isfinite(num) or (strictly_positive and num <= 0):
        raise ValueError('Invalid TWSE numeric field')
    return num


def _report(value, trading):
    if value is None:
        return
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}Q[1-4]', value):
        raise ValueError('Invalid financial report quarter')
    y, m = int(value[:4]), int(value[-1]) * 3
    if y < 1900 or date(y, m, calendar.monthrange(y, m)[1]) > trading:
        raise ValueError('Future or invalid financial report quarter')


def _div_year(value, trading):
    if value is None:
        return
    if type(value) is not int or not 1912 <= value <= trading.year:
        raise ValueError('Future or invalid dividend year')


def _session(value, latest):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        raise ValueError('Invalid TWSE trading date')
    d = date.fromisoformat(value)
    if d.year < 2017 or d > latest or d.weekday() >= 5:
        raise ValueError('Unexpected TWSE trading date')
    return d


def _blank(code):
    return dict(code=code, name=LISTINGS[code][0], source_name=LISTINGS[code][1], listed=False,
                **dict.fromkeys(FIELDS))


def parse_twse(raw, today):
    if len(raw) > MAX_BYTES:
        raise ValueError('TWSE download exceeds size limit')
    reader = csv.reader(io.StringIO(raw.decode('utf-8-sig')), strict=True)
    if tuple(next(reader, [])) != HEADERS:
        raise ValueError('Unexpected TWSE CSV columns')
    session, codes, selected = None, set(), {}
    for row in reader:
        if len(row) != len(HEADERS):
            raise ValueError('Malformed TWSE row')
        day, code, name, close, dy, div, pe, pb, report = row
        if not re.fullmatch(r'\d{8}', day):
            raise ValueError('Invalid source trade date')
        d = _session(f'{day[:4]}-{day[4:6]}-{day[6:]}', today)
        if session is not None and d != session:
            raise ValueError('Mixed TWSE trading dates')
        session = d
        if not re.fullmatch(r'[0-9A-Z]{4,8}', code) or code in codes or not name.strip():
            raise ValueError('Duplicate or invalid TWSE security')
        codes.add(code)
        if code not in LISTINGS:
            continue
        if name != LISTINGS[code][1]:
            raise ValueError('TWSE security identity mismatch')
        if div and not re.fullmatch(r'\d{1,3}', div):
            raise ValueError('Invalid ROC dividend year')
        dividend_year = int(div) + 1911 if div else None
        report_quarter = report or None
        _report(report_quarter, d)
        _div_year(dividend_year, d)
        item = dict(_blank(code), listed=True, close_twd=_decimal(close, strictly_positive=True),
                    yield_pct=_decimal(dy), dividend_year=dividend_year,
                    pe=_decimal(pe, strictly_positive=True), pb=_decimal(pb, strictly_positive=True),
                    report_quarter=report_quarter)
        if ((item['pe'] is not None or item['pb'] is not None) and report_quarter is None
                or item['yield_pct'] is not None and dividend_year is None):
            raise ValueError('Missing TWSE denominator reference period')
        selected[code] = item
    if session is None:
        raise ValueError('Empty TWSE source')
    return session.isoformat(), len(codes), [selected.get(code, _blank(code)) for code in LISTINGS]


def build_twse(now, get=fetch_csv, offline=False, clock=lambda: datetime.now(timezone.utc)):
    payload = dict(schema=1, generated=now.isoformat(), **METADATA, trading_date=None,
                   source_row_count=0, source_sha256=None, retrieved=None, error=None,
                   listings=[_blank(code) for code in LISTINGS])
    if offline:
        payload['error'] = _OFFLINE
        return payload
    try:
        raw = get(URL)
        retrieved = clock()
        session, count, rows = parse_twse(raw, retrieved.astimezone(TAIPEI).date())
        payload.update(trading_date=session, source_row_count=count, listings=rows,
                       source_sha256=hashlib.sha256(raw).hexdigest(), retrieved=retrieved.isoformat())
    except _DownloadFailure as exc:
        payload['error'] = exc.reason if exc.reason in _ERROR_MESSAGES else _LEGACY_ERROR
    except (OSError, HTTPException) as exc:
        # A caller-supplied transport may raise directly; do not add an outer
        # retry that would compound the approved transport's two-attempt budget.
        payload['error'] = _network_failure(exc).reason if not isinstance(exc, HTTPError) else _HTTP_ERROR
    except (ValueError, UnicodeError, TypeError, OverflowError, csv.Error):
        payload['error'] = _SCHEMA_ERROR
    return payload


def _stamp(value):
    if not isinstance(value, str):
        raise ValueError('Invalid timestamp')
    d = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if d.tzinfo is None:
        raise ValueError('Unzoned timestamp')
    return d


def validate_twse(payload, now, generated):
    fields = {'schema', 'generated', *METADATA, 'trading_date', 'source_row_count', 'source_sha256',
              'retrieved', 'error', 'listings'}
    if (not isinstance(payload, dict) or set(payload) != fields
            or type(payload.get('schema')) is not int or payload['schema'] != 1
            or payload.get('generated') != generated
            or any(payload.get(k) != v for k, v in METADATA.items())
            or type(payload.get('age_budget_days')) is not int):
        raise ValueError('TWSE release or source metadata mismatch')
    start = _stamp(generated)
    if start > now + timedelta(minutes=2):
        raise ValueError('Future TWSE release')
    error, trading, retr = payload.get('error'), payload.get('trading_date'), payload.get('retrieved')
    digest, count = payload.get('source_sha256'), payload.get('source_row_count')
    rows = payload.get('listings')
    if not isinstance(rows, list) or len(rows) != len(LISTINGS):
        raise ValueError('Unexpected TWSE listing inventory')
    if type(count) is not int or count < 0:
        raise ValueError('Invalid TWSE source row count')
    if error is None:
        retrieved = _stamp(retr)
        if retrieved < start or retrieved > now + timedelta(minutes=2):
            raise ValueError('Invalid TWSE retrieval time')
        # Small timestamp skew is tolerated, but not a future Taipei trading date.
        # Near local midnight a skewed retrieval can otherwise advertise tomorrow's session.
        latest_date = min(retrieved.astimezone(TAIPEI).date(), now.astimezone(TAIPEI).date())
        session = _session(trading, latest_date)
        if count < 1 or not isinstance(digest, str) or not re.fullmatch(r'[0-9a-f]{64}', digest):
            raise ValueError('Unverified TWSE source')
    else:
        if not isinstance(error, str) or error not in _ERROR_MESSAGES or any(x is not None for x in (trading, retr, digest)) or count != 0:
            raise ValueError('Inconsistent TWSE failure')
        session = None
    for code, row in zip(LISTINGS, rows):
        blank = _blank(code)
        if (not isinstance(row, dict) or set(row) != set(blank)
                or any(row[k] != blank[k] for k in ('code', 'name', 'source_name'))
                or type(row['listed']) is not bool):
            raise ValueError('TWSE identity or fields mismatch')
        if not row['listed'] or session is None:
            if row != blank:
                raise ValueError('Unavailable TWSE row must remain null')
            continue
        for k in ('close_twd', 'yield_pct', 'pe', 'pb'):
            v = row[k]
            if v is not None and (type(v) not in (float, int) or not math.isfinite(v)
                                  or v < 0 or k != 'yield_pct' and v == 0):
                raise ValueError('Invalid TWSE value')
        _report(row['report_quarter'], session)
        _div_year(row['dividend_year'], session)
        if ((row['pe'] is not None or row['pb'] is not None) and row['report_quarter'] is None
                or row['yield_pct'] is not None and row['dividend_year'] is None):
            raise ValueError('Missing TWSE denominator reference period')
    if sum(r['listed'] for r in rows) > count:
        raise ValueError('TWSE source row count mismatch')
    return True


def assess_twse(payload, now):
    trading = payload.get('trading_date')
    age = (now.astimezone(TAIPEI).date() - date.fromisoformat(trading)).days if trading else None
    missing = [r['code'] for r in payload['listings'] if not r['listed']]
    missing_fields = {r['code']: [k for k in FIELDS if r[k] is None] for r in payload['listings'] if r['listed']}
    missing_fields = {k: v for k, v in missing_fields.items() if v}
    status = ('unavailable' if payload['error'] or age is None or age < 0 else 'late' if age > BUDGET
              else 'partial' if missing or missing_fields else 'within_window')
    state = dict(status=status, trading_date=trading, age_days=age, missing_listings=missing,
                 missing_fields=missing_fields, expected_session='not_calendar_assessed')
    if payload['error']:
        # Older releases may contain a generic failure; never expose arbitrary
        # upstream exception text or a forged payload label in health reports.
        state['source_error'] = payload['error'] if payload['error'] in _ERROR_MESSAGES else _LEGACY_ERROR
    return state
