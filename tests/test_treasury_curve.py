from copy import deepcopy
import csv
from datetime import datetime, date, timezone, timedelta
import hashlib
import io
import json
from pathlib import Path
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
import treasury_curve as tc
from test_health import bundle, gate, health, NOW as HEALTH_NOW


def fixture(kind, rows):
    out = io.StringIO(newline='')
    writer = csv.writer(out)
    writer.writerow(['Date', *(label for label, _ in tc.SPECS[kind])])
    writer.writerows(rows)
    return out.getvalue().encode()


@pytest.mark.parametrize('kind', ['nominal', 'real'])
def test_parse_curve_preserves_missing_and_order(kind):
    n = len(tc.SPECS[kind])
    last = ['-0.1' if kind == 'real' else '0'] * n
    last[1] = 'N/A'
    raw = fixture(kind, [['12/15/2026', *last], ['12/14/2026', *['4.34'] * n]])
    points = tc.parse_curve_csv(raw, kind, 2026, date(2026, 12, 15))
    assert points[-1]['date'] == '2026-12-15'
    assert points[-1]['values'][1] is None
    assert points[-1]['values'][0] == (-.1 if kind == 'real' else 0)
    assert points[0]['values'][1] == 4.34


@pytest.mark.parametrize('bad', ['nan', 'inf', '4.5%', '1,000', '-0.01', '101'])
def test_nominal_defensive_value_checks(bad):
    n = len(tc.SPECS['nominal'])
    with pytest.raises(ValueError):
        tc.parse_curve_csv(fixture('nominal', [['12/15/2026', bad, *['1'] * (n-1)]]),
                           'nominal', 2026, date(2026, 12, 15))


@pytest.mark.parametrize('observed', ['12/16/2026', '12/13/2026', '12/15/2025'])
def test_invalid_dates(observed):
    with pytest.raises(ValueError):
        tc.parse_curve_csv(fixture('real', [[observed, *['1'] * 5]]),
                           'real', 2026, date(2026, 12, 15))


def test_duplicate_schema_and_empty_header():
    row = ['12/15/2026', *['1'] * 5]
    raw = fixture('real', [row, row])
    with pytest.raises(ValueError): tc.parse_curve_csv(raw, 'real', 2026, date(2026,12,15))
    with pytest.raises(ValueError): tc.parse_curve_csv(b'Date,wrong\n12/15/2026,1\n', 'real', 2026, date(2026,12,15))
    assert tc.parse_curve_csv(fixture('real', []), 'real', 2026, date(2026,1,1)) == []


def online_payload(now, current_missing=False):
    def get(url):
        kind = 'real' if 'real_yield' in url else 'nominal'
        year = now.year if f'/{now.year}/' in url else now.year-1
        d = date(year, 12, 14) if now.month == 12 else date(year, 11, 27)
        while d.weekday() >= 5:
            d -= timedelta(days=1)
        if current_missing and kind == 'nominal' and year == now.year:
            raise OSError('private error must not leak')
        return fixture(kind, [[d.strftime('%m/%d/%Y'), *['3']*len(tc.SPECS[kind])]])
    payload = tc.build_curve_context(now, get)
    # Test fixtures specify historical release time, so pin their synthetic retrieval.
    for s in payload['sources']:
        if not s['error']:
            s['retrieved'] = now.isoformat()
    return payload


def test_source_failure_ignores_previous_current_year_history():
    now = datetime(2026, 12, 15, tzinfo=timezone.utc)
    p = online_payload(now, current_missing=True)
    assert tc.validate_curve_context(p, now, now.isoformat())
    assert tc.assess_curve_context(p, 'nominal', now)['status'] == 'unavailable'
    assert tc.assess_curve_context(p, 'real', now)['status'] == 'current'
    assert 'private error' not in json.dumps(p)


def test_partial_and_age_cannot_be_current():
    now = datetime(2026, 12, 15, tzinfo=timezone.utc)
    p = online_payload(now)
    p['sources'][1]['rows'][-1]['values'][0] = None
    assert tc.validate_curve_context(p, now, now.isoformat())
    assert tc.assess_curve_context(p, 'nominal', now)['status'] == 'partial'
    assert tc.assess_curve_context(p, 'nominal', now+timedelta(days=8))['status'] == 'late'
    for i in range(len(p['sources'][1]['rows'][-1]['values'])):
        p['sources'][1]['rows'][-1]['values'][i] = None
    assert tc.assess_curve_context(p, 'nominal', now)['status'] == 'unavailable'


def test_offline_and_tampered_payload():
    now = datetime(2026, 12, 15, tzinfo=timezone.utc)
    p = tc.build_curve_context(now, get=lambda _: pytest.fail('offline requested network'), offline=True)
    assert tc.validate_curve_context(p, now, now.isoformat())
    assert tc.assess_curve_context(p, 'real', now)['status'] == 'unavailable'
    good = online_payload(now)
    for tamper in (lambda p: p['sources'][0].update(source_sha256='incorrect'),
                   lambda p: p['sources'][1]['rows'][0]['values'].append(2),
                   lambda p: p['sources'][3]['rows'][0]['values'].__setitem__(0, float('nan')),
                   lambda p: p['sources'][2].update(year=2024),
                   lambda p: p['sources'][0].update(error='bad')):
        p = deepcopy(good)
        tamper(p)
        with pytest.raises(ValueError):
            tc.validate_curve_context(p, now, now.isoformat())


def test_health_legacy_and_versioned_manifest_requires_context():
    now = HEALTH_NOW
    files = bundle()
    report = health.Report(now)
    health.inspect_bundle(report, 'test', files.__getitem__)
    assert gate(report, '.manifest.coverage')['status'] == 'PASS'
    manifest = json.loads(files['manifest.json'])
    cat = json.loads(files['catalog.json'])
    cat['treasury_curve_schema'] = manifest['treasury_curve_schema'] = 1
    files['catalog.json'] = json.dumps(cat).encode()
    manifest['files']['catalog.json'] = hashlib.sha256(files['catalog.json']).hexdigest()
    files['manifest.json'] = json.dumps(manifest).encode()
    report = health.Report(now)
    health.inspect_bundle(report, 'test', files.__getitem__)
    assert gate(report, '.manifest.coverage')['status'] == 'FAIL'
    payload = online_payload(now)
    files['treasury-curve.json'] = json.dumps(payload).encode()
    manifest['files']['treasury-curve.json'] = hashlib.sha256(files['treasury-curve.json']).hexdigest()
    files['manifest.json'] = json.dumps(manifest).encode()
    report = health.Report(now)
    health.inspect_bundle(report, 'test', files.__getitem__)
    assert gate(report, '.context.treasury-curve')['status'] == 'PASS'
    assert gate(report, '.context_freshness.treasury-curve')['status'] == 'PASS'
    files['treasury-curve.json'] = b'{}'
    manifest['files']['treasury-curve.json'] = hashlib.sha256(files['treasury-curve.json']).hexdigest()
    files['manifest.json'] = json.dumps(manifest).encode()
    report = health.Report(now)
    health.inspect_bundle(report, 'test', files.__getitem__)
    assert gate(report, '.context.treasury-curve')['status'] == 'FAIL'


def test_retry_transport_but_not_schema_or_permanent_http(monkeypatch):
    import requests

    class Response:
        url=tc.source_url('nominal',2026)
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def raise_for_status(self): pass
        def iter_content(self, chunk_size):
            yield b'official bytes'

    calls = []
    def transient(*args, **kwargs):
        calls.append(args)
        if len(calls) == 1:
            raise requests.Timeout()
        return Response()
    monkeypatch.setattr(requests, 'get', transient)
    assert tc.fetch_curve_bytes('https://example.invalid') == b'official bytes'
    assert len(calls) == 2
    calls.clear()
    def permanent(*args, **kwargs):
        calls.append(args)
        response = requests.Response()
        response.status_code = 404
        raise requests.HTTPError(response=response)
    monkeypatch.setattr(requests, 'get', permanent)
    with pytest.raises(requests.HTTPError):
        tc.fetch_curve_bytes('https://example.invalid')
    assert len(calls) == 1


@pytest.mark.parametrize('final_url',['http://home.treasury.gov/curve.csv',
                                     'https://example.invalid/curve.csv',
                                     'https://home.treasury.gov@example.invalid/curve.csv'])
def test_curve_fetch_rejects_unqualified_redirect(monkeypatch,final_url):
    import requests

    class Response:
        url=final_url
        def __enter__(self): return self
        def __exit__(self,*_): pass
        def raise_for_status(self): pass
        def iter_content(self,*_): pytest.fail('Unqualified host body must not be parsed')

    monkeypatch.setattr(requests,'get',lambda *a,**k:Response())
    with pytest.raises(ValueError,match='host'):
        tc.fetch_curve_bytes(tc.source_url('real',2026))


def test_truncated_treasury_transport_only_marks_affected_source_unavailable():
    from http.client import IncompleteRead
    now=datetime(2026,12,15,tzinfo=timezone.utc)
    def get(url):
        kind='real' if 'real_yield' in url else 'nominal'
        year=2026 if '/2026/' in url else 2025
        if kind=='nominal' and year==2026:
            raise IncompleteRead(b'partial bytes must not leak',expected=128)
        day='12/15/2026' if year==2026 else '12/15/2025'
        return fixture(kind,[[day,*['3']*len(tc.SPECS[kind])]])
    payload=tc.build_curve_context(now,get)
    for s in payload['sources']:
        if not s['error']:
            s['retrieved']=now.isoformat()
    assert tc.validate_curve_context(payload,now,now.isoformat())
    assert tc.assess_curve_context(payload,'nominal',now)['status']=='unavailable'
    assert tc.assess_curve_context(payload,'real',now)['status']=='current'
    assert 'partial bytes' not in str(payload)
