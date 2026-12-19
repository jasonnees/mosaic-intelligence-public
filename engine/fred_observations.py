"""Server-only, single-page FRED observations for the six approved context series."""
from datetime import date
import hashlib
import json
import math
import os
import re
from threading import Lock
import time
from urllib.parse import urlencode
from zoneinfo import ZoneInfo

API_URL = 'https://api.stlouisfed.org/fred/series/observations'
FRED_ZONE = ZoneInfo('America/Chicago')
SERIES = frozenset({'NCBCEPNW', 'NCBCMDPNWMV', 'NCBCMDPMVCE', 'RTWEXBGS', 'BOPTEXP', 'BOPTIMP'})
LIMIT = 1200
MAX_BYTES = 256 * 1024
_lock = Lock()
_last_request = None


class FredError(ValueError):
    """Never include request URLs, library exceptions or response text."""
    def __init__(self, category, status=None):
        if category not in ('timeout', 'transport', 'identity', 'schema', 'http', 'size', 'request', 'key'):
            category = 'request'
        self.category = category
        self.status = status if type(status) is int and 100 <= status <= 599 else None
        super().__init__(category if self.status is None else f'{category} {self.status}')


def _pace():
    # Context requests run after the core refresh. Trade workers share this lock.
    global _last_request
    with _lock:
        if _last_request is not None:
            time.sleep(max(0, 0.6 - (time.monotonic() - _last_request)))
        _last_request = time.monotonic()


def _download(params):
    # The independent health workflow imports validators without requests installed.
    import requests
    _pace()
    with requests.get(API_URL, params=params, allow_redirects=False, stream=True, timeout=(8, 25),
                      headers={'Accept': 'application/json',
                               'User-Agent': 'MosaicIncome/0.1 (https://mosaicincome.com)'}) as response:
        # The observations JSON does not echo series_id. Bind to the exact request.
        if response.history or response.url != API_URL + '?' + urlencode(params):
            raise FredError('identity')
        if response.status_code != 200:
            raise FredError('http', response.status_code)
        if response.headers.get('Content-Type', '').split(';')[0].lower().strip() != 'application/json':
            raise FredError('identity')
        raw = bytearray()
        for chunk in response.iter_content(chunk_size=8192):
            if len(raw) + len(chunk) > MAX_BYTES:
                raise FredError('size')
            raw.extend(chunk)
        return raw


def _parse(raw, params):
    data = json.loads(raw)
    if not isinstance(data, dict) or 'error_code' in data:
        raise FredError('schema')
    expected = {k: v for k, v in params.items() if k not in ('api_key', 'series_id')}
    expected['order_by'] = 'observation_date'
    if any(type(data.get(k)) is not type(v) or data[k] != v for k, v in expected.items()):
        raise FredError('schema')
    if data.get('series_id', params['series_id']) != params['series_id']:
        raise FredError('identity')
    observations = data.get('observations')
    if (not isinstance(observations, list) or type(data.get('count')) is not int
            or not 0 < len(observations) == data['count'] <= LIMIT):
        raise FredError('schema')
    rows, previous = [], ''
    for row in observations:
        if (not isinstance(row, dict) or row.get('realtime_start') != params['realtime_start']
                or row.get('realtime_end') != params['realtime_end']
                or row.get('series_id', params['series_id']) != params['series_id']):
            raise FredError('schema')
        day, value = row.get('date'), row.get('value')
        if (not isinstance(day, str) or date.fromisoformat(day).isoformat() != day or day <= previous
                or not params['observation_start'] <= day <= params['observation_end']
                or not isinstance(value, str) or (value != '.' and (
                    not re.fullmatch(r'-?[0-9]+(?:\.[0-9]+)?', value) or not math.isfinite(float(value))))):
            raise FredError('schema')
        rows.append((day, value))
        previous = day
    return rows


def fetch_observations(series_id, *, as_of, start, digests=None):
    """Return ordered dates and original numeric strings, retaining FRED missing markers."""
    key = os.environ.get('FRED_API_KEY')
    if not key:
        raise FredError('key')
    if series_id not in SERIES or type(start) is not date or type(as_of) is not date or start > as_of:
        raise FredError('request')
    params = dict(series_id=series_id, realtime_start=as_of.isoformat(), realtime_end=as_of.isoformat(),
                  observation_start=start.isoformat(), observation_end=as_of.isoformat(),
                  sort_order='asc', units='lin', output_type=1, file_type='json',
                  limit=LIMIT, offset=0, api_key=key)
    try:
        import requests
    except ImportError:
        raise FredError('transport') from None
    try:
        raw = _download(params)
        rows = _parse(raw, params)
    except FredError:
        raise
    except requests.Timeout:
        raise FredError('timeout') from None
    except (requests.RequestException, OSError):
        raise FredError('transport') from None
    except (ValueError, TypeError, RecursionError, OverflowError):
        raise FredError('schema') from None
    if digests is not None:
        digests[series_id] = hashlib.sha256(raw).hexdigest()
    return rows
