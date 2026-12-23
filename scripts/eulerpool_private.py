"""Personal market dashboard. Never imported by the public exporter or deployment."""
from datetime import date, datetime, timedelta, timezone
from html import escape
import math
import os
from pathlib import Path
import sys
import tempfile

import requests

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'engine'))
from risk_catalog import BY_ID
from risk_data import freshness_context

API = 'https://api.eulerpool.com/api/1/macro/fred/observations/'
GROUPS = {
    'Equity markets': ('SP500', 'NASDAQCOM', 'DJIA', 'VIXCLS'),
    'Borrowing costs': ('MORTGAGE30US', 'MORTGAGE15US', 'BAMLC0A0CM', 'BAMLH0A0HYM2'),
    'Energy and housing': ('DCOILWTICO', 'DCOILBRENTEU', 'DHHNGSP', 'CSUSHPINSA'),
}
UNITS = {
    'SP500': 'Index', 'NASDAQCOM': 'Index Feb 5, 1971=100', 'DJIA': 'Index', 'VIXCLS': 'Index',
    'MORTGAGE30US': 'Percent', 'MORTGAGE15US': 'Percent',
    'BAMLC0A0CM': 'Percent', 'BAMLH0A0HYM2': 'Percent',
    'DCOILWTICO': 'Dollars per Barrel', 'DCOILBRENTEU': 'Dollars per Barrel',
    'DHHNGSP': 'Dollars per Million BTU', 'CSUSHPINSA': 'Index Jan 2000=100',
}
LIMIT = {'monthly': 13, 'weekly': 14, 'daily': 65}


def parse(sid, data, today):
    item = BY_ID[sid]
    if (not isinstance(data, dict) or data.get('series_id') != sid
            or str(data.get('frequency')).lower() not in (item.frequency, item.frequency[0])
            or str(data.get('units')).casefold() != UNITS[sid].casefold()):
        raise ValueError('Unverified series identity or units')
    rows = data.get('observations')
    if not isinstance(rows, list) or not 0 < len(rows) <= LIMIT[item.frequency]:
        raise ValueError('Invalid coverage')
    seen, points = set(), []
    for row in rows:
        day = date.fromisoformat(row['date'])
        if (day.isoformat() != row['date'] or day > today or day in seen
                or (item.frequency == 'monthly' and day.day != 1)):
            raise ValueError('Invalid observation date')
        seen.add(day)
        raw = row['value']
        if raw in (None, '.', ''):
            continue
        if isinstance(raw, bool) or not math.isfinite(float(raw)):
            raise ValueError('Invalid observation')
        points.append((day, float(raw)))
    if not points:
        raise ValueError('No observed values')
    return sorted(points)


def collect(key, today, get=requests.get):
    results, errors = {}, {}
    stop = None
    for sid in UNITS:
        if stop:
            errors[sid] = stop
            continue
        try:
            response = get(API + sid, params={'limit': LIMIT[BY_ID[sid].frequency]},
                           headers={'Authorization': 'Bearer ' + key, 'Accept': 'application/json'},
                           timeout=(5, 15), allow_redirects=False)
            if response.status_code in (401, 429):
                stop = 'Authentication failed' if response.status_code == 401 else 'Request limit reached'
                errors[sid] = stop
                continue
            if response.status_code != 200:
                errors[sid] = 'Source unavailable'
                continue
            if (response.headers.get('Content-Type', '').split(';')[0].strip().lower() != 'application/json'
                    or len(response.content) > 256000):
                raise ValueError('Invalid response')
            results[sid] = parse(sid, response.json(), today)
        except (requests.RequestException, ValueError, KeyError, TypeError, OverflowError):
            errors[sid] = 'Response could not be verified'
    return results, errors


def overdue(sid, day, today):
    timing = freshness_context(BY_ID[sid], day)
    if 'deadline' in timing:
        return today > date.fromisoformat(timing['deadline'])
    return today > day + timedelta(days=timing['max_age_days'])


def display(sid, value):
    unit = UNITS[sid]
    if unit == 'Percent':
        return f'{value:,.2f}%'
    if unit.startswith('Dollars'):
        return f'${value:,.2f}' + (' / MMBtu' if sid == 'DHHNGSP' else ' / bbl')
    return f'{value:,.2f}'


def sparkline(points):
    if len(points) < 2:
        return '<p>Insufficient history</p>'
    first, last = points[0][0], points[-1][0]
    values = [v for _, v in points]
    lo, hi = min(values), max(values)
    xy = []
    for day, value in points:
        x = 3 + 294 * (day-first).days / (last-first).days
        y = 39 if hi == lo else 72 - 66 * (value-lo)/(hi-lo)
        xy.append(f'{x:.2f},{y:.2f}')
    return ('<svg viewBox="0 0 300 78" aria-hidden="true"><polyline fill="none" '
            'stroke="#236c87" stroke-width="2.5" points="' + ' '.join(xy) +
            f'"/><circle cx="297" cy="{y:.2f}" r="3" fill="#123653"/></svg>')


def card(sid, points, today):
    day, value = points[-1]
    start, initial = points[0]
    change = ''
    if len(points) > 1:
        if UNITS[sid] == 'Percent':
            change = f'{100*(value-initial):+.0f} bp'
        elif initial > 0:
            change = f'{100*(value/initial-1):+.1f}%'
    status = 'Past update window · ' if overdue(sid, day, today) else ''
    name = escape(BY_ID[sid].name)
    return (f'<article><small>{status}{sid} · {day}</small><h3>{name}</h3>'
            f'<strong>{display(sid,value)}</strong> <span>{change}</span>{sparkline(points)}'
            f'<small>{start} to {day} · {len(points)} observations</small></article>')


STYLE = """
*{box-sizing:border-box}body{background:#f2f6fa;color:#15304b;font:16px/1.5 system-ui;margin:0}
main{max-width:1320px;margin:auto;padding:3vw}header{border-top:4px solid #225779;padding:20px 0 4px}
h1{font-size:clamp(29px,4vw,44px);letter-spacing:-.04em;margin:10px 0}h2{font-size:21px;margin:28px 0 12px}
header b{letter-spacing:.12em;font-size:13px}p,small{color:#485e74}a{color:#1a547e}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:14px}
article{background:white;padding:18px;border:1px solid #d9e3ed;border-radius:12px}
svg{display:block;width:100%;margin:20px 0}h3{font-size:16px;min-height:3em;margin:6px 0}
strong{font-size:24px}span{white-space:nowrap;margin-left:6px;font-weight:600;color:#236c87}
aside{background:#fff0d8;color:#72440e;padding:12px;border-radius:6px}footer{padding:22px 0}
"""


def report(results, errors, now):
    today = now.date()
    warnings = [f'{sid} · {escape(reason)}' for sid, reason in errors.items()]
    warnings.extend(f'{sid} · past update window' for sid, rows in results.items()
                    if overdue(sid, rows[-1][0], today))
    out = ['<!doctype html><html lang="en"><meta charset="utf-8">',
           """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">""",
           '<meta name="viewport" content="width=device-width,initial-scale=1">',
           f'<title>Private market readings · Mosaic Income</title><style>{STYLE}</style><main>',
           '<header><b>MOSAIC INCOME / PRIVATE RESEARCH</b><h1>Market readings</h1>',
           f'<p>Snapshot taken {now:%B %d, %Y at %H:%M} UTC · <a href="https://eulerpool.com" rel="noreferrer">Data by Eulerpool</a> via its FRED API</p></header>']
    if warnings:
        out.append('<aside>' + '<br>'.join(warnings) + '</aside>')
    out.append(f'<p>{len(results)} of {len(UNITS)} series available. Changes cover each chart’s dates.'
               ' Rates and credit spreads show changes in basis points. Each chart has its own scale.</p>')
    for label, ids in GROUPS.items():
        cards = ''.join(card(s, results[s], today) for s in ids if s in results)
        if cards:
            out.append(f'<h2>{label}</h2><section>{cards}</section>')
    out.append('<footer>Personal use only · Dated observations may be revised. Lines join available readings.'
               ' This file does not update automatically. Public watch rules are unchanged.</footer></main></html>')
    return '\n'.join(out)


def save_private(html):
    folder = Path.home() / 'Documents' / 'MosaicIncome-private'
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    if folder.is_symlink() or folder.stat().st_mode & 0o077 or folder.resolve().is_relative_to(ROOT):
        raise ValueError('A private directory outside the project is required')
    target = folder / 'eulerpool.html'
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=folder, delete=False) as tmp:
        tmp.write(html)
    Path(tmp.name).replace(target)
    return target


def main():
    key = os.environ.get('EULERPOOL_API_KEY', '').strip()
    if not key or not key.isascii() or any(not c.isprintable() for c in key):
        raise SystemExit('Set EULERPOOL_API_KEY in the local shell.')
    now = datetime.now(timezone.utc)
    results, errors = collect(key, now.date())
    if not results:
        raise SystemExit('No verified observations. Previous report unchanged. ' + next(iter(errors.values())))
    path = save_private(report(results, errors, now))
    print(f'{len(results)} of {len(UNITS)} series verified. Private report saved to {path}')
    for sid, reason in errors.items():
        print(sid, reason)


if __name__ == '__main__':
    main()
