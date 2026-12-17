"""Exact PortWatch acquisition and publication hold; synthetic evidence only."""
from copy import deepcopy
from datetime import datetime, timezone
import json

import pytest

import macro_watch
from macro_sources import (PORTWATCH_IDS, PORTWATCH_HOLD_REASON, PORTWATCH_RIGHTS_POLICY,
                           SOURCE_REGISTRY, assess_domain_health)
from scripts.check_health import Report, check_portwatch_hold, check_macro_governance, check_macro_sources
from test_macro_governance_health import sample_payload

NOW = datetime(2026, 12, 13, tzinfo=timezone.utc)


def blocked(*args, **kwargs):
    raise AssertionError("Held PortWatch source must not be requested")


def held_payload():
    data = sample_payload()
    watches, sources, series = macro_watch._shipping_watch(NOW)
    data['schema'] = 2
    data['sources'] = [row for row in data['sources'] if not row['id'].startswith('portwatch:')] + sources
    data['watches'].update(shipping=watches, shipping_patterns=macro_watch._shipping_route_patterns(watches))
    data['series']['shipping'] = series
    data['domain_health'] = assess_domain_health(data['sources'])
    manifest = {'macro_watch_sources_current': sum(row['status'] == 'current' for row in data['sources']),
                'macro_watch_sources_total': len(data['sources'])}
    return deepcopy(data), manifest


def check(data, manifest, offline=False):
    report = Report(NOW)
    check_portwatch_hold(report, 'test', data, manifest, offline=offline)
    return report.gates[0]


def test_hold_never_invokes_transport_and_does_not_fabricate_retrieval(monkeypatch):
    monkeypatch.setattr(macro_watch, '_shipping_watch_from_source', blocked)
    monkeypatch.setattr(macro_watch, '_port_rows', blocked)
    monkeypatch.setattr(macro_watch.requests, 'get', blocked)
    data, manifest = held_payload()
    assert manifest == {'macro_watch_sources_current':19, 'macro_watch_sources_total':27}
    assert check(data, manifest)['status'] == 'PASS'
    sources = [row for row in data['sources'] if row['id'].startswith('portwatch:')]
    assert len(sources) == 8
    assert all(s['status'] == 'unavailable' and s['retrieved'] is None and
               s['latest_observation'] is None and s['error'] == PORTWATCH_HOLD_REASON
               and s['rights_policy'] == PORTWATCH_RIGHTS_POLICY for s in sources)
    assert all(not p for p in data['series']['shipping'].values())
    assert data['watches']['shipping_patterns'][0]['status'] == 'not evaluated'


def test_expected_shipping_quorum_warns_and_alerts_other_domains_unchanged():
    data, manifest = held_payload()
    report = Report(NOW)
    read = lambda _: json.dumps(data)
    check_macro_governance(report, read)
    gate = report.gates[0]
    assert gate['status'] == 'WARN' and gate['alert']
    assert gate['details']['problems'] == {}
    assert gate['details']['domains_below_quorum'] == {
        'shipping': {'current_sources': 0, 'source_count': 8, 'minimum_current': 5}}
    assert all(x['quorum_met'] for k,x in data['domain_health'].items() if k != 'shipping')
    assert report.payload()['alert_required']
    check_macro_sources(report, read)
    source_gate = report.gates[-1]
    assert source_gate['status'] == 'WARN' and source_gate['alert']
    assert all(source_gate['details']['problems']['portwatch:'+cp] == 'unavailable' for cp in PORTWATCH_IDS)


@pytest.mark.parametrize('defect', [
    'source-current', 'source-receipt', 'source-value', 'missing-source', 'source-terms',
    'history', 'extra-history', 'watch-number', 'watch-mean', 'watch-baseline', 'watch-date',
    'watch-evaluated', 'watch-extra', 'pattern-results', 'pattern-evaluated',
    'quorum-changed', 'manifest-current', 'manifest-total',
])
def test_hold_rejects_even_self_consistent_republished_evidence(defect):
    data, manifest = held_payload()
    source = next(r for r in data['sources'] if r['id'] == 'portwatch:chokepoint1')
    watch = data['watches']['shipping'][0]
    pattern = data['watches']['shipping_patterns'][0]
    if defect == 'source-current': source['status'] = 'current'
    elif defect == 'source-receipt': source['retrieved'] = NOW.isoformat()
    elif defect == 'source-value': source['numeric_value'] = 1
    elif defect == 'missing-source': data['sources'].remove(source)
    elif defect == 'source-terms': source['rights_policy']['terms_url'] = 'https://example.com'
    elif defect == 'history': data['series']['shipping']['chokepoint1'] = [{'date':'2026-12-11','value':1}]
    elif defect == 'extra-history': data['series']['shipping']['unexpected'] = []
    elif defect == 'watch-number': watch['latest_transits'] = 1
    elif defect == 'watch-mean': watch['seven_day_average'] = 1
    elif defect == 'watch-baseline': watch['seasonal_baseline'] = 1
    elif defect == 'watch-date': watch['observed_at'] = '2026-12-11'
    elif defect == 'watch-evaluated': watch['status'] = 'no signal'
    elif defect == 'watch-extra': watch['unexpected'] = 1
    elif defect == 'pattern-results': pattern['suez_below_baseline_pct'] = 1
    elif defect == 'pattern-evaluated': pattern['status'] = 'not indicated'
    elif defect == 'quorum-changed': data['domain_health']['shipping']['minimum_current'] = 0
    elif defect == 'manifest-current': manifest['macro_watch_sources_current'] = 27
    elif defect == 'manifest-total': manifest['macro_watch_sources_total'] = 19
    assert check(data, manifest)['status'] == 'FAIL'


def test_offline_preview_does_not_claim_any_verification():
    data = {'schema':1, 'sources':[], 'watches':{'shipping':[]}, 'series':{'shipping':{}}}
    m = {'macro_watch_sources_current':0, 'macro_watch_sources_total':0}
    assert check(data,m,True)['status'] == 'PASS'
    assert check(data,m,False)['status'] == 'FAIL'
    data['series']['shipping']['chokepoint1'] = [{'date':'2026-12-11','value':1}]
    assert check(data,m,True)['status'] == 'FAIL'


def test_build_macro_watch_actual_shipping_path_never_calls_held_transport(monkeypatch):
    def source(sid):
        return {"id":sid, **SOURCE_REGISTRY[sid], "status":"current"}
    monkeypatch.setattr(macro_watch, "_port_rows", blocked)
    monkeypatch.setattr(macro_watch, "_shipping_watch_from_source", blocked)
    monkeypatch.setattr(macro_watch.requests, "get", blocked)
    monkeypatch.setattr(macro_watch, "_fetch_currencies", lambda now: ([],[source("currency:"+ccy) for ccy in macro_watch.CCYS],{}))
    monkeypatch.setattr(macro_watch, "_fetch_climate", lambda now: ({},source("climate:global"),[]))
    monkeypatch.setattr(macro_watch, "_fetch_debt", lambda now: ({},source("debt:us"),[]))
    monkeypatch.setattr(macro_watch, "_fetch_treasury_auctions", lambda now: ({},source("debt:auctions"),[]))
    monkeypatch.setattr(macro_watch, "_fetch_tic", lambda now: ({},source("flows:tic"),[]))
    monkeypatch.setattr(macro_watch, "_fetch_tic_holdings", lambda now: ({},source("flows:tic_holdings"),[]))
    monkeypatch.setattr(macro_watch, "_fetch_trade", lambda now: ([],[source("trade:exports"),source("trade:imports")],{}))
    data = macro_watch.build_macro_watch(NOW)
    assert data["generated"] == NOW.isoformat()
    manifest = {"macro_watch_sources_current":19, "macro_watch_sources_total":27}
    assert check(data,manifest)["status"] == "PASS"
    assert all(x["quorum_met"] for k,x in data["domain_health"].items() if k != "shipping")


def test_private_transport_defaults_fail_closed_before_network(monkeypatch):
    monkeypatch.setattr(macro_watch.requests,'get',blocked)
    with pytest.raises(macro_watch.PortWatchPageError,match='acquisition_withheld'):
        macro_watch._port_page('chokepoint1',0)
    with pytest.raises(macro_watch.PortWatchPageError,match='acquisition_withheld'):
        macro_watch._port_rows('chokepoint1')


def test_manifest_rejects_extra_listed_macro_watch_history_and_uses_first_verified_bytes():
    from test_health import addressed_bundle, gate
    from scripts.check_health import inspect_bundle
    from release_paths import release_id_for
    import hashlib
    files,_ = addressed_bundle()
    manifest=json.loads(files['manifest.json'])
    catalog=json.loads(files['catalog.json'])
    catalog['mode']='offline'
    files['catalog.json']=json.dumps(catalog).encode()
    manifest['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    assert manifest['release_id']==release_id_for(manifest['generated'])
    raw=json.dumps({'schema':1,'generated':manifest['generated'],'sources':[],
                    'watches':{'shipping':[]},'series':{'shipping':{}}}).encode()
    alias=f"releases/{manifest['release_id']}/macro-watch.json"
    for name in ('macro-watch.json',alias):
        files[name]=raw
        manifest['files'][name]=hashlib.sha256(raw).hexdigest()
    manifest.update(macro_watch_sources_current=0,macro_watch_sources_total=0)
    files['manifest.json']=json.dumps(manifest).encode()
    calls=[]
    def read(name):
        calls.append(name)
        if name=='macro-watch.json' and calls.count(name)>1:
            raise AssertionError('must reuse first digest-verified snapshot')
        return files[name]
    report=Report(NOW)
    inspect_bundle(report,'test',read)
    assert calls.count('macro-watch.json')==1
    assert gate(report,'.publication_rights.portwatch_paths')['status']=='PASS'
    assert gate(report,'.publication_rights.portwatch')['status']=='PASS'
    # Otherwise valid hash, but an extra non-release path is not approved.
    files['old/macro-watch.json']=raw
    manifest['files']['old/macro-watch.json']=hashlib.sha256(raw).hexdigest()
    files['manifest.json']=json.dumps(manifest).encode()
    report=Report(NOW)
    inspect_bundle(report,'test',files.__getitem__)
    assert gate(report,'.manifest.integrity')['status']=='PASS'
    assert gate(report,'.publication_rights.portwatch_paths')['status']=='FAIL'


def test_local_unmanifested_macro_watch_path_fails(tmp_path):
    from test_health import bundle, gate
    from scripts.check_health import check_local
    files=bundle()
    for name,raw in files.items():
        p=tmp_path/name
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_bytes(raw)
    stale=tmp_path/'old/macro-watch.json'
    stale.parent.mkdir()
    stale.write_bytes(b'{}') # no publisher data
    report=Report(NOW)
    check_local(report,tmp_path)
    g=gate(report,'.publication_rights.portwatch_unmanifested')
    assert g['status']=='FAIL' and g['details']['failed_paths']==['old/macro-watch.json']
