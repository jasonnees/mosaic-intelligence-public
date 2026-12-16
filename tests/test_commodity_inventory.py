from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace

import pytest

import commodity_inventory as ci
from test_health import bundle, gate, health, NOW


def fixture(days, published='11/25/2026', next_release='12/2/2026'):
    months = {}
    for d,v in days:
        months.setdefault(d.strftime('%Y-%b'), []).append((d.strftime('%m/%d'),v))
    rows = []
    for month, cells in months.items():
        cells = cells + [('', '')]*(5-len(cells))
        rows.append(f"<tr><td class='B6'>{month}</td>" + ''.join(f"<td class='B5'>{d}</td><td class='B3'>{v}</td>" for d,v in cells) + '</tr>')
    return (f'<title>{ci.TITLE}</title>' + ''.join(rows) + f"<td class='F2'>Release Date: {published}</td><td class='F2'>Next Release Date: {next_release}</td>").encode()


def points_fixture(last=date(2026,11,20), missing=None):
    first=last-timedelta(weeks=261)
    return [(first+timedelta(weeks=i), 'NA' if i==missing else f'{400000+i:,}') for i in range(262)]


def test_source_date_and_exact_reference_computation():
    raw=fixture([(date(2016,9,30),'500,000'),*points_fixture()])
    points,published,next_release=ci.parse_source(raw,NOW.date())
    assert points[0]['date']=='2021-11-19'
    assert (published,next_release)==('2026-11-25','2026-12-02')
    latest=points[-1]
    assert latest=={'date':'2026-11-20','value':400261}
    seasonal=ci.seasonal(points)
    assert [p['value'] for p in seasonal['reference']]==[400209,400157,400104,400052,400000]
    assert seasonal['mean']==400104.4
    assert seasonal['min']==400000 and seasonal['max']==400209
    assert seasonal['difference']==pytest.approx(156.6)


@pytest.mark.parametrize('missing',[52,261])
def test_missing_exact_reference_or_latest_is_not_filled(missing):
    pts,*_=ci.parse_source(fixture(points_fixture(missing=missing)),NOW.date())
    result=ci.seasonal(pts)
    assert result['difference'] is None
    if missing==52:
        assert result['mean'] is None and result['min'] is None and result['max'] is None
    else:
        assert pts[-1]['value'] is None


def test_missing_week_marked_null_and_cutover_excludes_predefinition():
    days=[(date(2016,9,30),'1'),(date(2016,10,7),'2'),(date(2016,10,21),'4')]
    points,*_=ci.parse_source(fixture(days),NOW.date())
    assert points==[{'date':'2016-10-07','value':2},{'date':'2016-10-14','value':None},{'date':'2016-10-21','value':4}]
    assert ci.seasonal(points)['mean'] is None


@pytest.mark.parametrize('change',[
    lambda b:b.replace(b'Thousand Barrels',b'Million Barrels'),
    lambda b:b.replace(b'11/20',b'11/19'),
    lambda b:b.replace(b'11/20',b'11/13'),
    lambda b:b.replace(b'400,261',b'NaN'),
    lambda b:b.replace(b'11/25/2026',b'12/25/2026'),
])
def test_reject_wrong_semantics_or_invalid_dates(change):
    with pytest.raises(ValueError): ci.parse_source(change(fixture(points_fixture())),NOW.date())


@pytest.mark.parametrize('changes', [{'status_code':302},{'url':'https://other.example/data'},{'history':[1]},{'headers':{'Content-Type':'application/json'}}])
def test_reject_redirect_unapproved_origin_or_representation(changes):
    response=dict(status_code=200,url=ci.SOURCE_URL,history=[],headers={'Content-Type':'text/html'},content=fixture(points_fixture()))
    response.update(changes)
    def get(url,**kwargs):
        assert url==ci.SOURCE_URL and kwargs['allow_redirects'] is False
        return SimpleNamespace(**response)
    output=ci.build_inventory(NOW,get=get)
    assert not output['points'] and output['retrieved'] is None and output['sha256'] is None
    ci.validate_inventory(output,NOW,NOW.isoformat())


def payload(now=NOW,missing=None):
    pts,pub,nxt=ci.parse_source(fixture(points_fixture(missing=missing)),now.date())
    return {**ci._empty(now,None),'points':pts,'published':pub,'next_release':nxt,'retrieved':now.isoformat(),'sha256':'a'*64,'seasonal':ci.seasonal(pts)}


def test_freshness_distinguishes_release_due_from_late_and_keeps_observations():
    p=payload();ci.validate_inventory(p,NOW,NOW.isoformat())
    assert ci.assess_inventory(p,NOW)['status']=='current'
    assert ci.assess_inventory(p,NOW+timedelta(days=3))['status']=='due'
    assert ci.assess_inventory(p,NOW+timedelta(days=4))['status']=='late'
    assert p['points'][-1]['date']=='2026-11-20'
    assert ci.assess_inventory(payload(missing=261),NOW)['status']=='partial'
    assert ci.assess_inventory(payload(missing=52),NOW)['missing_reference']


def test_validate_rejects_inconsistent_inputs():
    p=payload();p['seasonal']['mean']+=1
    with pytest.raises(ValueError):ci.validate_inventory(p,NOW,NOW.isoformat())
    p=payload();p['points'][-1]['value']=True
    with pytest.raises(ValueError):ci.validate_inventory(p,NOW,NOW.isoformat())
    p=payload();p['retrieved']=(NOW-timedelta(days=1)).isoformat()
    with pytest.raises(ValueError):ci.validate_inventory(p,NOW,NOW.isoformat())


def test_health_checks_semantics_even_when_manifest_digest_matches():
    files=bundle();cat=json.loads(files['catalog.json']);m=json.loads(files['manifest.json'])
    cat['commodity_inventory_schema']=m['commodity_inventory_schema']=1
    files['catalog.json']=json.dumps(cat).encode();m['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    p=payload()
    for bad in [False,True]:
        q=deepcopy(p)
        if bad:q['seasonal']['reference'][0]['value']+=1
        files['commodity-inventory.json']=json.dumps(q).encode();m['files']['commodity-inventory.json']=hashlib.sha256(files['commodity-inventory.json']).hexdigest();files['manifest.json']=json.dumps(m).encode()
        r=health.Report(NOW);health.inspect_bundle(r,'test',files.__getitem__)
        assert gate(r,'.context.commodity-inventory')['status']==('FAIL' if bad else 'PASS')
        assert gate(r,'.manifest.integrity')['status']=='PASS'


def test_health_validation_import_and_offline_build_without_site_packages():
    engine = Path(ci.__file__).resolve().parent
    code = """
import sys
from datetime import datetime, timezone
sys.path.insert(0, sys.argv[1])
from commodity_inventory import assess_inventory, build_inventory, validate_inventory
now = datetime(2026, 12, 1, tzinfo=timezone.utc)
for offline in (True, False):
    unavailable = build_inventory(now, offline=offline)
    validate_inventory(unavailable, now, now.isoformat())
    assert assess_inventory(unavailable, now)['status'] == 'unavailable'
    assert unavailable['sha256'] is None and unavailable['retrieved'] is None
    assert 'Offline' in unavailable['error'] if offline else 'source unavailable' in unavailable['error']
assert 'requests' not in sys.modules
"""
    result = subprocess.run([sys.executable, '-S', '-c', code, str(engine)],
                            capture_output=True, text=True)
    assert result.returncode == 0, result.stderr

def test_request_exception_is_unavailable_not_false_provenance():
    import requests
    def get(url, **kwargs):
        assert url == ci.SOURCE_URL and kwargs['allow_redirects'] is False
        raise requests.Timeout()
    result = ci.build_inventory(NOW, get=get)
    assert result['points'] == [] and result['sha256'] is None and result['retrieved'] is None
    ci.validate_inventory(result, NOW, NOW.isoformat())
