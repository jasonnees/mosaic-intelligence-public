"""Official EIA crude stock history and exact five-year seasonal comparison."""
from datetime import date, datetime, timedelta, timezone
import hashlib
from html import unescape
import re
from zoneinfo import ZoneInfo


SOURCE_URL = 'https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s=WCESTUS1&f=W'
TITLE = 'Weekly U.S. Ending Stocks excluding SPR of Crude Oil (Thousand Barrels)'
COMPARABLE_FROM = date(2016, 10, 7)  # lease stocks excluded starting Oct 13 report
OFFSETS = (52, 104, 157, 209, 261)  # EIA WPSR methodology, not Gregorian years
MAX_AGE_DAYS = 13
MAX_BYTES = 1_000_000
ET = ZoneInfo('America/New_York')
SOURCE = {
    'publisher': 'U.S. Energy Information Administration (EIA)', 'series_id': 'WCESTUS1',
    'url': SOURCE_URL, 'unit': 'thousand barrels', 'frequency': 'weekly (Friday ending)',
    'method_url': 'https://www.eia.gov/petroleum/supply/weekly/pdf/wpsr-methodology.pdf',
    'definition_url': 'https://www.eia.gov/TODAYinEnergy/detail.php?id=28292',
    'reuse_url': 'https://www.eia.gov/about/copyrights_reuse.php',
    'comparable_from': COMPARABLE_FROM.isoformat(), 'seasonal_offsets_weeks': list(OFFSETS),
    'freshness_budget_days': MAX_AGE_DAYS,
}


def _date(value):
    result = date.fromisoformat(value)
    if result.isoformat() != value:
        raise ValueError('Noncanonical date')
    return result


def _text(raw):
    return ' '.join(unescape(raw).split())


def _source_day(raw, label):
    values = re.findall(r"<td class='F2'>" + label + r":\s*(\d{1,2}/\d{1,2}/\d{4})</td>", raw)
    if len(values) != 1:
        raise ValueError('Source publication date missing or ambiguous')
    return datetime.strptime(values[0], '%m/%d/%Y').date()


def parse_source(raw, today):
    if len(raw) > MAX_BYTES:
        raise ValueError('Source exceeds byte budget')
    html = raw.decode('utf-8', errors='strict')
    titles = re.findall(r'<title>(.*?)</title>', html, re.S | re.I)
    if len(titles) != 1 or _text(titles[0]) != TITLE:
        raise ValueError('Source title or unit does not match')
    published, next_release = (_source_day(html, x) for x in ('Release Date', 'Next Release Date'))
    if not published <= today or not published < next_release:
        raise ValueError('Invalid source publication chronology')
    history = {}
    for row in re.findall(r'<tr>(.*?)</tr>', html, re.S | re.I):
        month_labels = re.findall(r"<td class='B6'>(.*?)</td>", row, re.S)
        if not month_labels:
            continue
        if len(month_labels) != 1:
            raise ValueError('Ambiguous source row')
        month = datetime.strptime(_text(month_labels[0]), '%Y-%b')
        cells = re.findall(r"<td class='B([35])'>(.*?)</td>", row, re.S)
        if len(cells) != 10 or [kind for kind, _ in cells] != ['5', '3'] * 5:
            raise ValueError('Unexpected monthly row structure')
        for ((_, raw_day), (_, raw_value)) in zip(cells[::2], cells[1::2]):
            day, value = _text(raw_day), _text(raw_value)
            if not day:
                if value:
                    raise ValueError('Value has no date')
                continue
            observed = datetime.strptime(f'{month.year}-{day}', '%Y-%m/%d').date()
            if (observed.month != month.month or observed.weekday() != 4 or observed >= published
                    or observed in history or (history and observed <= next(reversed(history)))):
                raise ValueError('Invalid or unordered weekly source date')
            if value in ('', '-', '--', 'NA', 'W'):
                value = None
            elif re.fullmatch(r'(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)', value):
                value = int(value.replace(',', ''))
            else:
                raise ValueError('Invalid source value')
            history[observed] = value
    comparable = {d: v for d, v in history.items() if d >= COMPARABLE_FROM}
    if not comparable:
        raise ValueError('No comparable weekly observations')
    # Retain explicit missing dates rather than shifting the reference week.
    first, last = min(comparable), max(comparable)
    points = [{'date': (first + timedelta(weeks=i)).isoformat(),
               'value': comparable.get(first + timedelta(weeks=i))}
              for i in range((last-first).days//7 + 1)]
    return points, published.isoformat(), next_release.isoformat()


def seasonal(points):
    if not points:
        return None
    latest = _date(points[-1]['date'])
    values = {p['date']: p['value'] for p in points}
    sample = [{'date': (latest-timedelta(weeks=offset)).isoformat(),
               'value': values.get((latest-timedelta(weeks=offset)).isoformat())} for offset in OFFSETS]
    available = [p['value'] for p in sample if p['value'] is not None]
    mean = sum(available)/5 if len(available) == 5 else None
    actual = points[-1]['value']
    return {'reference': sample, 'mean': mean, 'min': min(available) if mean is not None else None,
            'max': max(available) if mean is not None else None,
            'difference': actual-mean if actual is not None and mean is not None else None}


def assess_inventory(payload, now):
    points = payload['points']
    if not points:
        return {'status': 'unavailable', 'missing_reference': True, 'history_incomplete': True}
    today = now.astimezone(ET).date()
    observed = _date(points[-1]['date'])
    published, next_release = _date(payload['published']), _date(payload['next_release'])
    reference = payload['seasonal']
    missing_reference = reference['mean'] is None
    history_incomplete = len(points) < 262 or any(p['value'] is None for p in points[-262:])
    if ((today-observed).days > MAX_AGE_DAYS or today > next_release
            or (published-observed).days > 9):
        status = 'late'
    elif today == next_release:
        status = 'due'
    elif points[-1]['value'] is None:
        status = 'partial'
    else:
        status = 'current'
    return {'status': status, 'missing_reference': missing_reference, 'history_incomplete': history_incomplete}


def _empty(now, error):
    return {'schema': 1, 'generated': now.isoformat(), 'source': SOURCE,
            'retrieved': None, 'sha256': None, 'published': None, 'next_release': None,
            'error': error, 'points': [], 'seasonal': None}


def build_inventory(now, offline=False, get=None):
    if offline:
        return _empty(now, 'Offline preview; source not fetched.')
    # Retrieval requires requests, but the independent health gate validates
    # already-published bytes using only the standard library.
    try:
        import requests
    except ImportError:
        return _empty(now, 'Official EIA source unavailable or not verified.')
    try:
        response = (get or requests.get)(SOURCE_URL, allow_redirects=False, timeout=(8, 20))
        if (response.status_code != 200 or response.url != SOURCE_URL or response.history
                or not response.headers.get('Content-Type', '').lower().startswith('text/html')):
            raise ValueError('Source identity was not verified')
        raw = response.content
        points, published, next_release = parse_source(raw, now.astimezone(ET).date())
        return {**_empty(now, None), 'retrieved': datetime.now(timezone.utc).isoformat(),
                'published': published, 'next_release': next_release, 'points': points,
                'seasonal': seasonal(points), 'sha256': hashlib.sha256(raw).hexdigest()}
    except (requests.RequestException, ValueError, UnicodeError):
        return _empty(now, 'Official EIA source unavailable or not verified.')


def validate_inventory(payload, now, generated):
    if (not isinstance(payload, dict) or payload.get('source') != SOURCE or type(payload.get('schema')) is not int
            or payload['schema'] != 1 or payload.get('generated') != generated):
        raise ValueError('Invalid inventory source or generation')
    generation = datetime.fromisoformat(generated)
    if generation.tzinfo is None or generation > now + timedelta(minutes=5):
        raise ValueError('Invalid inventory generation')
    points = payload['points']
    if not isinstance(points, list) or len(points) > 2500:
        raise ValueError('Invalid inventory points')
    if not points:
        if (payload['error'] not in ('Offline preview; source not fetched.', 'Official EIA source unavailable or not verified.')
                or any(payload[k] is not None for k in ('published', 'next_release', 'retrieved', 'sha256', 'seasonal'))):
            raise ValueError('Unverified source may not have attributed observations')
        return
    if payload['error'] is not None or not re.fullmatch(r'[0-9a-f]{64}', payload['sha256']):
        raise ValueError('Missing verified source evidence')
    observed = [_date(p['date']) for p in points]
    published, next_release = _date(payload['published']), _date(payload['next_release'])
    checked = datetime.fromisoformat(payload['retrieved'])
    if (checked.tzinfo is None or not generation <= checked <= now + timedelta(minutes=5)
            or not observed[-1] < published <= generation.astimezone(ET).date() or not published < next_release
            or observed[0] < COMPARABLE_FROM or any(d.weekday() != 4 for d in observed)
            or any(b-a != timedelta(weeks=1) for a,b in zip(observed, observed[1:]))
            or any(p['value'] is not None and (type(p['value']) is not int or p['value'] < 0) for p in points)):
        raise ValueError('Invalid inventory coverage or timing')
    def same_type_values(a, b):
        if isinstance(b, dict):
            return isinstance(a, dict) and a.keys() == b.keys() and all(same_type_values(a[k], v) for k,v in b.items())
        if isinstance(b, list):
            return isinstance(a, list) and len(a) == len(b) and all(same_type_values(x,y) for x,y in zip(a,b))
        return type(a) is type(b) and a == b
    if not same_type_values(payload['seasonal'], seasonal(points)):
        raise ValueError('Inconsistent seasonal inputs or arithmetic')
