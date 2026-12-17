import copy
from datetime import datetime,timezone,timedelta
import json
import pytest
from scripts import capture_vintage as cv

def snapshot(when, points,live=True):
    return {'schema':1,'release_generated':when,'captured_at':when,'series':{'SOFR':{'live_ok':live,'points':[{'date':d,'value':v} for d,v in points]}},'contexts':{}}

def write(directory,payload):
    sha=cv.digest(cv.canonical(payload))
    path=directory/(sha+'.json');path.write_bytes(cv.canonical({'sha256':sha,'payload':payload}));return path

def test_as_of_does_not_use_later_revisions(tmp_path):
    a=snapshot('2026-12-15T21:00:00+00:00',[('2026-12-14',4)])
    b=snapshot('2026-12-16T21:00:00+00:00',[('2026-12-14',4.1),('2026-12-15',4.2)])
    write(tmp_path,a);write(tmp_path,b)
    assert cv.as_of(tmp_path,'2026-12-15T20:59:59+00:00') is None
    assert cv.as_of(tmp_path,'2026-12-15T21:00:00+00:00')==a
    assert cv.compare(a,b)==[{'series':'SOFR','kind':'revision','date':'2026-12-14','before':4,'after':4.1, **cv.reference_rate_csv_fields('SOFR')},
                             {'series':'SOFR','kind':'new_observation','date':'2026-12-15','before':None,'after':4.2, **cv.reference_rate_csv_fields('SOFR')}]
    assert cv.present_vintage(a)['series']['SOFR']['reference_rate_rights']==cv.reference_rate_rights('SOFR')
    assert 'reference_rate_rights' not in a['series']['SOFR']

def test_source_failure_not_mass_revision(tmp_path):
    a=snapshot('2026-12-15T21:00:00+00:00',[('2026-12-14',4)])
    b=snapshot('2026-12-16T21:00:00+00:00',[],False)
    write(tmp_path,a);write(tmp_path,b)
    assert cv.as_of(tmp_path,'2026-12-17T00:00:00+00:00')==b
    assert cv.compare(a,b)[0]['kind']=='source_unavailable_or_not_captured'

def test_tampered_archive_is_rejected(tmp_path):
    path=write(tmp_path,snapshot('2026-12-15T21:00:00+00:00',[('2026-12-14',4)]))
    body=json.loads(path.read_bytes());body['payload']['series']['SOFR']['points'][0]['value']=0
    path.write_text(json.dumps(body))
    with pytest.raises(ValueError):cv.load_capture(path)

def test_capture_verifies_manifest_and_rejects_offline(tmp_path):
    data=tmp_path/'data';archive=tmp_path/'archive';data.mkdir();(data/'series').mkdir()
    generated=(datetime.now(timezone.utc)-timedelta(minutes=5)).isoformat()
    entries=[{'series_id':sid,'transform':'level','reliability':'official','source_url':'https://fred.stlouisfed.org/series/'+sid if cv.reference_rate_rights(sid) else 'https://example.test','unit':'%',
              'retrieved':generated,'live_ok':True,'observation':{'value':2},
              **({'reference_rate_rights':cv.reference_rate_rights(sid)} if cv.reference_rate_rights(sid) else {})} for sid in cv.SERIES]
    catalog={'generated':generated,'mode':'scheduled','indicators':entries}
    def build():
        (data/'catalog.json').write_bytes(cv.canonical(catalog))
        for i in entries:
            sid=i['series_id'];(data/'series'/f'{sid}.json').write_bytes(cv.canonical({'series_id':sid,'generated':generated,'points':[{'date':'2026-12-14',sid:2}],
                 **({'reference_rate_rights':cv.reference_rate_rights(sid)} if cv.reference_rate_rights(sid) else {})}))
        files={str(p.relative_to(data)):cv.digest(p.read_bytes()) for p in data.rglob('*.json') if p.name!='manifest.json'}
        (data/'manifest.json').write_bytes(cv.canonical({'generated':generated,'files':files}))
    valuation={'generated':generated,'metrics':[{'id':'NCBCEPNW','source_sha256':'a'*64,
                    'error':None,'points':[{'date':'2026-09-30','value':210}]}]}
    (data/'corporate-valuation.json').write_bytes(cv.canonical(valuation))
    build()
    path=cv.capture(data,archive)
    payload=cv.load_capture(path)
    assert len(payload['series'])==len(cv.SERIES)
    assert payload['series']['SOFR']['reference_rate_rights']==cv.reference_rate_rights('SOFR')
    assert 'reference_rate_rights' not in payload['series']['DGS10']
    assert payload['contexts']['corporate-valuation.json']==valuation
    assert cv.observations(payload)['corporate-valuation.json/NCBCEPNW']=={'2026-09-30':210}
    assert cv.instant(payload['captured_at'])>=cv.instant(generated)
    sofr=next(i for i in entries if i['series_id']=='SOFR')
    rights=sofr.pop('reference_rate_rights');build()
    with pytest.raises(ValueError,match='Missing or mismatched New York Fed'):
        cv.capture(data,archive)
    sofr['reference_rate_rights']=rights;build()
    (data/'series'/'SOFR.json').write_text('{}')
    with pytest.raises(ValueError,match='digest mismatch'):cv.capture(data,archive)
    catalog['mode']='offline';build()
    with pytest.raises(ValueError,match='offline'):cv.capture(data,archive)
