from copy import deepcopy
from datetime import datetime, timedelta, timezone
import hashlib
import json
import requests
from types import SimpleNamespace

import pytest
import wdi_equity_size as wdi
from test_health import bundle, gate, health, NOW


def raw_fixture():
    points=[]
    for cid,(iso,name) in wdi.COUNTRIES.items():
        for year in range(1975,2026):
            value=None if cid=='GBR' and (2015<=year<=2020 or year>2022) else year-1900.5
            points.append({'indicator':{'id':wdi.INDICATOR,'value':wdi.TITLE},'country':{'id':iso,'value':name},
                           'countryiso3code':cid,'date':str(year),'value':value,'unit':'','obs_status':'','decimal':1})
    return [{'sourceid':'2','page':1,'pages':1,'per_page':500,'total':len(points),'lastupdated':'2026-11-29'},points]


def fixture():return json.dumps(raw_fixture()).encode()


def payload():
    points,updated=wdi.parse_source(fixture(),NOW.date())
    return {**wdi.blank(NOW,None),'retrieved':NOW.isoformat(),'source_collection_updated':updated,'sha256':'a'*64,'points':points}


def test_source_preserves_common_calendar_year_nulls_and_age():
    p=payload();assert p['points'][0]['year']==1975 and len(p['points'])==51
    assert p['points'][-1]['year']==2025 and p['points'][-1]['GBR'] is None
    assert all(p['points'][y-1975]['GBR'] is None for y in range(2015,2021))
    wdi.validate_size_context(p,NOW,NOW.isoformat())
    result=wdi.assess_size(p,NOW)
    assert result['expected_year']==2025 and result['missing_expected_year']==['GBR'] and result['latest_years']['GBR']==2022
    assert result['old_or_no_observations']==['GBR'] and not result['source_unavailable']
    assert wdi.assess_size(p,NOW+timedelta(days=50))['missing_expected_year']==list(wdi.COUNTRIES)


@pytest.mark.parametrize('alter',[
    lambda j:j[0].update(pages=2),lambda j:j[0].update(sourceid='3'),lambda j:j[0].update(total=1),
    lambda j:j[0].update(lastupdated='2026-11-30'),lambda j:j[1][0].update(value=True),
    lambda j:j[1][0].update(value=-2),lambda j:j[1][0].update(value=float('nan')),
    lambda j:j[1][0].update(countryiso3code='UNAPPROVED'),lambda j:j[1][0].update(date='2026'),
    lambda j:j[1][0].update(date='1976'),lambda j:j[1][0].update(obs_status='F'),
    lambda j:j[1][0]['indicator'].update(value='Different meaning'),
    lambda j:j[1][0]['country'].update(value='Other'),lambda j:(j[1].pop(10),j[0].update(total=len(j[1])))
])
def test_reject_unverified_or_incomplete_source(alter):
    data=raw_fixture();alter(data)
    with pytest.raises((ValueError,KeyError)): wdi.parse_source(json.dumps(data).encode(),NOW.date())


def response_with(**changes):
    response = {'status_code': 200, 'url': wdi.URL, 'history': [],
                'headers': {'Content-Type': 'application/json'}, 'content': fixture()}
    response.update(changes)
    return SimpleNamespace(**response)


@pytest.mark.parametrize(('failure', 'category'), [
    (response_with(status_code=302), 'rejected_http_status'),
    (response_with(status_code=403), 'rejected_http_status'),
    (response_with(url='https://unapproved.example/'), 'source_identity'),
    (response_with(status_code=503, url='https://unapproved.example/'), 'source_identity'),
    (response_with(status_code=429, history=[1]), 'source_identity'),
    (response_with(headers={'Content-Type': 'text/html'}), 'source_mime'),
    (response_with(content=b'invalid source content'), 'source_schema'),
    (requests.exceptions.SSLError('unverified private error'), 'transport_security'),
    (requests.exceptions.ProxyError('unverified private error'), 'transport_security'),
    (requests.exceptions.InvalidURL('unverified private error'), 'rejected_transport'),
    (requests.exceptions.ContentDecodingError('unverified private error'), 'rejected_transport'),
])
def test_reject_unapproved_transport_or_schema_without_retry(failure, category, monkeypatch, capsys):
    calls = []
    monkeypatch.setattr(wdi.time, 'sleep', lambda seconds: pytest.fail('Unverified failure retried'))

    def get(url, **kwargs):
        calls.append((url, kwargs))
        if isinstance(failure, Exception):
            raise failure
        return failure

    p = wdi.build_size_context(NOW, get=get)
    assert calls == [(wdi.URL, {'allow_redirects': False, 'timeout': (8, 20)})]
    assert p == wdi.blank(NOW, wdi.ERROR)
    assert capsys.readouterr().out == f'WDI equity source attempt 1/2: {category}\n'
    wdi.validate_size_context(p, NOW, NOW.isoformat())


@pytest.mark.parametrize(('first', 'category'), [
    (response_with(status_code=408), 'transient_http_status'),
    (response_with(status_code=429), 'transient_http_status'),
    (response_with(status_code=500), 'transient_http_status'),
    (response_with(status_code=503), 'transient_http_status'),
    (response_with(status_code=599), 'transient_http_status'),
    (requests.exceptions.Timeout('unverified private error'), 'transient_timeout'),
    (requests.exceptions.ReadTimeout('unverified private error'), 'transient_timeout'),
    (requests.exceptions.ConnectTimeout('unverified private error'), 'transient_timeout'),
    (requests.exceptions.ConnectionError('unverified private error'), 'transient_transport'),
    (requests.exceptions.ChunkedEncodingError('unverified private error'), 'transient_transport'),
])
@pytest.mark.parametrize('recover', [True, False])
def test_transient_failure_retries_same_endpoint_once_and_fails_closed_if_exhausted(
        first, category, recover, monkeypatch, capsys):
    calls, sleeps = [], []
    monkeypatch.setattr(wdi.time, 'sleep', sleeps.append)
    responses = iter([first, response_with() if recover else first])

    def get(url, **kwargs):
        calls.append((url, kwargs))
        result = next(responses)
        if isinstance(result, Exception):
            raise result
        return result

    p = wdi.build_size_context(NOW, get=get)
    assert calls == [(wdi.URL, {'allow_redirects': False, 'timeout': (8, 20)}),
                     (wdi.URL, {'allow_redirects': False, 'timeout': (8, 45)})]
    assert sleeps == [2]
    expected_log = f'WDI equity source attempt 1/2: {category}\n'
    if recover:
        assert p['error'] is None and p['sha256'] == hashlib.sha256(fixture()).hexdigest()
        assert p['points'][-1]['GBR'] is None
        assert p['source_collection_updated'] == '2026-11-29'
    else:
        assert p == wdi.blank(NOW, wdi.ERROR)
        wdi.validate_size_context(p, NOW, NOW.isoformat())
        expected_log += f'WDI equity source attempt 2/2: {category}\n'
    assert capsys.readouterr().out == expected_log


def test_transient_retry_cannot_accept_unapproved_identity(monkeypatch, capsys):
    monkeypatch.setattr(wdi.time, 'sleep', lambda seconds: None)
    responses = iter([response_with(status_code=503), response_with(url='https://unapproved.example/')])
    p = wdi.build_size_context(NOW, get=lambda *_args, **_kwargs: next(responses))
    assert p == wdi.blank(NOW, wdi.ERROR)
    assert capsys.readouterr().out == ('WDI equity source attempt 1/2: transient_http_status\n'
                                      'WDI equity source attempt 2/2: source_identity\n')


def test_slow_official_response_can_recover_within_existing_two_attempt_limit(monkeypatch, capsys):
    calls, sleeps = [], []
    monkeypatch.setattr(wdi.time, 'sleep', sleeps.append)

    class AcquisitionClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return NOW

    monkeypatch.setattr(wdi, 'datetime', AcquisitionClock)

    def slow_official_response(url, **kwargs):
        calls.append((url, kwargs))
        if kwargs['timeout'][1] < 30:
            raise requests.exceptions.ReadTimeout('private upstream diagnostics')
        return response_with()

    p = wdi.build_size_context(NOW, get=slow_official_response)
    wdi.validate_size_context(p, NOW, NOW.isoformat())
    assert len(calls) == 2 and all(url == wdi.URL for url, _ in calls)
    assert sleeps == [2]
    assert p['sha256'] == hashlib.sha256(fixture()).hexdigest()
    assert p['points'][-1]['GBR'] is None
    assert wdi.assess_size(p, NOW)['missing_expected_year'] == ['GBR']
    assert capsys.readouterr().out == 'WDI equity source attempt 1/2: transient_timeout\n'


def test_offline_preview_does_not_fetch_or_log(capsys):
    def no_get(*_args, **_kwargs):
        pytest.fail('Offline preview fetched WDI')
    assert wdi.build_size_context(NOW, offline=True, get=no_get) == wdi.blank(NOW, wdi.OFFLINE)
    assert capsys.readouterr().out == ''


@pytest.mark.parametrize('alter',[lambda p:p.update(retrieved=None),lambda p:p.update(sha256=None),
    lambda p:p.update(source_collection_updated='2026-11-30'),lambda p:p.update(error='Failure'),
    lambda p:p['points'][-1].update(USA=True),lambda p:p['points'][-1].update(year=2026),
    lambda p:p['points'].pop(15),lambda p:p.update(source={})])
def test_health_payload_rejects_inconsistent_evidence_and_calendar(alter):
    p=payload();alter(p)
    with pytest.raises((ValueError,TypeError)):wdi.validate_size_context(p,NOW,NOW.isoformat())


def test_reject_wholly_truncated_latest_year_even_if_all_entities_match():
    data=raw_fixture();data[1]=[row for row in data[1] if row['date']!='2025'];data[0]['total']=len(data[1])
    with pytest.raises(ValueError,match='Incomplete WDI annual timeline'):
        wdi.parse_source(json.dumps(data).encode(),NOW.date())


def test_health_coverage_and_semantics_even_when_hash_matches():
    files=bundle();cat=json.loads(files['catalog.json']);m=json.loads(files['manifest.json'])
    cat['wdi_equity_size_schema']=m['wdi_equity_size_schema']=1
    files['catalog.json']=json.dumps(cat).encode();m['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    for bad in [False,True]:
        p=payload()
        if bad:p['points'][-1]['USA']=True
        files['wdi-equity-size.json']=json.dumps(p).encode();m['files']['wdi-equity-size.json']=hashlib.sha256(files['wdi-equity-size.json']).hexdigest();files['manifest.json']=json.dumps(m).encode()
        r=health.Report(NOW);health.inspect_bundle(r,'test',files.__getitem__)
        assert gate(r,'.context.wdi-equity-size')['status']==('FAIL' if bad else 'PASS')
        assert gate(r,'.manifest.integrity')['status']=='PASS'
        if not bad:
            freshness=gate(r,'.context_freshness.wdi-equity-size');assert freshness['status']=='WARN' and freshness['alert'] is False


@pytest.mark.parametrize('latest_uk',[2021,None])
def test_known_uk_gap_never_exempts_material_worsening(latest_uk):
    files=bundle();cat=json.loads(files['catalog.json']);m=json.loads(files['manifest.json'])
    cat['wdi_equity_size_schema']=m['wdi_equity_size_schema']=1
    files['catalog.json']=json.dumps(cat).encode();m['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    p=payload()
    for point in p['points']:
        if latest_uk is None or point['year']>latest_uk:point['GBR']=None
        elif point['year']==latest_uk:point['GBR']=100.0
    files['wdi-equity-size.json']=json.dumps(p).encode();m['files']['wdi-equity-size.json']=hashlib.sha256(files['wdi-equity-size.json']).hexdigest();files['manifest.json']=json.dumps(m).encode()
    r=health.Report(NOW);health.inspect_bundle(r,'test',files.__getitem__)
    assert gate(r,'.context.wdi-equity-size')['status']=='PASS'
    g=gate(r,'.context_freshness.wdi-equity-size');assert g['status']=='WARN' and g['alert'] is True
    assert g['details']['latest_years']['GBR']==latest_uk


def test_known_uk_gap_does_not_exempt_missing_future_annual_period():
    files=bundle();cat=json.loads(files['catalog.json']);m=json.loads(files['manifest.json'])
    cat['wdi_equity_size_schema']=m['wdi_equity_size_schema']=1
    files['catalog.json']=json.dumps(cat).encode();m['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    p=payload()
    files['wdi-equity-size.json']=json.dumps(p).encode();m['files']['wdi-equity-size.json']=hashlib.sha256(files['wdi-equity-size.json']).hexdigest();files['manifest.json']=json.dumps(m).encode()
    r=health.Report(NOW+timedelta(days=45));health.inspect_bundle(r,'test',files.__getitem__)
    g=gate(r,'.context_freshness.wdi-equity-size');assert g['status']=='WARN' and g['alert'] is True
    assert g['details']['expected_year']==2026 and g['details']['latest_years']['GBR']==2022
