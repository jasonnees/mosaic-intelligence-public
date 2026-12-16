from copy import deepcopy
from datetime import datetime, timedelta, timezone
import hashlib
import json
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


@pytest.mark.parametrize('change',[{'status_code':302},{'url':'https://unapproved.example/'},{'history':[1]},{'headers':{'Content-Type':'text/html'}}])
def test_reject_unapproved_transport(change):
    response={'status_code':200,'url':wdi.URL,'history':[],'headers':{'Content-Type':'application/json'},'content':fixture()};response.update(change)
    def get(url,**kwargs):
        assert url==wdi.URL and kwargs['allow_redirects'] is False
        return SimpleNamespace(**response)
    p=wdi.build_size_context(NOW,get=get)
    assert not p['points'] and p['sha256'] is None and p['source_collection_updated'] is None
    wdi.validate_size_context(p,NOW,NOW.isoformat())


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
