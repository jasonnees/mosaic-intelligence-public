from datetime import datetime, timezone
import hashlib
import json

import pytest
import reading_archive as archive
from scripts import check_health

NOW = datetime(2026, 12, 21, 15, tzinfo=timezone.utc)
SEED = json.loads(archive.SEED.read_bytes())


def release(generated, rows=None):
    rid = archive.release_id_for(generated)
    catalog = dict(mode='scheduled', generated=generated, release_id=rid, indicators=[])
    if rows is not None:
        catalog['reading_archive'] = rows
    raw = json.dumps(catalog).encode()
    manifest = dict(generated=generated, release_id=rid, files={'catalog.json': hashlib.sha256(raw).hexdigest()})
    return {'manifest.json': json.dumps(manifest).encode(), 'catalog.json': raw}


def run(tmp_path, monkeypatch, current, previous, generated=NOW.isoformat()):
    files = release(generated)
    (tmp_path / 'catalog.json').write_bytes(files['catalog.json'])
    manifest = json.loads(files['manifest.json'])
    monkeypatch.setattr(archive, 'capture', lambda *_: current)
    archive.retain(tmp_path, manifest, NOW, previous)
    raw = (tmp_path / 'catalog.json').read_bytes()
    catalog = archive.verify_file(raw, manifest, 'catalog.json')
    assert catalog['indicators'] == []
    return catalog['reading_archive'], {'manifest.json': json.dumps(manifest).encode(), 'catalog.json': raw}


def test_newer_capture_survives_repeated_failures_and_is_replaced_on_recovery(tmp_path, monkeypatch):
    captured = '2026-12-19T15:00:00+00:00'
    row = dict(SEED['BOPTEXP'], value=123456, retrieved=captured, generated=captured)
    previous = release(captured, {'BOPTEXP': row})
    failed, files = run(tmp_path, monkeypatch, {}, previous.__getitem__, '2026-12-20T15:00:00+00:00')
    assert failed == {**SEED, 'BOPTEXP': row}
    assert run(tmp_path, monkeypatch, {}, files.__getitem__)[0] == failed
    recovered = {key: dict(value, generated=NOW.isoformat(), retrieved=NOW.isoformat())
                 for key, value in SEED.items()}
    assert run(tmp_path, monkeypatch, recovered, lambda _: pytest.fail('Unexpected fetch'))[0] == recovered


def test_reject_mixed_release_or_failed_read(tmp_path, monkeypatch):
    previous = release('2026-12-19T00:00:00+00:00', SEED)
    previous['catalog.json'] = previous['catalog.json'].replace(b'331355', b'999999')
    assert run(tmp_path, monkeypatch, {}, previous.__getitem__)[0] == SEED

    def unavailable(_):
        raise TimeoutError()
    assert run(tmp_path, monkeypatch, {}, unavailable)[0] == SEED


@pytest.mark.parametrize('patch', [
    {'observed': '2026-10-02'}, {'retrieved': '2027-02-01T00:00:00Z'},
    {'value': True}, {'value': float('inf')}, {'payload_sha256': 'bad'}, {'watch': 'current'},
])
def test_archive_health_rejects_unqualified_readings(patch):
    report = check_health.Report(NOW)
    rows = {'BOPTEXP': dict(SEED['BOPTEXP'], **patch)}
    check_health.check_catalog(report, 'test', json.loads(release(NOW.isoformat(), rows)['catalog.json']))
    assert next(g for g in report.gates if g['id']=='test.reading_archive')['status']=='FAIL'


@pytest.mark.parametrize('sid', ['SP500', 'VIXCLS', 'portwatch:chokepoint1', 'MORTGAGE30US', 'unknown'])
def test_only_qualified_ids(sid):
    with pytest.raises(ValueError):
        archive.validate_archive({sid: SEED['BOPTEXP']}, NOW.isoformat())


def test_unavailable_source_files_remain_empty(tmp_path):
    from corporate_valuation import valuation_context
    from real_dollar_index import build_real_dollar
    generated = NOW.isoformat()
    data = {'corporate-valuation.json': valuation_context(NOW, offline=True),
            'real-dollar-index.json': build_real_dollar(NOW, offline=True),
            'macro-watch.json': dict(generated=generated, sources=[], series={'trade': {}})}
    manifest = json.loads(release(generated)['manifest.json'])
    for name, obj in data.items():
        raw = json.dumps(obj).encode()
        (tmp_path / name).write_bytes(raw)
        manifest['files'][name] = hashlib.sha256(raw).hexdigest()
    assert archive.capture(tmp_path, manifest, NOW) == {}
    (tmp_path / 'macro-watch.json').write_bytes(b'{}')
    with pytest.raises(ValueError, match='digest'):
        archive.capture(tmp_path, manifest, NOW)
