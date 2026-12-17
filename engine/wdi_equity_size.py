"""World Bank WDI listed domestic market cap / GDP, annual size context."""
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
import math
import re
import time

START = 1975
COUNTRIES = {'USA': ('US', 'United States'), 'WLD': ('1W', 'World'), 'JPN': ('JP', 'Japan'),
             'DEU': ('DE', 'Germany'), 'GBR': ('GB', 'United Kingdom'), 'CHN': ('CN', 'China'),
             'IND': ('IN', 'India')}
INDICATOR = 'CM.MKT.LCAP.GD.ZS'
TITLE = 'Market capitalization of listed domestic companies (% of GDP)'
URL = 'https://api.worldbank.org/v2/country/USA;WLD;JPN;DEU;GBR;CHN;IND/indicator/CM.MKT.LCAP.GD.ZS?format=json&per_page=500'
MAX_BYTES = 1_000_000
# Keep the two-attempt acquisition limit. A retry gets more time for the same
# official response instead of repeating the first attempt's 20-second limit.
READ_TIMEOUTS = (20, 45)
SOURCE = {'publisher': 'World Bank World Development Indicators (WDI)', 'original_source': 'World Federation of Exchanges (WFE)',
          'indicator': INDICATOR, 'name': TITLE, 'unit': '% of GDP', 'frequency': 'annual', 'url': URL,
          'metadata_url': 'https://databank.worldbank.org/metadataglossary/world-development-indicators/series/CM.MKT.LCAP.GD.ZS',
          'license': 'CC BY 4.0', 'license_url': 'https://datacatalog.worldbank.org/public-licenses#cc-by',
          'terms_url': 'https://www.worldbank.org/ext/en/legal/terms-conditions/datasets',
          'countries': {k: v[1] for k, v in COUNTRIES.items()}, 'first_year': START}
ERROR = 'Official WDI source unavailable or not verified.'
OFFLINE = 'Offline preview; source not fetched.'


def _number(v):
    return v is None or (type(v) in (int, float) and math.isfinite(v) and v >= 0)


def _day(v):
    d = date.fromisoformat(v)
    if d.isoformat() != v:
        raise ValueError('Noncanonical date')
    return d


def parse_source(raw, today):
    if len(raw) > MAX_BYTES:
        raise ValueError('Source exceeds byte budget')
    metadata, rows = json.loads(raw)
    if (not isinstance(metadata, dict) or not isinstance(rows, list) or metadata.get('sourceid') != '2'
            or type(metadata.get('page')) is not int or metadata['page'] != 1
            or type(metadata.get('pages')) is not int or metadata['pages'] != 1
            or type(metadata.get('total')) is not int or metadata['total'] != len(rows)
            or metadata.get('per_page') != 500 or len(rows) > 500 or not rows):
        raise ValueError('Source identity, pagination or coverage invalid')
    updated = _day(metadata['lastupdated'])
    if updated > today:
        raise ValueError('Collection update date is future')
    history = {cid: {} for cid in COUNTRIES}
    for row in rows:
        cid = row['countryiso3code']
        iso2, name = COUNTRIES[cid]
        year = row['date']
        if (row['indicator'] != {'id': INDICATOR, 'value': TITLE} or row['country'] != {'id': iso2, 'value': name}
                or row['unit'] != '' or row['obs_status'] != '' or not isinstance(year, str) or not re.fullmatch(r'\d{4}', year)):
            raise ValueError('Unexpected WDI observation identity or status')
        year = int(year)
        v = row['value']
        if (year < 1960 or year > today.year or (year == today.year and v is not None)
                or year in history[cid] or not _number(v)):
            raise ValueError('Invalid WDI observation year or value')
        history[cid][year] = v
    # Require whole, identical API timelines for all requested entities. Null
    # values are valid missing observations; absent rows inside the returned
    # timeline signal an incomplete response, not a historical zero.
    timelines = [sorted(rows) for rows in history.values()]
    first = timelines[0]
    if (not first or first[0] > START or first != list(range(first[0], first[-1]+1))
            or any(timeline != first for timeline in timelines) or first[-1] < today.year-1):
        raise ValueError('Incomplete WDI annual timeline')
    points = [{'year': year, **{cid: history[cid][year] for cid in COUNTRIES}}
              for year in range(START, today.year)]
    return points, updated.isoformat()


def blank(now, error):
    return {'schema': 1, 'generated': now.isoformat(), 'source': SOURCE, 'retrieved': None,
            'source_collection_updated': None, 'sha256': None, 'error': error, 'points': []}


def build_size_context(now, offline=False, get=None):
    if offline:
        return blank(now, OFFLINE)
    # The health monitor imports validation helpers using only the stdlib.
    import requests
    # Retry only a transient failure of the same approved endpoint. Do not
    # retry an identity, MIME or schema failure, or trust an alternate source.
    for attempt, read_timeout in enumerate(READ_TIMEOUTS, start=1):
        retry = False
        try:
            response = (get or requests.get)(URL, allow_redirects=False, timeout=(8, read_timeout))
            if response.url != URL or response.history:
                category = 'source_identity'
            elif response.status_code != 200:
                status = response.status_code
                retry = status in (408, 429) or 500 <= status <= 599
                category = 'transient_http_status' if retry else 'rejected_http_status'
            elif response.headers.get('Content-Type', '').split(';')[0].strip().lower() != 'application/json':
                category = 'source_mime'
            else:
                raw = response.content
                points, updated = parse_source(raw, now.date())
                return {**blank(now, None), 'retrieved': datetime.now(timezone.utc).isoformat(),
                        'source_collection_updated': updated, 'sha256': hashlib.sha256(raw).hexdigest(), 'points': points}
        except (requests.exceptions.SSLError, requests.exceptions.ProxyError):
            category = 'transport_security'
        except requests.exceptions.Timeout:
            retry = True
            category = 'transient_timeout'
        except (requests.exceptions.ConnectionError, requests.exceptions.ChunkedEncodingError):
            retry = True
            category = 'transient_transport'
        except requests.RequestException:
            category = 'rejected_transport'
        except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
            category = 'source_schema'
        # Fixed diagnostic categories only: never print exception contents,
        # headers, response bodies or unverified URLs.
        print(f'WDI equity source attempt {attempt}/2: {category}', flush=True)
        if not retry or attempt == 2:
            return blank(now, ERROR)
        time.sleep(2)


def assess_size(payload, now):
    expected = now.year - 1
    points = payload['points']
    latest = {cid: next((p['year'] for p in reversed(points) if p[cid] is not None), None) for cid in COUNTRIES}
    missing = [cid for cid in COUNTRIES if latest[cid] != expected]
    old = [cid for cid in missing if latest[cid] is None or expected-latest[cid] > 1]
    return {'expected_year': expected, 'latest_years': latest, 'missing_expected_year': missing,
            'old_or_no_observations': old, 'source_unavailable': not points}


def validate_size_context(payload, now, generated):
    if (payload.get('source') != SOURCE or type(payload.get('schema')) is not int
            or payload['schema'] != 1 or payload.get('generated') != generated):
        raise ValueError('Invalid WDI source or generation')
    generation = datetime.fromisoformat(generated)
    if generation.tzinfo is None or generation > now + timedelta(minutes=5):
        raise ValueError('Invalid WDI generation')
    points = payload['points']
    if not isinstance(points, list):
        raise ValueError('Invalid WDI history')
    if not points:
        if (payload['error'] not in (ERROR, OFFLINE)
                or any(payload[k] is not None for k in ('retrieved', 'source_collection_updated', 'sha256'))):
            raise ValueError('Unverified WDI source evidence')
        return
    checked = datetime.fromisoformat(payload['retrieved'])
    if (payload['error'] is not None or not re.fullmatch(r'[a-f0-9]{64}', payload['sha256'])
            or checked.tzinfo is None or not generation <= checked <= now + timedelta(minutes=5)
            or _day(payload['source_collection_updated']) > generation.date()):
        raise ValueError('Invalid WDI source evidence')
    if (len(points) != generation.year - START or any(type(p['year']) is not int or p['year'] != START+i
            or set(p) != {'year', *COUNTRIES} or not all(_number(p[cid]) for cid in COUNTRIES)
            for i,p in enumerate(points))):
        raise ValueError('Invalid WDI common annual periods or values')
