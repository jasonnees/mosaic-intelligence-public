"""Independent, optional Fed DFA generation-share research snapshot.

No current-risk rules depend on this data. A failed fetch publishes an explicit
unavailable state, never a fabricated observation or an older silent fallback.
"""
import csv
import hashlib
import io
import math
import re
from datetime import timezone
from urllib.request import Request, urlopen

SOURCE = 'https://www.federalreserve.gov/releases/z1/dataviz/download/dfa-generation-shares.csv'
OVERVIEW = 'https://www.federalreserve.gov/releases/z1/dataviz/dfa/'
FIELDS = {'netWorth': 'Net worth', 'equities': 'Corporate equities and mutual fund shares', 'realEstate': 'Real estate'}
GROUPS = {'silent': 'silent', 'silent and earlier': 'silent', 'baby boomer': 'boomer',
          'baby boomers': 'boomer', 'boomer': 'boomer', 'gen x': 'genx',
          'generation x': 'genx', 'millennial': 'millennial', 'millennials': 'millennial'}
LIMIT = 2_000_000

def parse_shares(raw):
    reader = csv.DictReader(io.StringIO(raw.decode('utf-8-sig')))
    if not {'Date', 'Category', *FIELDS.values()} <= set(reader.fieldnames or []):
        raise ValueError('DFA generation-share columns changed')
    quarters = {}
    for row in reader:
        period = row['Date'].strip()
        match = re.fullmatch(r'(\d{4}):Q([1-4])', period)
        group = GROUPS.get(row['Category'].strip().lower())
        if not match or not group:
            raise ValueError('Unrecognized DFA quarter or generation')
        year, q = map(int, match.groups())
        if not 1989 <= year <= 2100:
            raise ValueError('DFA date outside supported range')
        key = year * 4 + q - 1
        values = {name: float(row[column]) for name, column in FIELDS.items()}
        if any(not math.isfinite(v) or not -100 <= v <= 200 for v in values.values()):
            raise ValueError('Invalid DFA share')
        bucket = quarters.setdefault(key, {})
        if group in bucket:
            raise ValueError('Duplicate DFA generation-quarter')
        bucket[group] = values
    keys = sorted(quarters)
    if not keys or keys[0] != 1989 * 4 + 2 or keys != list(range(keys[0], keys[-1]+1)):
        raise ValueError('DFA quarter coverage incomplete')
    points = []
    for key in keys:
        bucket = quarters[key]
        if set(bucket) != set(GROUPS.values()):
            raise ValueError('Incomplete DFA generation coverage')
        # Published shares are rounded. Net worth can be negative for a group.
        if any(abs(sum(v[field] for v in bucket.values()) - 100) > 0.5 for field in FIELDS):
            raise ValueError('DFA shares do not sum to 100 percent')
        values = bucket['boomer']
        if any(not 0 <= v <= 100 for v in values.values()):
            raise ValueError('Invalid Boomer share')
        year, quarter = key // 4, key % 4 + 1
        points.append({'year': year, 'quarter': quarter, **values})
    if len(points) < 80:
        raise ValueError('DFA history too short')
    return points

def build_boomer_context(now, offline=False, fetch=None):
    retrieved = now.astimezone(timezone.utc).isoformat()
    base = {'schema': 1, 'source': SOURCE, 'overview': OVERVIEW, 'retrieved': None,
            'status': 'unavailable', 'points': [], 'sha256': None}
    if offline:
        return {**base, 'reason': 'Offline preview: Federal Reserve DFA not fetched.'}
    try:
        if fetch is None:
            with urlopen(Request(SOURCE, headers={'User-Agent': 'Mosaic Income research (mosaicincome.com)'}), timeout=15) as response:
                raw = response.read(LIMIT+1)
        else:
            raw = fetch()
        if len(raw) > LIMIT:
            raise ValueError('DFA response too large')
        points = parse_shares(raw)
        last = points[-1]
        if (last['year'], last['quarter']) > (now.year, (now.month - 1)//3+1):
            raise ValueError('Future DFA quarter')
        return {**base, 'status': 'available', 'retrieved': retrieved, 'points': points,
                'sha256': hashlib.sha256(raw).hexdigest(), 'reason': None}
    except Exception:
        return {**base, 'reason': 'Federal Reserve DFA retrieval or schema validation failed; direct cohort tests withheld.'}
