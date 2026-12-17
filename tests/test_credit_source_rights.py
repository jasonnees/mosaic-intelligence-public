"""Publication rights checks use synthetic sentinels, never publisher values."""
from dataclasses import asdict
import hashlib
import importlib
import json
from pathlib import Path
import subprocess
import sys
from unittest.mock import Mock

import pandas as pd
import pytest

from indicator_guidance import GUIDES, direction, data_warning
from risk_catalog import BY_ID, WATCH_RULES
from risk_data import Observation, RiskDataService, assess, assess_result, transform_frame
from source_rights import WITHHELD_IDS, withheld_row, withheld_series, WITHHELD_REASON, ENERGY_HELD_EVIDENCE, ENERGY_WITHHELD_REASON, VIX_HELD_EVIDENCE, VIX_WITHHELD_REASON, PMMS_HELD_EVIDENCE, PMMS_WITHHELD_REASON, withheld_reason
from test_health import NOW, catalog, bundle, addressed_bundle, gate, health

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))


@pytest.mark.parametrize('sid', sorted(WITHHELD_IDS))
def test_rights_hold_blocks_all_fetchers_and_transform_even_if_input_exists(sid):
    fred, archive, eia = Mock(), Mock(), Mock()
    item = BY_ID[sid]
    result = RiskDataService(fred=fred, archive=archive, eia=eia).fetch(item, 0, NOW)
    assert not fred.mock_calls and not archive.mock_calls and not eia.mock_calls
    assert result.frame.empty and result.live_ok is False and result.fetched_at is None
    obs = assess_result(result, item, NOW)
    assert (obs.value, obs.observed_at, obs.age_days, obs.status, obs.watch) == (
        None, None, None, 'rights-withheld', 'Unavailable')
    assert data_warning(obs, item) == withheld_reason(sid)
    injected = pd.DataFrame({'date': ['2026-11-28'], sid: [987654321]})
    assert transform_frame(injected, item).empty
    assert assess(injected, item, NOW) == obs
    assert direction(injected, item, NOW).label == 'Not evaluated'
    forged = Observation(987654321, '2026-11-28', 0, 'fresh', 'Watch', 'Synthetic')
    assert direction(injected, item, NOW, observation=forged).label == 'Not evaluated'
    assert data_warning(forged, item) == withheld_reason(sid)
    if sid == 'VIXCLS':
        assert WATCH_RULES[sid][:2] == ('gt', 30)
        assert withheld_row(sid, NOW.isoformat())['rule'] is None
    else:
        assert sid not in WATCH_RULES
    assert withheld_row(sid, NOW.isoformat())['guide'] == asdict(GUIDES[sid])
    assert withheld_row(sid, NOW.isoformat())['retrieved'] is None



def test_source_specific_holds_distinguish_redistribution_scope_from_approval_requirements():
    assert WITHHELD_IDS == {'SP500', 'DJIA', 'NASDAQCOM', 'CSUSHPINSA', 'BAMLC0A0CM', 'BAMLH0A0HYM2',
                            'DCOILWTICO', 'DCOILBRENTEU', 'DHHNGSP', 'VIXCLS', 'MORTGAGE15US', 'MORTGAGE30US'}
    assert set(ENERGY_HELD_EVIDENCE) == {'DCOILWTICO', 'DCOILBRENTEU', 'DHHNGSP'}
    assert set(PMMS_HELD_EVIDENCE) == {'MORTGAGE15US', 'MORTGAGE30US'}
    for sid in WITHHELD_IDS:
        row = withheld_row(sid, NOW.isoformat())
        if sid in ENERGY_HELD_EVIDENCE:
            assert row['rights_policy']['upstream_source_url'] == ENERGY_HELD_EVIDENCE[sid]
            assert row['observation']['detail'] == ENERGY_WITHHELD_REASON
            assert row['domain'] == 'inflation' and row['reliability'] == 'third-party'
            assert row['unit'] == row['raw_unit'] == ('dollars per million BTU' if sid == 'DHHNGSP' else 'dollars per barrel')
        elif sid == 'VIXCLS':
            assert row['rights_policy']['upstream_source_url'] == VIX_HELD_EVIDENCE[sid]
            assert row['observation']['detail'] == VIX_WITHHELD_REASON
            assert row['domain'] == 'equity' and row['unit'] == row['raw_unit'] == 'index'
            assert row['observation']['watch'] == 'Unavailable' and row['rule'] is None
        elif sid in PMMS_HELD_EVIDENCE:
            assert row['rights_policy']['upstream_source_url'] == 'https://www.freddiemac.com/terms/linking'
            assert row['observation']['detail'] == PMMS_WITHHELD_REASON
            assert row['domain'] == 'housing' and row['unit'] == row['raw_unit'] == '%'
            assert row['frequency'] == 'weekly' and row['max_age_days'] == 21
            assert row['reliability'] == 'third-party' and row['observation']['watch'] == 'Unavailable'
        else:
            assert row['observation']['detail'] == WITHHELD_REASON
            assert 'upstream_source_url' not in row['rights_policy']
    assert not {'GASREGW', 'ELEC.PRICE.US-RES.M', 'HOUST', 'USSTHPI', 'SOFR', 'DFF'} & WITHHELD_IDS


def test_live_export_skips_all_held_ids_before_service_fetch(tmp_path, monkeypatch):
    import export_data
    import market_history_data
    from risk_data import FetchResult
    sid_seen = []
    def mock_fetch(_self, item, lookback_days, now):
        sid_seen.append(item.series_id)
        assert item.series_id not in WITHHELD_IDS
        return FetchResult(pd.DataFrame(columns=['date', item.series_id]), 'Unavailable',
                           now.isoformat(), 'test', live_ok=False)
    monkeypatch.setattr(RiskDataService, 'fetch', mock_fetch)
    class StopAfterCatalog(Exception):
        pass
    def stop():
        raise StopAfterCatalog
    monkeypatch.setattr(market_history_data, 'load_history', stop)
    with pytest.raises(StopAfterCatalog):
        export_data.export(tmp_path, offline=False)
    assert len(sid_seen) == 77 - len(WITHHELD_IDS)
    exported = json.loads((tmp_path / 'catalog.json').read_bytes())
    for sid in WITHHELD_IDS:
        assert next(i for i in exported['indicators'] if i['series_id'] == sid) == withheld_row(sid, exported['generated'])
        assert json.loads((tmp_path / f'series/{sid}.json').read_bytes()) == withheld_series(sid, exported['generated'])


@pytest.mark.parametrize('mutate', [
    lambda r: r['observation'].update(value=987654321),
    lambda r: r['observation'].update(observed_at='2026-11-28'),
    lambda r: r.update(live_ok=True),
    lambda r: r['direction'].update(change=987654321),
    lambda r: r.update(retrieved=NOW.isoformat()),
    lambda r: r['rights_policy'].update(checked_at='2026-11-28T00:00:00Z'),
    lambda r: r.update(extra_value=987654321),
    lambda r: r.update(series_id='S70'),
])
@pytest.mark.parametrize('sid', sorted(WITHHELD_IDS))
def test_catalog_fails_even_with_valid_77_inventory_if_hold_missing_or_leaks(mutate, sid):
    c = catalog()
    item = next(i for i in c['indicators'] if i['series_id'] == sid)
    mutate(item)
    r = health.Report(NOW)
    health.check_catalog(r, 'x', c)
    assert gate(r, '.catalog')['status'] == 'PASS'
    assert gate(r, '.publication_rights.catalog')['status'] == 'FAIL'
    assert r.payload()['alert_required']


@pytest.mark.parametrize('sid', sorted(WITHHELD_IDS))
@pytest.mark.parametrize('field', ['points', 'raw_points', 'extra'])
@pytest.mark.parametrize('addressed', [False, True])
def test_history_leak_fails_with_recomputed_and_matching_manifest_digests(sid, field, addressed):
    files = addressed_bundle()[0] if addressed else bundle()
    m = json.loads(files['manifest.json'])
    paths = [f'series/{sid}.json']
    if addressed:
        paths += [f"releases/{m['release_id']}/{paths[0]}"]
    for path in paths:
        data = json.loads(files[path])
        data[field] = [{'date': '2026-11-28', sid: 987654321}]
        files[path] = json.dumps(data).encode()
        m['files'][path] = hashlib.sha256(files[path]).hexdigest()
    files['manifest.json'] = json.dumps(m).encode()
    r = health.Report(NOW)
    health.inspect_bundle(r, 'x', files.__getitem__)
    assert gate(r, '.manifest.integrity')['status'] == 'PASS'
    if addressed:
        assert gate(r, '.release.companions')['status'] == 'PASS'
    assert gate(r, '.publication_rights.history')['status'] == 'FAIL'
    assert set(gate(r, '.publication_rights.history')['details']['failed_paths']) == set(paths)


def test_checked_in_bundle_is_sanitized_idempotently_and_preserves_all_manifest_digests():
    m = json.loads((ROOT / 'web/data/manifest.json').read_bytes())
    c = json.loads((ROOT / 'web/data/catalog.json').read_bytes())
    assert m['total_feeds'] == len(c['indicators']) == 77
    assert m['live_feeds'] == sum(i['live_ok'] is True for i in c['indicators']) == 77 - len(WITHHELD_IDS)
    for sid in WITHHELD_IDS:
        assert next(i for i in c['indicators'] if i['series_id'] == sid) == withheld_row(sid, c['generated'])
        assert json.loads((ROOT / f'web/data/series/{sid}.json').read_bytes()) == withheld_series(sid, c['generated'])
    for name, digest in m['files'].items():
        assert hashlib.sha256((ROOT / 'web/data' / name).read_bytes()).hexdigest() == digest


def test_sanitizer_rewrites_old_synthetic_metadata_and_addressed_histories_only(tmp_path):
    from sanitize_credit_rights import sanitize
    files, companions = addressed_bundle()
    m = json.loads(files['manifest.json'])
    c = json.loads(files['catalog.json'])
    # Simulate a prior unqualified bundle with fake values, never source values.
    for row in c['indicators']:
        if row['series_id'] in WITHHELD_IDS:
            row.update(live_ok=True, retrieved=c['generated'])
            row['observation'].update(value=987654321, status='fresh', observed_at='2026-11-28')
    files['catalog.json'] = json.dumps(c).encode()
    m['files']['catalog.json'] = hashlib.sha256(files['catalog.json']).hexdigest()
    m['live_feeds'] = 77
    for sid in WITHHELD_IDS:
        name = f'series/{sid}.json'
        raw = json.dumps({'series_id': sid, 'generated': c['generated'], 'points': [{
            'date': '2026-11-28', sid: 987654321}]}).encode()
        for path in [name, companions[name]]:
            files[path] = raw
            m['files'][path] = hashlib.sha256(raw).hexdigest()
    files['manifest.json'] = json.dumps(m).encode()
    for name, raw in files.items():
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(raw)
    assert sanitize(tmp_path) == 1 + 2 * len(WITHHELD_IDS)
    sanitized = {name: (tmp_path/name).read_bytes() for name in files}
    assert sanitize(tmp_path) == 1 + 2 * len(WITHHELD_IDS)
    assert all((tmp_path/name).read_bytes() == raw for name, raw in sanitized.items())
    changed = {name for name in files if sanitized[name] != files[name]}
    assert changed == {'manifest.json','catalog.json', *[f'series/{sid}.json' for sid in WITHHELD_IDS],
                       *[companions[f'series/{sid}.json'] for sid in WITHHELD_IDS]}
    assert all(b'987654321' not in raw for raw in sanitized.values())
    r = health.Report(NOW)
    health.inspect_bundle(r, 'x', sanitized.__getitem__)
    assert r.payload()['status'] == 'WARN' and r.payload()['alert_required']
    assert gate(r, '.publication_rights.catalog')['status'] == gate(r, '.publication_rights.history')['status'] == 'PASS'


def test_health_rights_checks_run_with_standard_library_only(tmp_path):
    # Production scheduled health runner does not install pandas.
    files = bundle()
    for name, raw in files.items():
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(raw)
    code = (
        'import importlib.util,datetime,pathlib; '
        f'spec=importlib.util.spec_from_file_location("health",{str(ROOT / "scripts/check_health.py")!r}); '
        'h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h); '
        f'r=h.Report(datetime.datetime.fromisoformat({NOW.isoformat()!r})); '
        f'h.check_local(r,pathlib.Path({str(tmp_path)!r})); '
        'assert r.payload()["status"]=="WARN"; '
        'assert all(g["status"]=="PASS" for g in r.gates if "publication_rights" in g["id"])'
    )
    result = subprocess.run([sys.executable, '-I', '-S', '-c', code], capture_output=True, text=True, timeout=15)
    assert result.returncode == 0, result.stderr


@pytest.mark.parametrize('sid', sorted(WITHHELD_IDS))
def test_unmanifested_held_history_fails_health_and_blocks_sanitizer(tmp_path, sid):
    from sanitize_credit_rights import sanitize
    files = bundle()
    for name, raw in files.items():
        path = tmp_path / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(raw)
    extra = tmp_path / 'releases' / ('0' * 64) / 'series' / f'{sid}.json'
    extra.parent.mkdir(parents=True)
    extra.write_text(json.dumps({'points': [{sid: 987654321}]}))
    r = health.Report(NOW)
    health.check_local(r, tmp_path)
    assert gate(r, '.publication_rights.history')['status'] == 'PASS'
    assert gate(r, '.publication_rights.unmanifested')['status'] == 'FAIL'
    assert gate(r, '.publication_rights.unmanifested')['details']['failed_paths'] == [
        extra.relative_to(tmp_path).as_posix()]
    with pytest.raises(ValueError, match='Unmanifested rights-held history'):
        sanitize(tmp_path)
    # Fail, rather than silently modifying any existing manifest/file.
    assert all((tmp_path / name).read_bytes() == raw for name, raw in files.items())
