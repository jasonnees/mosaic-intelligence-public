"""Dated context only. Never import these observations into live feeds or watches."""
from datetime import date, datetime
import hashlib
import json
import math
from pathlib import Path
import re

from corporate_valuation import METRICS, validate_valuation
from macro_sources import SOURCE_REGISTRY
from real_dollar_index import validate_real_dollar
from release_paths import release_id_for
from source_rights import WITHHELD_IDS

TRADE = {'exports': 'BOPTEXP', 'imports': 'BOPTIMP'}
ALLOWED = frozenset((*METRICS, *TRADE.values(), 'RTWEXBGS')) - WITHHELD_IDS
SEED = Path(__file__).parent / 'data' / 'reading_archive.json'
FIELDS = {'observed', 'value', 'retrieved', 'generated', 'payload_sha256'}


def validate_archive(rows, generated):
    """No arbitrary metadata, publisher URLs, held identifiers or rolling timestamps."""
    cutoff = datetime.fromisoformat(generated)
    if not isinstance(rows, dict) or not rows.keys() <= ALLOWED or cutoff.tzinfo is None:
        raise ValueError('Invalid archive inventory')
    for sid, row in rows.items():
        if not isinstance(row, dict) or row.keys() != FIELDS:
            raise ValueError('Invalid archive fields')
        d = date.fromisoformat(row['observed'])
        capture = datetime.fromisoformat(row['generated'])
        checked = datetime.fromisoformat(row['retrieved'])
        value = row['value']
        period_ok = ((d.month, d.day) in {(3, 31), (6, 30), (9, 30), (12, 31)}
                     if sid in METRICS else d.day == 1 and d < capture.date().replace(day=1))
        if (not period_ok or d.isoformat() != row['observed'] or d > capture.date()
                or capture.tzinfo is None or checked.tzinfo is None or capture > cutoff
                or checked < capture or (checked - capture).total_seconds() > 3600
                or (capture != cutoff and checked > cutoff)
                or type(value) not in (float, int) or not math.isfinite(value)
                or value < 0 or (sid not in METRICS and value == 0)
                or not re.fullmatch('[a-f0-9]{64}', row['payload_sha256'])):
            raise ValueError('Invalid archive evidence')
    return rows


def verify_file(raw, manifest, name):
    if hashlib.sha256(raw).hexdigest() != manifest['files'][name]:
        raise ValueError('Archive input digest mismatch')
    data = json.loads(raw)
    if (data['generated'] != manifest['generated']
            or manifest['release_id'] != release_id_for(data['generated'])):
        raise ValueError('Archive generation mismatch')
    return data


def capture(directory, manifest, now):
    """Extract only observed final points with verified release evidence."""
    rows = {}
    generated = manifest['generated']

    def read(name):
        return verify_file((directory / name).read_bytes(), manifest, name)

    def add(sid, point, retrieved, name, key='value'):
        if sid in ALLOWED and point and point[key] is not None:
            rows[sid] = dict(observed=point['date'], value=point[key], retrieved=retrieved,
                             generated=generated, payload_sha256=manifest['files'][name])

    valuation = read('corporate-valuation.json')
    validate_valuation(valuation, now, generated)
    for m in valuation['metrics']:
        if m['points'] and not m['error']:
            add(m['id'], m['points'][-1], m['retrieved'], 'corporate-valuation.json')
    dollar = read('real-dollar-index.json')
    validate_real_dollar(dollar, now, generated)
    if dollar['points']:
        add('RTWEXBGS', dollar['points'][-1], dollar['retrieved'], 'real-dollar-index.json')
    macro = read('macro-watch.json')
    for kind, sid in TRADE.items():
        key = 'trade:' + kind
        sources = [s for s in macro['sources'] if s['id'] == key]
        points = macro['series']['trade'].get(kind)
        if len(sources) != 1 or not points:
            continue
        source = sources[0]
        if (source.get('error') or source.get('status') not in ('current', 'late')
                or any(source.get(k) != v for k, v in SOURCE_REGISTRY[key].items())
                or source['latest_observation'] != points[-1]['date']):
            continue
        add(sid, points[-1], source['retrieved'], 'macro-watch.json', 'value_millions')
    return validate_archive(rows, generated)


def previous_archive(fetch, generated):
    manifest = json.loads(fetch('manifest.json'))
    catalog = verify_file(fetch('catalog.json'), manifest, 'catalog.json')
    if (catalog['mode'] != 'scheduled' or catalog['release_id'] != manifest['release_id']
            or datetime.fromisoformat(catalog['generated']) >= datetime.fromisoformat(generated)):
        raise ValueError('Invalid preceding release')
    return validate_archive(catalog.get('reading_archive', {}), catalog['generated'])


def retain(directory, manifest, now, fetch):
    """Write only to the staged catalog and its manifest. Never alter the source files."""
    generated = manifest['generated']
    path = directory / 'catalog.json'
    catalog = verify_file(path.read_bytes(), manifest, 'catalog.json')
    if catalog['mode'] != 'scheduled' or catalog['release_id'] != manifest['release_id']:
        raise ValueError('Expected a scheduled release')
    current = capture(directory, manifest, now)
    rows = {}
    if current.keys() != ALLOWED:
        seed = json.loads(SEED.read_text())
        rows.update({k: v for k, v in seed.items() if k in ALLOWED and
                     datetime.fromisoformat(v['retrieved']) < datetime.fromisoformat(generated)})
        try:
            previous = previous_archive(fetch, generated)
            validate_archive(previous, generated)
            for sid, row in previous.items():
                if sid not in rows or row['retrieved'] > rows[sid]['retrieved']:
                    rows[sid] = row
        except (OSError, ValueError, TypeError, KeyError, OverflowError, RecursionError):
            print('Previous release could not be verified. Only reviewed archive entries are eligible.')
    rows.update(current)
    catalog['reading_archive'] = validate_archive(rows, generated)
    raw = json.dumps(catalog, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()
    path.write_bytes(raw)
    manifest['files']['catalog.json'] = hashlib.sha256(raw).hexdigest()
    print('Dated archive entries from older releases:', sorted(rows.keys() - current.keys()))


def fetch_previous(name):
    """Read just the public manifest and catalog from the fixed production origin."""
    import requests
    if name not in ('manifest.json', 'catalog.json'):
        raise ValueError('Unknown archive input')
    url = 'https://mosaicincome.com/data/' + name
    with requests.get(url, timeout=(3, 6), allow_redirects=False, stream=True,
                      headers={'Cache-Control': 'no-cache'}) as response:
        if response.url != url or response.status_code != 200 or response.history:
            raise ValueError('Previous release unavailable')
        raw = bytearray()
        for chunk in response.iter_content(chunk_size=16384):
            if len(raw) + len(chunk) > 1024 * 1024:
                raise ValueError('Oversize archive input')
            raw.extend(chunk)
        return raw
