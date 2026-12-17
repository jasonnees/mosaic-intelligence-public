"""French daily history publication hold: use fake inputs only for adversarial tests."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import sys

import pytest

from market_history_rights import MARKER, POLICY, SOURCE, publication_valid, source_manifest_valid
from market_history_data import DATA_DIR, load_history
from test_health import bundle, gate, health, NOW

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
from sanitize_french_history_rights import sanitize


def encoded(x):
    return json.dumps(x, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()


def test_retained_source_and_teaching_snapshot_never_contain_daily_market_data():
    h=json.loads((ROOT/'web/data/history.json').read_bytes())
    assert publication_valid(h)
    assert source_manifest_valid(json.loads((DATA_DIR/'manifest.json').read_bytes()))
    assert {p.name for p in DATA_DIR.iterdir()} == {'macro.csv.gz','vintages.csv.gz','manifest.json'}
    assert len(h['cases'])==12 and sum(len(c['variants']) for c in h['cases'])==24
    assert all(v['market']==[] for c in h['cases'] for v in c['variants'].values())
    assert all(v['evidence'] and v['indicators'] for c in h['cases'] for v in c['variants'].values())
    assert load_history().market.empty


@pytest.mark.parametrize('fault', ['catalog_marker','manifest_marker','history_marker','source_marker',
                                   'source_data','market_file','market_rows','variant_alias',
                                   'case_omitted','case_metadata','unknown_indicator','point_alias','point_array','archive_alias','history_alias'])
def test_health_rejects_rehashed_daily_market_payload_or_marker_failure(fault):
    files=bundle()
    m=json.loads(files['manifest.json']); c=json.loads(files['catalog.json']); h=json.loads(files['history.json'])
    variant=h['cases'][-1]['variants']['pre']
    if fault=='catalog_marker': c.pop(MARKER)
    elif fault=='manifest_marker': m.pop(MARKER)
    elif fault=='history_marker': h.pop(MARKER)
    elif fault=='source_marker': h['manifest'].pop(MARKER)
    elif fault=='source_data': h['manifest']['sources']['market']['raw_sha256']='0'*64
    elif fault=='market_file': h['manifest']['files']['market.csv.gz']='0'*64
    elif fault=='market_rows': variant['market']=[{'date':'2026-12-01','return_pct':987654321}]
    elif fault=='variant_alias': variant['wealth']=[987654321]
    elif fault=='case_omitted': h['cases'].pop()
    elif fault=='case_metadata': h['cases'][0]['investigate']='An obsolete daily chart claim'
    elif fault=='unknown_indicator': variant['indicators']['OTHER']={'definition':{},'points':[]}
    elif fault=='point_alias': next(iter(variant['indicators'].values()))['points']=[{'date':'2026-12-01','value':4.5,'index_100':987654321}]
    elif fault=='point_array': next(iter(variant['indicators'].values()))['points']=[{'date':'2026-12-01','value':[987654321]}]
    elif fault=='archive_alias': h['cases'][-1]['archives']=[{'series_id':'DFF','drawdown_pct':987654321}]
    elif fault=='history_alias':
        files['old/history.json']=encoded(h)
        m['files']['old/history.json']=hashlib.sha256(files['old/history.json']).hexdigest()
    for path,value in (('catalog.json',c),('history.json',h)):
        files[path]=encoded(value);m['files'][path]=hashlib.sha256(files[path]).hexdigest()
    files['manifest.json']=encoded(m)
    report=health.Report(NOW);health.inspect_bundle(report,'test',files.__getitem__)
    assert gate(report,'.manifest.integrity')['status']=='PASS'
    assert gate(report,'.publication_rights.daily_market')['status']=='FAIL'
    assert report.payload()['alert_required']


def test_local_rejects_unmanifested_market_or_history_copy(tmp_path):
    for name,content in bundle().items():
        p=tmp_path/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(content)
    bad=tmp_path/'legacy';bad.mkdir()
    (bad/'history.json').write_bytes(b'{}')
    (bad/'market.csv.gz').write_bytes(b'fake')
    report=health.Report(NOW);health.check_local(report,tmp_path)
    g=gate(report,'.publication_rights.daily_market_unmanifested')
    assert g['status']=='FAIL'
    assert g['details']['failed_paths']==['legacy/history.json','legacy/market.csv.gz']


def test_source_loader_rejects_legacy_extra_file_before_any_market_read(tmp_path):
    shutil.copytree(DATA_DIR,tmp_path/'source')
    (tmp_path/'source'/'market.csv.gz').write_bytes(b'fake never opened')
    with pytest.raises(ValueError,match='Unexpected or missing'):
        load_history(tmp_path/'source')


def test_deterministic_sanitizer_replays_synthetic_legacy_scope_and_preserves_macro(tmp_path):
    src=tmp_path/'source';dst=tmp_path/'data'
    shutil.copytree(DATA_DIR,src)
    # Copy already approved macro/evidence and source metadata only; make the
    # old daily source and arrays wholly synthetic.
    shutil.copytree(ROOT/'web/data',dst)
    engine_manifest=json.loads((src/'manifest.json').read_bytes())
    h=json.loads((dst/'history.json').read_bytes())
    c=json.loads((dst/'catalog.json').read_bytes())
    m=json.loads((dst/'manifest.json').read_bytes())
    expected=copy.deepcopy(h)
    protected_macro_hashes={p:hashlib.sha256((src/p).read_bytes()).hexdigest() for p in ('macro.csv.gz','vintages.csv.gz')}
    (src/'market.csv.gz').write_bytes(b'fake synthetic source no provider observations')
    fake_digest=hashlib.sha256((src/'market.csv.gz').read_bytes()).hexdigest()
    for source in [engine_manifest,h['manifest']]:
        source.pop(MARKER);source['files']['market.csv.gz']=fake_digest
        source['sources']['market']={'name':'Synthetic former benchmark'}
    h.pop(MARKER);c.pop(MARKER);m.pop(MARKER)
    h['cases'][-1]['variants']['pre']['market']=[{'date':'2026-12-01','return_pct':987654321}]
    (src/'manifest.json').write_bytes(encoded(engine_manifest))
    for name,data in [('history.json',h),('catalog.json',c)]:
        raw=encoded(data);(dst/name).write_bytes(raw);m['files'][name]=hashlib.sha256(raw).hexdigest()
    (dst/'manifest.json').write_bytes(encoded(m))
    old_files=dict(m['files'])
    sanitize(src,dst)
    assert not (src/'market.csv.gz').exists()
    assert json.loads((dst/'history.json').read_bytes())==expected
    assert publication_valid(expected)
    after=json.loads((dst/'manifest.json').read_bytes())
    assert set(after['files'])==set(old_files)
    for path,digest in after['files'].items():
        assert hashlib.sha256((dst/path).read_bytes()).hexdigest()==digest
        if path not in ('history.json','catalog.json'):assert digest==old_files[path]
    assert after['live_feeds']==m['live_feeds']
    for path,digest in protected_macro_hashes.items():
        assert hashlib.sha256((src/path).read_bytes()).hexdigest()==digest
    before={p:hashlib.sha256(p.read_bytes()).hexdigest() for p in tmp_path.rglob('*') if p.is_file()}
    sanitize(src,dst)
    assert {p:hashlib.sha256(p.read_bytes()).hexdigest() for p in tmp_path.rglob('*') if p.is_file()}==before

def test_sanitizer_refuses_addressed_and_symlinked_publication(tmp_path):
    src=tmp_path/'source';dst=tmp_path/'data'
    shutil.copytree(DATA_DIR,src);shutil.copytree(ROOT/'web/data',dst)
    path=dst/'manifest.json';m=json.loads(path.read_bytes());old=path.read_bytes()
    m['release_id']='a'*64;path.write_bytes(encoded(m))
    with pytest.raises(ValueError,match='Release-addressed'):
        sanitize(src,dst)
    path.write_bytes(old)
    (dst/'history.json').rename(dst/'alias.json')
    (dst/'history.json').symlink_to('alias.json')
    with pytest.raises(ValueError,match='Invalid manifest path'):
        sanitize(src,dst)
    assert (dst/'history.json').is_symlink()
