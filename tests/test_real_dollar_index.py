from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import hashlib
import json

import pytest
import requests

import real_dollar_index as rd
from test_health import bundle, addressed_bundle, gate, health, NOW

HEADER = b'observation_date,RTWEXBGS\n'


def csv_data(last=date(2026, 10, 1), missing=None, omitted=None):
    return HEADER + b''.join(f"{d.isoformat()},{100+i/10:.4f}\n".encode()
                             if d != missing else f"{d.isoformat()},.\n".encode()
                             for i,d in enumerate(rd.month_list(last)) if d != omitted)


def payload(last=date(2026, 10, 1), missing=None):
    raw = csv_data(last, missing)
    return {**rd._empty(NOW, None), 'retrieved': NOW.isoformat(),
            'sha256': hashlib.sha256(raw).hexdigest(), 'points': rd.parse_source(raw, NOW.date())}


def test_complete_months_or_explicit_null():
    raw = csv_data(missing=date(2006, 2, 1), omitted=date(2006, 3, 1))
    rows = rd.parse_source(raw, NOW.date())
    assert rows[:4] == [{'date':'2006-01-01','value':100.0}, {'date':'2006-02-01','value':None},
                        {'date':'2006-03-01','value':None}, {'date':'2006-04-01','value':100.3}]
    assert rows[-1]['date'] == '2026-10-01'
    assert len(rows) == 250


@pytest.mark.parametrize('raw', [
    b'bad,RTWEXBGS\n2006-01-01,100\n',
    b'observation_date,DTWEXBGS\n2006-01-01,100\n',
    HEADER+b'2006-01-01,100\n2006-01-01,100\n',
    HEADER+b'2006-02-01,100\n2006-01-01,100\n',
    HEADER+b'2006-01-02,100\n',
    HEADER+b'2005-12-01,100\n',
    HEADER+b'2026-11-01,100\n',
    HEADER+b'2027-01-01,100\n',
    HEADER+b'2006-13-01,100\n',
    HEADER+b'2006-1-01,100\n',
    HEADER+b'2006-01-01,NaN\n',
    HEADER+b'2006-01-01,0\n',
    HEADER+b'2006-01-01,-100\n',
    HEADER+b'2006-01-01,Infinity\n',
    HEADER+b'2006-01-01,100,extra\n',
    HEADER+b'2006-01-01,\n',
    b'x'*(rd.MAX_BYTES+1),
])
def test_bad_source_rejected(raw):
    with pytest.raises((ValueError, UnicodeError)):
        rd.parse_source(raw, NOW.date())


class Response:
    def __init__(self, *, url=rd.SOURCE_URL, status=200, history=(), mime='application/csv', raw=None):
        self.url, self.status_code, self.history = url, status, history
        self.headers = {'Content-Type': mime}
        self.raw = csv_data() if raw is None else raw

    def __enter__(self): return self
    def __exit__(self, *exc): return False
    def iter_content(self, chunk_size):
        for i in range(0,len(self.raw),chunk_size):
            yield self.raw[i:i+chunk_size]


def test_verified_transport_and_evidence():
    calls = []
    def get(url, **kwargs):
        calls.append((url,kwargs))
        return Response()
    data = rd.build_real_dollar(NOW,get=get)
    assert len(calls) == 1 and calls[0][0] == rd.SOURCE_URL
    kw = calls[0][1]
    assert kw['allow_redirects'] is False and kw['stream'] is True
    assert kw['timeout'] == (8,25)
    assert data['sha256'] == hashlib.sha256(csv_data()).hexdigest()
    assert data['retrieved'] and data['error'] is None
    rd.validate_real_dollar(data, datetime.now(timezone.utc), NOW.isoformat())


@pytest.mark.parametrize('kwargs', [
    {'url':'https://example.test/graph/fredgraph.csv?id=RTWEXBGS'},
    {'history':[object()]}, {'status':302}, {'status':503}, {'mime':'text/html'},
    {'raw':b'bad'}, {'raw':b'x'*(rd.MAX_BYTES+1)}
])
def test_unapproved_transport_or_schema_has_no_attributed_observations(kwargs):
    d=rd.build_real_dollar(NOW,get=lambda *a,**k:Response(**kwargs))
    assert d == rd._empty(NOW, rd.UNAVAILABLE)
    rd.validate_real_dollar(d,NOW,NOW.isoformat())


def test_timeout_no_retry_or_second_source():
    calls=[]
    def get(*a,**k):
        calls.append(a)
        raise requests.Timeout('Private diagnostic never exported')
    assert rd.build_real_dollar(NOW,get=get)==rd._empty(NOW,rd.UNAVAILABLE)
    assert len(calls)==1
    assert rd.build_real_dollar(NOW,offline=True,get=get)==rd._empty(NOW,rd.OFFLINE)
    assert len(calls)==1


@pytest.mark.parametrize('change', [
    lambda d:d.update(schema=True),
    lambda d:d.update(extra='not allowed'),
    lambda d:d.update(source={**rd.SOURCE,'csv_url':'https://example.test'}),
    lambda d:d.update(generated='2026-11-29T10:00:00Z'),
    lambda d:d.update(sha256=None),
    lambda d:d.update(retrieved='2026-01-01T00:00:00Z'),
    lambda d:d.update(retrieved='2026-11-29T13:00:00+00:60'),
    lambda d:d['points'].pop(1),
    lambda d:d['points'][0].update(value=True),
    lambda d:d['points'][0].update(value='100'),
    lambda d:d['points'][0].update(value=float('inf')),
    lambda d:d['points'][-1].update(date='2026-12-01'),
    lambda d:(d['points'][-1].update(value=1e308), d['points'][-13].update(value=1e-308)),
    lambda d:d.update(error=rd.UNAVAILABLE),
])
def test_validator_rejects_inconsistent_release_evidence(change):
    d=payload()
    change(d)
    with pytest.raises(ValueError):
        rd.validate_real_dollar(d,NOW,NOW.isoformat())


def test_age_and_missingness_distinct_from_retrieval():
    good=payload()
    rd.validate_real_dollar(good,NOW,NOW.isoformat())
    state=rd.assess_real_dollar(good,NOW)
    assert state == {'status':'within_window','latest_reference_month':'2026-10-01','reference_age_days':59,'latest_observation':'2026-10-01',
                     'age_days':59,'missing_months':0,'missing_prior_year':False,'prior_year_date':'2025-10-01'}
    old=payload(date(2026,8,1))
    assert rd.assess_real_dollar(old,NOW)['status']=='late'
    missing=payload(missing=date(2025,10,1))
    assert rd.assess_real_dollar(missing,NOW)['status']=='partial'
    assert rd.assess_real_dollar(missing,NOW)['missing_prior_year']
    trailing=payload(missing=date(2026,10,1))
    assert rd.assess_real_dollar(trailing,NOW)['status']=='late'
    assert rd.assess_real_dollar(trailing,NOW)['latest_reference_month']=='2026-10-01'
    assert rd.assess_real_dollar(trailing,NOW)['latest_observation']=='2026-09-01'


@pytest.mark.parametrize('scenario,expected', [('good','PASS'),('missing','WARN'),('old','WARN'),('unavailable','WARN'),('malformed','FAIL')])
def test_health_checks_context_without_weakening_legacy_gates(scenario,expected):
    files,_=addressed_bundle()
    cat=json.loads(files['catalog.json'])
    m=json.loads(files['manifest.json'])
    cat['real_dollar_schema']=m['real_dollar_schema']=1
    files['catalog.json']=json.dumps(cat).encode()
    m['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    d=payload()
    if scenario=='missing': d=payload(missing=date(2025,10,1))
    elif scenario=='old': d=payload(date(2026,8,1))
    elif scenario=='unavailable': d=rd._empty(NOW,rd.UNAVAILABLE)
    elif scenario=='malformed': d['points'].pop(2)
    name='real-dollar-index.json'
    files[name]=json.dumps(d).encode()
    m['files'][name]=hashlib.sha256(files[name]).hexdigest()
    alias=f"releases/{m['release_id']}/{name}"
    files[alias]=files[name]
    m['files'][alias]=m['files'][name]
    files['manifest.json']=json.dumps(m).encode()
    report=health.Report(NOW)
    health.inspect_bundle(report,'test',files.__getitem__)
    assert gate(report,'.manifest.coverage')['status']=='PASS'
    assert gate(report,'.manifest.integrity')['status']=='PASS'
    assert gate(report,'.release.companions')['status']=='PASS'
    if expected=='FAIL':
        assert gate(report,'.context.real-dollar-index')['status']=='FAIL'
    else:
        assert gate(report,'.context.real-dollar-index')['status']=='PASS'
        g=gate(report,'.context_freshness.real-dollar-index')
        assert g['status']==expected and g['alert']==(expected!='PASS')


@pytest.mark.parametrize('fault', ['omitted', 'missing_bytes', 'different_digest'])
def test_real_dollar_addressed_companion_is_required_and_exact(fault):
    files, _ = addressed_bundle()
    cat=json.loads(files['catalog.json'])
    m=json.loads(files['manifest.json'])
    cat['real_dollar_schema']=m['real_dollar_schema']=1
    files['catalog.json']=json.dumps(cat).encode()
    m['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    canonical='real-dollar-index.json'
    alias=f"releases/{m['release_id']}/{canonical}"
    raw=json.dumps(payload()).encode()
    files[canonical]=files[alias]=raw
    m['files'][canonical]=m['files'][alias]=hashlib.sha256(raw).hexdigest()
    if fault=='omitted':
        del m['files'][alias]
    elif fault=='missing_bytes':
        del files[alias]
    else:
        files[alias]=b'{}'
        m['files'][alias]=hashlib.sha256(files[alias]).hexdigest()
    files['manifest.json']=json.dumps(m).encode()
    report=health.Report(NOW)
    health.inspect_bundle(report,'test',files.__getitem__)
    assert gate(report,'.manifest.coverage')['status']=='PASS'
    if fault=='missing_bytes':
        assert gate(report,'.release.companions')['status']=='PASS'
        assert gate(report,'.manifest.integrity')['details']['failed_files']==[alias]
    else:
        assert gate(report,'.release.companions')['status']=='FAIL'


def test_real_dollar_marker_cannot_downgrade_to_pointerless_legacy_bundle():
    files=bundle()
    cat=json.loads(files['catalog.json'])
    m=json.loads(files['manifest.json'])
    cat['real_dollar_schema']=m['real_dollar_schema']=1
    files['catalog.json']=json.dumps(cat).encode()
    m['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    raw=json.dumps(payload()).encode()
    files['real-dollar-index.json']=raw
    m['files']['real-dollar-index.json']=hashlib.sha256(raw).hexdigest()
    files['manifest.json']=json.dumps(m).encode()
    report=health.Report(NOW)
    health.inspect_bundle(report,'test',files.__getitem__)
    assert gate(report,'.manifest.coverage')['status']=='PASS'
    assert gate(report,'.manifest.integrity')['status']=='PASS'
    assert gate(report,'.release.companions')['status']=='FAIL'
    assert report.payload()['status']=='FAIL'
