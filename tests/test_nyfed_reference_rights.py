"""Publisher attribution is verified independently of numeric data or digest validity."""
import hashlib
import json
from pathlib import Path
from unittest.mock import Mock

import pandas as pd
import pytest

from nyfed_reference_rights import (REFERENCE_RATE_IDS, reference_rate_rights, reference_rate_csv_fields,
                                    history_reference_rights_errors)
from scripts.add_nyfed_reference_notices import add_notices
from test_health import NOW, addressed_bundle, bundle, catalog, gate, health

ROOT = Path(__file__).resolve().parents[1]


def test_exact_notice_and_distinct_fred_lineage():
    assert REFERENCE_RATE_IDS == {'DFF', 'SOFR'}
    for sid, name in [('SOFR', 'Secured Overnight Financing Rate (SOFR)'),
                      ('DFF', 'Effective Federal Funds Rate (EFFR)')]:
        rights = reference_rate_rights(sid)
        assert rights['notice'] == (f'The {name} is subject to the Terms of Use posted at newyorkfed.org. '
                                     f'The New York Fed is not responsible for publication of the {name} by Mosaic Income, '
                                     'does not endorse any particular republication, and has no liability for your use.')
        assert rights['terms_url'] == 'https://www.newyorkfed.org/privacy/termsofuse'
        assert rights['publisher_url'].startswith('https://www.newyorkfed.org/markets/reference-rates/')
        assert reference_rate_csv_fields(sid)['Publisher notice'] == rights['notice']
    assert 'Board H.15 via FRED (DFF), Daily, 7-Day' in reference_rate_rights('DFF')['source_lineage']
    assert 'prior business day' in reference_rate_rights('DFF')['source_lineage']
    assert 'March 1, 2016' in reference_rate_rights('DFF')['source_lineage']
    assert 'volume-weighted mean of brokered trades' in reference_rate_rights('DFF')['source_lineage']
    assert reference_rate_rights('DGS10') is None
    assert reference_rate_csv_fields('DGS10') == {}


@pytest.mark.parametrize('sid', sorted(REFERENCE_RATE_IDS))
@pytest.mark.parametrize('mutation', ['absent', 'forged', 'source'])
def test_health_requires_exact_catalog_metadata(sid, mutation):
    c = catalog()
    row = next(i for i in c['indicators'] if i['series_id'] == sid)
    if mutation == 'absent':
        row.pop('reference_rate_rights')
    elif mutation == 'forged':
        row['reference_rate_rights']['notice'] = 'Synthetic invalid notice'
    else:
        row['source_url'] = 'https://example.test/'
    r = health.Report(NOW)
    health.check_catalog(r, 'test', c)
    assert gate(r, '.reference_rate_rights.catalog')['status'] == 'FAIL'
    assert gate(r, '.reference_rate_rights.catalog')['details']['invalid_series'] == [sid]
    assert r.payload()['alert_required']


@pytest.mark.parametrize('sid', sorted(REFERENCE_RATE_IDS))
@pytest.mark.parametrize('addressed', [False, True])
def test_health_rejects_missing_notice_even_with_valid_matching_hashes(sid, addressed):
    files = addressed_bundle()[0] if addressed else bundle()
    m = json.loads(files['manifest.json'])
    paths = [f'series/{sid}.json']
    if addressed:
        paths += [f"releases/{m['release_id']}/{paths[0]}"]
    for path in paths:
        payload = json.loads(files[path])
        payload.pop('reference_rate_rights')
        files[path] = json.dumps(payload).encode()
        m['files'][path] = hashlib.sha256(files[path]).hexdigest()
    files['manifest.json'] = json.dumps(m).encode()
    r = health.Report(NOW)
    health.inspect_bundle(r, 'test', files.__getitem__)
    assert gate(r, '.manifest.integrity')['status'] == 'PASS'
    if addressed:
        assert gate(r, '.release.companions')['status'] == 'PASS'
    assert gate(r, '.reference_rate_rights.histories')['status'] == 'FAIL'
    assert set(gate(r, '.reference_rate_rights.histories')['details']['invalid_locations']) == set(paths)


@pytest.mark.parametrize('fault', ['source_manifest', 'definition', 'evidence', 'archive'])
def test_teaching_history_notice_gate_covers_every_DFF_presentation(fault):
    files = bundle()
    m = json.loads(files['manifest.json'])
    h = json.loads(files['history.json'])
    case = next(c for c in h['cases'] if 'DFF' in c['indicators'])
    if fault == 'source_manifest':
        h['manifest']['sources']['DFF'].pop('reference_rate_rights')
    elif fault == 'definition':
        case['variants']['pre']['indicators']['DFF']['definition'].pop('reference_rate_rights')
    elif fault == 'evidence':
        case['variants']['full']['evidence'][0].pop('Publisher notice')
    else:
        case['archives'] = [{'series_id': 'DFF', 'Archived value': 4.5}]
    files['history.json'] = json.dumps(h).encode()
    m['files']['history.json'] = hashlib.sha256(files['history.json']).hexdigest()
    files['manifest.json'] = json.dumps(m).encode()
    r = health.Report(NOW)
    health.inspect_bundle(r, 'test', files.__getitem__)
    assert gate(r, '.manifest.integrity')['status'] == 'PASS'
    assert gate(r, '.reference_rate_rights.histories')['status'] == 'FAIL'
    assert r.payload()['alert_required']


def strip_metadata(value):
    keys = {'reference_rate_rights', *reference_rate_csv_fields('DFF')}
    if isinstance(value, dict):
        return {k: strip_metadata(v) for k, v in value.items() if k not in keys}
    if isinstance(value, list):
        return [strip_metadata(v) for v in value]
    return value


@pytest.mark.parametrize('addressed', [False, True])
def test_static_replay_preserves_values_all_other_files_and_manifest_inventory(tmp_path, addressed):
    files = addressed_bundle()[0] if addressed else bundle()
    m = json.loads(files['manifest.json'])
    targets = {'catalog.json', 'history.json', *[f'series/{sid}.json' for sid in REFERENCE_RATE_IDS]}
    if addressed:
        targets |= {f"releases/{m['release_id']}/series/{sid}.json" for sid in REFERENCE_RATE_IDS}
    for name in targets:
        files[name] = json.dumps(strip_metadata(json.loads(files[name]))).encode()
        m['files'][name] = hashlib.sha256(files[name]).hexdigest()
    files['manifest.json'] = json.dumps(m).encode()
    for name, raw in files.items():
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(raw)
    if addressed:
        with pytest.raises(ValueError, match='Refusing to rewrite a release-addressed generation'):
            add_notices(tmp_path)
        assert all((tmp_path/name).read_bytes() == raw for name,raw in files.items())
        return
    assert add_notices(tmp_path) == len(targets)
    first = {name: (tmp_path/name).read_bytes() for name in files}
    assert add_notices(tmp_path) == len(targets)
    assert all((tmp_path/name).read_bytes() == raw for name, raw in first.items())
    assert all(first[name] == files[name] for name in files if name not in targets | {'manifest.json'})
    for name in targets:
        assert strip_metadata(json.loads(first[name])) == json.loads(files[name])
    final_manifest = json.loads(first['manifest.json'])
    assert set(final_manifest['files']) == set(m['files'])
    assert final_manifest['live_feeds'] == m['live_feeds'] == 65
    assert final_manifest['total_feeds'] == m['total_feeds'] == 77
    assert final_manifest['generated'] == m['generated']
    r = health.Report(NOW)
    health.inspect_bundle(r, 'test', first.__getitem__)
    assert gate(r, '.reference_rate_rights.catalog')['status'] == 'PASS'
    assert gate(r, '.reference_rate_rights.histories')['status'] == 'PASS'
    assert r.payload()['status'] == 'WARN'



@pytest.mark.parametrize('fault', ['digest', 'unmanifested'])
def test_replay_refuses_unverified_prior_bytes_without_writing(tmp_path, fault):
    files=bundle()
    for name, raw in files.items():
        path=tmp_path/name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(raw)
    if fault=='digest':
        name='series/SOFR.json'
        files[name]=b'{}'
    else:
        name='unmanifested/SOFR.json'
        files[name]=b'{}'
    path=tmp_path/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(files[name])
    with pytest.raises(ValueError, match='Manifest digest mismatch' if fault=='digest' else 'Unmanifested reference-rate history'):
        add_notices(tmp_path)
    assert all((tmp_path/name).read_bytes()==raw for name,raw in files.items())

def test_checked_in_reference_rate_metadata_preserves_legacy_vendor_snapshot():
    root = ROOT / 'web/data'
    m = json.loads((root/'manifest.json').read_bytes())
    c = json.loads((root/'catalog.json').read_bytes())
    assert m['live_feeds'] == 65 and m['total_feeds'] == 77
    for sid in REFERENCE_RATE_IDS:
        row = next(i for i in c['indicators'] if i['series_id'] == sid)
        assert row['reference_rate_rights'] == reference_rate_rights(sid)
        assert json.loads((root/f'series/{sid}.json').read_bytes())['reference_rate_rights'] == reference_rate_rights(sid)
    assert not history_reference_rights_errors(json.loads((root/'history.json').read_bytes()))
    assert all(hashlib.sha256((root/name).read_bytes()).hexdigest()==digest for name,digest in m['files'].items())
    historical = ROOT / 'engine/data/market_history'
    frozen = json.loads((historical/'manifest.json').read_bytes())
    assert frozen['sources']['DFF']['reference_rate_rights'] == reference_rate_rights('DFF')
    assert all(hashlib.sha256((historical/name).read_bytes()).hexdigest()==digest for name,digest in frozen['files'].items())


def test_export_attaches_reference_rate_metadata_without_modifying_other_rows(tmp_path, monkeypatch):
    from scripts import export_data
    from risk_data import RiskDataService, FetchResult
    import market_history_data
    def fetch(_self, item, lookback_days, now):
        return FetchResult(pd.DataFrame(columns=['date', item.series_id]), 'Unavailable', now.isoformat(), 'test', live_ok=False)
    monkeypatch.setattr(RiskDataService, 'fetch', fetch)
    class StopAfterCatalog(Exception):
        pass
    monkeypatch.setattr(market_history_data, 'load_history', Mock(side_effect=StopAfterCatalog))
    with pytest.raises(StopAfterCatalog):
        export_data.export(tmp_path, offline=False)
    c = json.loads((tmp_path/'catalog.json').read_bytes())
    for row in c['indicators']:
        sid = row['series_id']
        assert row.get('reference_rate_rights') == reference_rate_rights(sid)
        data = json.loads((tmp_path/f'series/{sid}.json').read_bytes())
        assert data.get('reference_rate_rights') == reference_rate_rights(sid)
        assert data['points'] == []
