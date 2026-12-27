"""Independent failure fixtures for health gates; no live network required."""
from datetime import datetime, timedelta, timezone
from dataclasses import asdict
import hashlib
import http.client
import importlib.util
import io
import json
from pathlib import Path
import socket
import ssl
from urllib.error import HTTPError, URLError

import pytest

SPEC = importlib.util.spec_from_file_location('check_health', Path(__file__).resolve().parents[1] / 'scripts/check_health.py')
health = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(health)
NOW = datetime(2026, 11, 29, 12, tzinfo=timezone.utc)
from source_rights import WITHHELD_IDS, withheld_row, withheld_series
from nyfed_reference_rights import REFERENCE_RATE_IDS, reference_rate_rights, attach_history_reference_rights
from market_history_catalog import REGIMES, SERIES
from market_history_rights import MARKER, POLICY, SOURCE


def catalog():
    ids = [f'S{i}' for i in range(77) if i not in range(76 - len(WITHHELD_IDS), 76)]
    ids[-3:-1] = sorted(REFERENCE_RATE_IDS)
    return {'generated': NOW.isoformat(), 'expires': (NOW + timedelta(hours=36)).isoformat(),
            'indicators': [{'series_id': sid, 'live_ok': True, 'retrieved': NOW.isoformat(),
                            **({'reference_rate_rights': reference_rate_rights(sid), 'source_url': 'https://fred.stlouisfed.org/series/' + sid} if sid in REFERENCE_RATE_IDS else {}),
                            'max_age_days': 100, 'timing': {},
                            'observation': {'value': 4.5, 'observed_at': '2026-11-01',
                                            'status': 'fresh', 'watch': 'No fixed threshold'}}
                           for sid in ids] +
                          [withheld_row(sid, NOW.isoformat()) for sid in sorted(WITHHELD_IDS)]}


def macro():
    return {'generated': NOW.isoformat(), 'expires': (NOW + timedelta(hours=36)).isoformat(),
            'cpi': {'retrieved': NOW.isoformat(), 'groups': {'CPI1': 'One'}, 'detail': {'CPI2': 'Two'},
                    'indexes': [{'date': '2026-11-01', 'CPI1': 100, 'CPI2': 101}],
                    'errors': [], 'weights': {'2025': {}},
                    'periods': {m: {'effects': [{'date': '2026-11-01'}]} for m in ['1', '12']}},
            'gdp': {'retrieved': NOW.isoformat(), 'stack': {'2': 'Consumption'}, 'errors': [],
                    'points': [{'date': '2026-10-01', '1': 2.5, '2': 1.5}]}}


def gate(report, suffix):
    return next(g for g in report.gates if g['id'].endswith(suffix))


def test_healthy_catalog_has_only_explicit_rights_hold_warnings():
    r = health.Report(NOW)
    health.check_catalog(r, 'test', catalog())
    assert r.payload()['status'] == 'WARN'
    assert r.payload()['alert_required']
    assert {g['id'] for g in r.gates if g['status'] != 'PASS'} == {'test.feeds','test.availability'}
    assert gate(r, '.feeds')['details']['live'] == 77 - len(WITHHELD_IDS)
    assert set(gate(r, '.availability')['details']['series']) == WITHHELD_IDS
    assert gate(r, '.publication_rights.catalog')['status'] == 'PASS'


@pytest.mark.parametrize('delta,status', [(25, 'PASS'), (27, 'WARN'), (37, 'FAIL')])
def test_snapshot_age_thresholds(delta, status):
    c = catalog()
    c['generated'] = (NOW - timedelta(hours=delta)).isoformat()
    c['expires'] = (NOW - timedelta(hours=delta) + timedelta(hours=36)).isoformat()
    r = health.Report(NOW)
    health.check_snapshot(r, 'test', c)
    assert gate(r, '.snapshot')['status'] == status


@pytest.mark.parametrize('field,value', [('generated', 'not-a-date'), ('generated', '2027-01-01'), ('expires', '2030-01-01')])
def test_invalid_or_future_snapshot_fails(field, value):
    c = catalog()
    c[field] = value
    r = health.Report(NOW)
    health.check_snapshot(r, 'test', c)
    assert gate(r, '.snapshot')['status'] == 'FAIL'


def test_publication_deadline_overrides_observation_age():
    c = catalog()
    i = c['indicators'][0]
    i['observation']['observed_at'] = '2026-06-01'
    i['timing']['deadline'] = '2026-12-01'
    r = health.Report(NOW)
    health.check_catalog(r, 'test', c)
    assert gate(r, '.staleness')['status'] == 'PASS'
    i['timing']['deadline'] = '2026-11-28'
    r = health.Report(NOW)
    health.check_catalog(r, 'test', c)
    assert gate(r, '.staleness')['status'] == 'WARN'


def test_known_gap_is_separate_and_does_not_trigger_alert():
    c = catalog()
    c['indicators'][0]['observation'].update(status='insufficient history', value=None,
                                           known_limitation='documented_prior_year_gap')
    r = health.Report(NOW)
    health.check_catalog(r, 'test', c)
    assert gate(r, '.known_gaps')['status'] == 'WARN'
    assert gate(r, '.availability')['status'] == 'WARN'
    assert set(gate(r, '.availability')['details']['series']) == WITHHELD_IDS
    assert gate(r, '.known_gaps')['alert'] is False
    assert r.payload()['alert_required']


def test_partial_and_widespread_feed_failure_have_different_severity():
    c = catalog()
    eligible = 77 - len(WITHHELD_IDS)
    slack = eligible - 65
    assert slack >= 0
    for i in c['indicators'][:slack]:
        i['live_ok'] = False
        r = health.Report(NOW)
        health.check_catalog(r, 'test', c)
        assert gate(r, '.feeds')['status'] == 'WARN'
    r = health.Report(NOW)
    health.check_catalog(r, 'test', c)
    assert gate(r, '.feeds')['details']['live'] == 65
    assert gate(r, '.feeds')['status'] == 'WARN'
    assert gate(r, '.feeds')['alert'] is True
    c['indicators'][slack]['live_ok'] = False
    r = health.Report(NOW)
    health.check_catalog(r, 'test', c)
    assert gate(r, '.feeds')['details']['live'] == 64
    assert gate(r, '.feeds')['status'] == 'FAIL'
    assert gate(r, '.feeds')['alert'] is True


def test_current_rights_holds_leave_no_core_feed_slack():
    # The twelve publication holds exhaust the existing 65-of-77 floor.
    # One additional otherwise eligible feed failure is genuinely blocking.
    c = catalog()
    assert len(WITHHELD_IDS) == 12
    r = health.Report(NOW)
    health.check_catalog(r, 'test', c)
    assert gate(r, '.feeds')['details']['live'] == 65
    assert gate(r, '.feeds')['status'] == 'WARN'
    assert gate(r, '.feeds')['alert'] is True
    assert gate(r, '.publication_rights.catalog')['status'] == 'PASS'
    c['indicators'][0]['live_ok'] = False
    r = health.Report(NOW)
    health.check_catalog(r, 'test', c)
    assert gate(r, '.feeds')['details']['live'] == 64
    assert gate(r, '.feeds')['status'] == 'FAIL'
    assert r.payload()['alert_required']
    assert gate(r, '.publication_rights.catalog')['status'] == 'PASS'


def test_missing_future_and_invalid_watch_are_detected():
    c = catalog()
    c['indicators'][0]['observation']['observed_at'] = '2026-12-01'
    c['indicators'][1]['observation'].update(status='missing', value=None, observed_at=None)
    c['indicators'][2]['observation'].update(status='stale', watch='Not triggered')
    r = health.Report(NOW)
    health.check_catalog(r, 'test', c)
    assert gate(r, '.validity')['status'] == 'FAIL'
    assert gate(r, '.availability')['status'] == 'WARN'


def test_retrieval_timestamp_expires_separately():
    c = catalog()
    c['indicators'][0]['retrieved'] = (NOW-timedelta(hours=37)).isoformat()
    r = health.Report(NOW)
    health.check_catalog(r, 'test', c)
    assert gate(r, '.retrieval')['status'] == 'FAIL'


def test_missing_macro_component_not_replaced_by_zero():
    m = macro()
    m['cpi']['indexes'][0]['CPI2'] = None
    r = health.Report(NOW)
    health.check_macro(r, 'test', m)
    assert gate(r, '.cpi.components')['status'] == 'WARN'
    assert gate(r, '.cpi.components')['details']['missing'] == ['CPI2']


def test_missing_macro_and_expired_weights_are_visible():
    m = macro()
    m['gdp']['points'] = []
    m['cpi']['weights'] = {'2024': {}}
    r = health.Report(NOW)
    health.check_macro(r, 'test', m)
    assert gate(r, '.gdp.coverage')['status'] == 'FAIL'
    assert gate(r, '.cpi.weights')['status'] == 'WARN'


def bundle():
    c = catalog()
    c[MARKER] = POLICY
    cases = [{**asdict(r), 'variants': {
        variant: {'market': [], 'indicators': {sid: {'definition': {}, 'points': []} for sid in r.indicators},
                  'evidence': [{'Series': sid} for sid in r.indicators]} for variant in ('pre','full')}, 'archives': []}
             for r in REGIMES]
    history = attach_history_reference_rights({MARKER: POLICY, 'manifest': {
        MARKER: POLICY, 'schema_version': 1, 'built_at': NOW.isoformat(),
        'snapshot_cutoff': '2024-12-31', 'classification': 'Synthetic test fixture',
        'files': {'macro.csv.gz': '0'*64, 'vintages.csv.gz': '1'*64},
        'sources': {**{sid: {} for sid in SERIES}, 'vintages': {}, 'market': dict(SOURCE),
                    'DFF': {'url': 'https://fred.stlouisfed.org/series/DFF'}}}, 'cases': cases})
    files = {'catalog.json': json.dumps(c).encode(), 'macro.json': json.dumps(macro()).encode(),
             'history.json': json.dumps(history).encode(), 'portfolio.json': b'{}'}
    files.update({f'series/{sid}.json': json.dumps({'series_id': sid, 'generated': c['generated'],
                  'points': [{'date': '2026-11-01', sid: 4.5}],
                  **({'reference_rate_rights': reference_rate_rights(sid)} if sid in REFERENCE_RATE_IDS else {})}).encode()
                  for item in c['indicators'] if (sid := item['series_id']) not in WITHHELD_IDS})
    files.update({f'series/{sid}.json': json.dumps(withheld_series(sid, c['generated'])).encode() for sid in WITHHELD_IDS})
    manifest = {MARKER: POLICY, 'generated': c['generated'], 'live_feeds': 77 - len(WITHHELD_IDS), 'total_feeds': 77,
                'files': {name: hashlib.sha256(raw).hexdigest() for name, raw in files.items()}}
    files['manifest.json'] = json.dumps(manifest).encode()
    return files


def addressed_bundle():
    files = bundle()
    from release_paths import release_companions, release_id_for
    c = json.loads(files['catalog.json'])
    m = json.loads(files['manifest.json'])
    release_id = release_id_for(c['generated'])
    c['release_id'] = m['release_id'] = release_id
    files['catalog.json'] = json.dumps(c).encode()
    m['files']['catalog.json'] = hashlib.sha256(files['catalog.json']).hexdigest()
    companions = release_companions(m['files'], release_id)
    for canonical, alias in companions.items():
        files[alias] = files[canonical]
        m['files'][alias] = m['files'][canonical]
    files['manifest.json'] = json.dumps(m).encode()
    return files, companions


def test_addressed_bundle_preserves_complete_canonical_checks():
    files, companions = addressed_bundle()
    r = health.Report(NOW)
    health.inspect_bundle(r, 'test', files.__getitem__)
    assert r.payload()['status'] == 'WARN'
    assert {g['id'] for g in r.gates if g['status'] != 'PASS'} == {'test.data.feeds','test.data.availability'}
    assert gate(r, '.release.companions')['status'] == 'PASS'
    assert gate(r, '.manifest.integrity')['details']['checked_files'] == 81 + len(companions)
    assert set(companions) == {'macro.json', *[f"series/{i['series_id']}.json" for i in catalog()['indicators']]}


@pytest.mark.parametrize('which', ['canonical', 'companion'])
@pytest.mark.parametrize('defect', ['old', 'missing'])
def test_addressed_and_canonical_bytes_must_match_independently(which, defect):
    files, companions = addressed_bundle()
    canonical = 'series/S76.json'
    target = canonical if which == 'canonical' else companions[canonical]
    if defect == 'old':
        payload = json.loads(files[target])
        payload['generated'] = (NOW - timedelta(hours=12)).isoformat()
        files[target] = json.dumps(payload).encode()
    else:
        del files[target]
    r = health.Report(NOW)
    health.inspect_bundle(r, 'test', files.__getitem__)
    assert gate(r, '.manifest.coverage')['status'] == 'PASS'
    assert gate(r, '.manifest.integrity')['details']['failed_files'] == [target]


@pytest.mark.parametrize('fault', ['omitted_alias', 'different_digest', 'old_path', 'catalog_marker_missing',
                                   'manifest_marker_missing', 'invalid_marker', 'unadvertised_aliases'])
def test_addressed_manifest_must_advertise_one_complete_matching_generation(fault):
    files, companions = addressed_bundle()
    m = json.loads(files['manifest.json'])
    c = json.loads(files['catalog.json'])
    alias = companions['series/S76.json']
    if fault == 'omitted_alias':
        del m['files'][alias]
    elif fault == 'different_digest':
        # Even a self-consistent stale alias digest is not equal to canonical.
        old_payload = json.loads(files[alias])
        old_payload['generated'] = (NOW - timedelta(hours=12)).isoformat()
        files[alias] = json.dumps(old_payload).encode()
        m['files'][alias] = hashlib.sha256(files[alias]).hexdigest()
    elif fault == 'old_path':
        old_alias = alias.replace(m['release_id'], '0' * 64)
        m['files'][old_alias] = m['files'].pop(alias)
    elif fault == 'catalog_marker_missing':
        del c['release_id']
    elif fault == 'manifest_marker_missing':
        del m['release_id']
    elif fault == 'invalid_marker':
        c['release_id'] = m['release_id'] = '../escape'
    elif fault == 'unadvertised_aliases':
        del c['release_id'], m['release_id']
    files['catalog.json'] = json.dumps(c).encode()
    m['files']['catalog.json'] = hashlib.sha256(files['catalog.json']).hexdigest()
    files['manifest.json'] = json.dumps(m).encode()
    r = health.Report(NOW)
    health.inspect_bundle(r, 'test', files.__getitem__)
    assert gate(r, '.manifest.coverage')['status'] == 'PASS'
    assert gate(r, '.release.companions')['status'] == 'FAIL'
    # A bad pointer cannot suppress the original canonical integrity evidence.
    assert any(g['id'].endswith('.manifest.integrity') for g in r.gates)
    if fault == 'different_digest':
        assert gate(r, '.manifest.integrity')['status'] == 'PASS'


def test_remote_addresses_both_canonical_and_generation_paths_once():
    files, companions = addressed_bundle()
    assets = {'': b'Mosaic Income /js/app.js /styles.css id="content"',
              'js/app.js': b'effectiveObservation', 'js/model.js': b'function simulate',
              'js/ecb-calendar.js': b'function assessPublication',
              'styles.css': b'.masthead', 'assets/plotly.min.js': b'plotly',
              'assets/mosaic-income-wordmark.png': b'\x89PNG\r\n\x1a\n'}
    calls = []
    def get(url):
        path = url.removeprefix('https://mosaicincome.com/')
        calls.append(path)
        return files[path[5:]] if path.startswith('data/') else assets[path]
    r = health.Report(NOW)
    health.check_remote(r, 'https://mosaicincome.com', get=get,
                        expected_manifest_sha256=hashlib.sha256(files['manifest.json']).hexdigest())
    assert gate(r, '.release.expected')['status'] == 'PASS'
    assert gate(r, '.release.companions')['status'] == 'PASS'
    assert gate(r, '.manifest.integrity')['status'] == 'PASS'
    for name in companions.keys() | set(companions.values()):
        assert calls.count('data/' + name) == 1


def test_independent_audit_appended_after_export_is_only_canonical():
    files, companions = addressed_bundle()
    m = json.loads(files['manifest.json'])
    files['cycles-source-audit.json'] = b'{"fixture":"derived source-audit metadata only"}'
    m['files']['cycles-source-audit.json'] = hashlib.sha256(files['cycles-source-audit.json']).hexdigest()
    files['manifest.json'] = json.dumps(m).encode()
    r = health.Report(NOW)
    health.inspect_bundle(r, 'test', files.__getitem__)
    assert r.payload()['status'] == 'WARN'
    assert {g['id'] for g in r.gates if g['status'] != 'PASS'} == {'test.data.feeds','test.data.availability'}
    assert gate(r, '.release.companions')['details']['listed_files'] == len(companions)
    assert gate(r, '.manifest.integrity')['details']['checked_files'] == 82 + len(companions)


def test_every_manifest_file_is_checked():
    files = bundle()
    files['series/S76.json'] = b'changed'
    r = health.Report(NOW)
    health.inspect_bundle(r, 'test', files.__getitem__)
    assert gate(r, '.manifest.integrity')['details']['failed_files'] == ['series/S76.json']


def test_manifest_path_traversal_is_rejected_without_reading():
    files = bundle()
    m = json.loads(files['manifest.json'])
    m['files']['../secret.json'] = '0'*64
    files['manifest.json'] = json.dumps(m).encode()
    calls = []
    def read(name):
        calls.append(name)
        return files[name]
    r = health.Report(NOW)
    health.inspect_bundle(r, 'test', read)
    assert gate(r, '.manifest.coverage')['status'] == 'FAIL'
    assert '../secret.json' not in calls


def test_unconfigured_site_cannot_report_pass():
    r = health.Report(NOW)
    health.check_remote(r, '')
    assert r.payload()['status'] == 'WARN'
    assert gate(r, '.config')['details']['monitored'] is False
    r = health.Report(NOW)
    health.check_remote(r, '', required=True)
    assert r.payload()['status'] == 'FAIL'


def test_offline_site_is_failure_without_network_exception_leak():
    r = health.Report(NOW)
    def fail(url):
        raise RuntimeError('private diagnostic')
    health.check_remote(r, 'https://mosaicincome.com', get=fail)
    assert gate(r, '.uptime')['status'] == 'FAIL'
    assert 'private diagnostic' not in json.dumps(r.payload())


def test_successful_html_fallback_does_not_count_as_data_health():
    r = health.Report(NOW)
    page = b'Mosaic Income /js/app.js /styles.css id="content"'
    health.check_remote(r, 'https://mosaicincome.com', get=lambda url: page)
    assert gate(r, '.uptime')['status'] == 'PASS'
    assert gate(r, '.assets')['status'] == 'FAIL'
    assert gate(r, '.catalog.json.read')['status'] == 'FAIL'


def test_remote_reads_published_data_not_checkout():
    files = bundle()
    c = json.loads(files['catalog.json'])
    c['expires'] = '2026-11-28T00:00:00Z'
    files['catalog.json'] = json.dumps(c).encode()
    assets = {'': b'Mosaic Income /js/app.js /styles.css id="content"',
              'js/app.js': b'effectiveObservation', 'js/model.js': b'function simulate',
              'js/ecb-calendar.js': b'function assessPublication',
              'styles.css': b'.masthead', 'assets/plotly.min.js': b'plotly',
              'assets/mosaic-income-wordmark.png': b'\x89PNG\r\n\x1a\n'}
    def get(url):
        path = url.removeprefix('https://mosaicincome.com/')
        return files[path[5:]] if path.startswith('data/') else assets[path]
    r = health.Report(NOW)
    health.check_remote(r, 'https://mosaicincome.com', get=get)
    assert gate(r, '.data.snapshot')['status'] == 'FAIL'
    assert gate(r, '.manifest.integrity')['status'] == 'FAIL'


def test_complete_local_bundle_warns_only_about_rights_holds(tmp_path):
    for name, content in bundle().items():
        p = tmp_path / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(content)
    r = health.Report(NOW)
    health.check_local(r, tmp_path)
    assert r.payload()['status'] == 'WARN'
    assert {g['id'] for g in r.gates if g['status'] != 'PASS'} == {'local.data.feeds','local.data.availability'}


def test_malformed_nested_schema_becomes_gate_failure():
    files = bundle()
    m = json.loads(files['macro.json'])
    m['cpi']['periods'] = None
    files['macro.json'] = json.dumps(m).encode()
    r = health.Report(NOW)
    health.inspect_bundle(r, 'test', files.__getitem__)
    assert gate(r, '.macro.schema')['status'] == 'FAIL'


def test_series_latest_value_must_match_catalog_even_if_hash_matches():
    files = bundle()
    series = json.loads(files['series/S0.json'])
    series['points'][0]['S0'] = 50
    files['series/S0.json'] = json.dumps(series).encode()
    manifest = json.loads(files['manifest.json'])
    manifest['files']['series/S0.json'] = hashlib.sha256(files['series/S0.json']).hexdigest()
    files['manifest.json'] = json.dumps(manifest).encode()
    r = health.Report(NOW)
    health.inspect_bundle(r, 'test', files.__getitem__)
    assert gate(r, '.manifest.integrity')['status'] == 'PASS'
    assert gate(r, '.series.consistency')['details']['failed_series'] == ['S0']


@pytest.mark.parametrize('parallel', [False, True])
def test_manifest_mismatch_records_first_read_without_retry(parallel):
    files = bundle()
    name = 'history.json'
    expected = hashlib.sha256(files[name]).hexdigest()
    calls = []
    def read(path):
        calls.append(path)
        # A second read would look healthy; the original mismatch must survive.
        if path == name and calls.count(path) == 1:
            return b'changed'
        return files[path]
    report = health.Report(NOW)
    health.inspect_bundle(report, 'test', read, parallel=parallel)
    result = gate(report, '.manifest.integrity')
    assert result['status'] == 'FAIL'
    assert report.payload()['alert_required'] is True
    assert calls.count(name) == 1
    assert result['details']['failure_details'] == [{
        'path': name, 'reason': 'digest_mismatch', 'expected_sha256': expected,
        'actual_sha256': hashlib.sha256(b'changed').hexdigest(), 'actual_bytes': 7}]
    assert result['details']['failure_details_omitted'] == 0


def test_manifest_read_failure_diagnostics_do_not_leak_exceptions():
    files = bundle()
    def read(name):
        if name == 'history.json':
            raise RuntimeError('https://private.example/?token=secret response body')
        return files[name]
    report = health.Report(NOW)
    health.inspect_bundle(report, 'test', read)
    result = gate(report, '.manifest.integrity')
    detail = result['details']['failure_details'][0]
    assert result['status'] == 'FAIL'
    assert detail['reason'] == 'read_failed'
    assert detail['failure_kind'] == 'unknown'
    assert detail['actual_sha256'] is None and detail['actual_bytes'] is None
    assert 'secret' not in json.dumps(report.payload())
    assert 'private.example' not in json.dumps(report.payload())


@pytest.mark.parametrize('parallel', [False, True])
@pytest.mark.parametrize('make_error,kind,status', [
    (lambda s: HTTPError(s, 503, s, {'Set-Cookie': s}, io.BytesIO(s.encode())), 'http_error', 503),
    (lambda s: HTTPError(s, 404, s, {}, None), 'http_error', 404),
    (lambda s: HTTPError(s, s, s, {}, None), 'http_error', None),
    (lambda s: HTTPError(s, True, s, {}, None), 'http_error', None),
    (lambda s: HTTPError(s, 900, s, {}, None), 'http_error', None),
    (lambda s: TimeoutError(s), 'timeout', None),
    (lambda s: URLError(socket.timeout(s)), 'timeout', None),
    (lambda s: ssl.SSLError(s), 'tls', None),
    (lambda s: URLError(ssl.SSLError(s)), 'tls', None),
    (lambda s: URLError(socket.gaierror(1, s)), 'dns', None),
    (lambda s: ConnectionResetError(s), 'connection', None),
    (lambda s: http.client.RemoteDisconnected(s), 'connection', None),
    (lambda s: http.client.IncompleteRead(s.encode(), 512), 'incomplete_read', None),
    (lambda s: http.client.BadStatusLine(s), 'protocol', None),
    (lambda s: URLError(s), 'transport', None),
    (lambda s: ValueError(s), 'validation', None),
    (lambda s: OSError(s), 'io', None),
    (lambda s: RuntimeError(s), 'unknown', None),
])
def test_integrity_read_failure_type_is_bounded_and_later_success_does_not_mask_failure(parallel, make_error, kind, status):
    files = bundle()
    name = 'series/S0.json'
    private = 'https://private.example/?token=secret response body'
    calls = []

    def read(path):
        calls.append(path)
        if path == name and calls.count(path) == 1:
            raise make_error(private)
        return files[path]

    report = health.Report(NOW)
    health.inspect_bundle(report, 'test', read, parallel=parallel)
    result = gate(report, '.manifest.integrity')
    assert result['status'] == 'FAIL' and result['alert'] is True
    assert report.payload()['alert_required'] is True
    assert result['details']['failed_files'] == [name]
    assert result['details']['failure_details'] == [{
        'path': name, 'reason': 'read_failed', 'failure_kind': kind,
        'expected_sha256': hashlib.sha256(files[name]).hexdigest(),
        'actual_sha256': None, 'actual_bytes': None,
        **({'http_status': status} if status is not None else {})}]
    # The later, independent series consistency read succeeds as before. It
    # cannot repair the first digest-read failure or add automatic retries.
    assert gate(report, '.series.consistency')['status'] == 'PASS'
    assert calls.count(name) == 2
    payload = json.dumps(report.payload())
    assert 'secret' not in payload and 'private.example' not in payload and 'response body' not in payload


def test_integrity_diagnostic_accessor_failure_is_safe():
    class UntrustedReasonError(URLError):
        @property
        def reason(self):
            raise RuntimeError('private secret')

    error = UntrustedReasonError.__new__(UntrustedReasonError)
    assert health.integrity_read_diagnostic(error) == {'failure_kind': 'unknown'}


@pytest.mark.parametrize('parallel', [False, True])
def test_manifest_diagnostics_are_bounded_without_dropping_failures(parallel):
    files = bundle()
    for i in range(25):
        files[f'series/S{i}.json'] = b'changed'
    report = health.Report(NOW)
    health.inspect_bundle(report, 'test', files.__getitem__, parallel=parallel)
    result = gate(report, '.manifest.integrity')
    assert result['status'] == 'FAIL'
    assert result['details']['failed_files'] == [f'series/S{i}.json' for i in range(25)]
    assert len(result['details']['failure_details']) == 20
    assert result['details']['failure_details_omitted'] == 5
    assert all(len(d['path']) <= 240 for d in result['details']['failure_details'])


def test_healthy_manifest_has_no_failure_diagnostics():
    report = health.Report(NOW)
    health.inspect_bundle(report, 'test', bundle().__getitem__)
    result = gate(report, '.manifest.integrity')
    assert result['status'] == 'PASS'
    assert result['details']['failure_details'] == []
    assert result['details']['failure_details_omitted'] == 0


@pytest.mark.parametrize('mode', ['match', 'old_release', 'same_date_different_inventory', 'corrupt_data', 'missing_manifest'])
def test_expected_release_preserves_independent_integrity_checks(mode):
    files = bundle()
    expected = hashlib.sha256(files['manifest.json']).hexdigest()
    if mode in ('old_release', 'same_date_different_inventory'):
        intended = json.loads(files['manifest.json'])
        if mode == 'old_release':
            intended['generated'] = (NOW + timedelta(minutes=1)).isoformat()
        else:
            intended['files']['series/S0.json'] = '0' * 64
        expected = hashlib.sha256(json.dumps(intended).encode()).hexdigest()
    if mode == 'corrupt_data':
        files['history.json'] += b' '
    if mode == 'missing_manifest':
        del files['manifest.json']
    reads = []
    def read(name):
        reads.append(name)
        return files[name]
    report = health.Report(NOW)
    health.inspect_bundle(report, 'remote', read, expected_manifest_sha256=expected)
    assert reads.count('manifest.json') == 1
    assert gate(report, '.release.expected')['status'] == ('PASS' if mode in ('match', 'corrupt_data') else 'FAIL')
    if mode in ('old_release', 'same_date_different_inventory'):
        assert gate(report, '.manifest.integrity')['status'] == 'PASS'
        assert gate(report, '.release.consistency')['status'] == 'PASS'
    if mode == 'corrupt_data':
        assert gate(report, '.manifest.integrity')['status'] == 'FAIL'
    if mode != 'match':
        assert report.payload()['alert_required']


@pytest.mark.parametrize('content', [None, b'private malformed content', b'[]', b'{"files": {}}'])
def test_invalid_expected_manifest_is_structured_failure(tmp_path, monkeypatch, content):
    intended = tmp_path / 'private-path.json'
    if content is not None:
        intended.write_bytes(content)
    output = tmp_path / 'report.json'
    monkeypatch.setattr(health, 'check_remote', lambda *a, **k: None)
    assert health.main(['--remote-only', '--expected-manifest', str(intended), '--report', str(output)]) == 1
    report = json.loads(output.read_text())
    assert report['alert_required']
    assert report['gates'][0]['id'] == 'remote.release.expected_input'
    assert 'private' not in output.read_text()


def test_expected_manifest_cli_requires_remote_and_passes_digest(tmp_path, monkeypatch):
    raw = bundle()['manifest.json']
    intended = tmp_path / 'manifest.json'
    intended.write_bytes(raw)
    observed = {}
    def remote(report, site_url, **kwargs):
        observed.update(kwargs)
        health.check_snapshot(report, 'test', catalog())
    monkeypatch.setattr(health, 'check_remote', remote)
    health.main(['--remote-only', '--expected-manifest', str(intended), '--report', str(tmp_path / 'report.json')])
    assert observed == {'required': True, 'expected_manifest_sha256': hashlib.sha256(raw).hexdigest()}


def test_normal_bundle_check_does_not_require_expected_manifest():
    report = health.Report(NOW)
    health.inspect_bundle(report, 'remote', bundle().__getitem__)
    assert not any(g['id'] == 'remote.release.expected' for g in report.gates)


@pytest.mark.parametrize('parallel', [False, True])
def test_response_metadata_is_bound_to_first_mismatch_and_manifest(parallel):
    files = bundle()
    files['manifest.json'] = health.ResponseBytes(files['manifest.json'], {
        'Date': 'Sun, 13 Dec 2026 07:04:47 GMT', 'Age': '0', 'CF-Cache-Status': 'DYNAMIC'})
    calls = []
    def read(path):
        calls.append(path)
        if path == 'history.json' and calls.count(path) == 1:
            return health.ResponseBytes(b'changed', {
                'Date': 'Sun, 13 Dec 2026 07:04:46 GMT', 'Age': '120',
                'CF-Cache-Status': 'HIT', 'Set-Cookie': 'secret', 'Server': 'secret'})
        return files[path]
    report = health.Report(NOW)
    health.inspect_bundle(report, 'remote', read, parallel=parallel)
    result = gate(report, '.manifest.integrity')
    assert result['status'] == 'FAIL' and result['alert'] is True
    assert calls.count('history.json') == 1 and calls.count('manifest.json') == 1
    assert result['details']['manifest_response'] == {
        'date': 'Sun, 13 Dec 2026 07:04:47 GMT', 'age_seconds': 0, 'cf_cache_status': 'DYNAMIC'}
    assert result['details']['failure_details'][0]['response'] == {
        'date': 'Sun, 13 Dec 2026 07:04:46 GMT', 'age_seconds': 120, 'cf_cache_status': 'HIT'}
    assert result['details']['failure_details'][0]['actual_sha256'] == hashlib.sha256(b'changed').hexdigest()
    assert 'secret' not in json.dumps(report.payload())


@pytest.mark.parametrize('headers', [
    {}, {'Date': 'secret', 'Age': '-1', 'CF-Cache-Status': 'secret'},
    {'Date': 'Sun, 13 Dec 2026 07:04:47 GMT\r\nsecret', 'Age': '9' * 1000, 'CF-Cache-Status': 'HIT\nsecret'},
    {'Date': 'Sun, 99 Dec 2026 07:04:47 GMT', 'Age': '1.5', 'CF-Cache-Status': ['HIT']},
    {'Date': None, 'Age': 123, 'CF-Cache-Status': None},
])
def test_invalid_response_metadata_is_omitted_without_affecting_bytes(headers):
    raw = health.ResponseBytes(b'unchanged', headers)
    assert raw == b'unchanged' and raw.response_metadata == {}


def test_fetch_keeps_allowlisted_metadata_with_exact_body(monkeypatch):
    class Response:
        status = 200
        url = 'https://example.test/data/history.json'
        headers = {'Date': 'Sun, 13 Dec 2026 07:04:47 GMT', 'Age': '0012',
                   'CF-Cache-Status': 'MISS', 'Authorization': 'secret'}
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self, limit):
            assert limit == health.MAX_FETCH_BYTES + 1
            return b'payload'
    monkeypatch.setattr(health, 'urlopen', lambda *args, **kwargs: Response())
    raw = health.fetch('https://example.test/data/history.json')
    assert isinstance(raw, bytes) and raw == b'payload'
    assert raw.response_metadata == {'date': 'Sun, 13 Dec 2026 07:04:47 GMT',
                                     'age_seconds': 12, 'cf_cache_status': 'MISS'}


def test_intended_manifest_mismatch_retains_safe_response_metadata_without_file_errors():
    files = bundle()
    files['manifest.json'] = health.ResponseBytes(files['manifest.json'], {
        'Date': 'Sun, 13 Dec 2026 07:04:47 GMT', 'Age': '61', 'CF-Cache-Status': 'HIT',
        'Set-Cookie': 'private-cookie', 'Authorization': 'private-token'})
    report = health.Report(NOW)
    health.inspect_bundle(report, 'remote', files.__getitem__, expected_manifest_sha256='a'*64)
    expected = gate(report, '.release.expected')
    assert expected['status'] == 'FAIL'
    assert expected['details']['manifest_response'] == {
        'date': 'Sun, 13 Dec 2026 07:04:47 GMT', 'age_seconds': 61, 'cf_cache_status': 'HIT'}
    assert gate(report, '.manifest.integrity')['status'] == 'PASS'
    assert 'private-cookie' not in json.dumps(expected) and 'private-token' not in json.dumps(expected)

def test_new_context_manifest_is_required_and_validated():
    from research_context import household_context, sovereign_context
    files=bundle()
    m=json.loads(files['manifest.json'])
    m['research_context_schema']=2
    catalog=json.loads(files['catalog.json'])
    catalog['research_context_schema']=2
    files['catalog.json']=json.dumps(catalog).encode()
    m['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    files['manifest.json']=json.dumps(m).encode()
    r=health.Report(NOW)
    health.inspect_bundle(r,'test',files.__getitem__)
    assert gate(r,'.manifest.coverage')['status']=='FAIL'
    for name,context in [('household-stress.json',household_context(NOW,offline=True)),
                         ('global-sovereign.json',sovereign_context(NOW,offline=True))]:
        files[name]=json.dumps(context).encode()
        m['files'][name]=hashlib.sha256(files[name]).hexdigest()
    files['manifest.json']=json.dumps(m).encode()
    r=health.Report(NOW)
    health.inspect_bundle(r,'test',files.__getitem__)
    assert gate(r,'.manifest.integrity')['status']=='PASS'
    assert gate(r,'.context.household-stress')['status']=='PASS'
    assert gate(r,'.context_freshness.household-stress')['status']=='WARN'
    invalid=json.loads(files['global-sovereign.json'])
    invalid['metrics'][0]['status']='current'
    files['global-sovereign.json']=json.dumps(invalid).encode()
    m['files']['global-sovereign.json']=hashlib.sha256(files['global-sovereign.json']).hexdigest()
    files['manifest.json']=json.dumps(m).encode()
    r=health.Report(NOW)
    health.inspect_bundle(r,'test',files.__getitem__)
    assert gate(r,'.manifest.integrity')['status']=='PASS'
    assert gate(r,'.context.global-sovereign')['status']=='FAIL'


def test_household_inventory_versions_preserve_old_releases_and_require_new_metrics():
    from research_context import household_context, sovereign_context, HOUSEHOLD_V1_METRICS
    files=bundle()
    m=json.loads(files['manifest.json'])
    for version in (1,2):
        m['research_context_schema']=version
        catalog=json.loads(files['catalog.json'])
        catalog['research_context_schema']=version
        files['catalog.json']=json.dumps(catalog).encode()
        m['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
        household=household_context(NOW,offline=True)
        household['metrics']=[x for x in household['metrics'] if x['id'] in HOUSEHOLD_V1_METRICS]
        for name,context in [('household-stress.json',household),('global-sovereign.json',sovereign_context(NOW,offline=True))]:
            files[name]=json.dumps(context).encode()
            m['files'][name]=hashlib.sha256(files[name]).hexdigest()
        files['manifest.json']=json.dumps(m).encode()
        r=health.Report(NOW)
        health.inspect_bundle(r,'test',files.__getitem__)
        assert gate(r,'.context.household-stress')['status']==('PASS' if version==1 else 'FAIL')


@pytest.mark.parametrize('catalog_version,manifest_version', [(None,2),(2,None),(1,2),(True,1),(3,3)])
def test_research_context_schema_requires_same_known_marker_on_catalog_and_manifest(catalog_version,manifest_version):
    from research_context import household_context, sovereign_context
    files=bundle()
    catalog=json.loads(files['catalog.json'])
    m=json.loads(files['manifest.json'])
    for payload,version in [(catalog,catalog_version),(m,manifest_version)]:
        if version is not None:
            payload['research_context_schema']=version
    files['catalog.json']=json.dumps(catalog).encode()
    m['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    for name,context in [('household-stress.json',household_context(NOW,offline=True)),
                         ('global-sovereign.json',sovereign_context(NOW,offline=True))]:
        files[name]=json.dumps(context).encode()
        m['files'][name]=hashlib.sha256(files[name]).hexdigest()
    files['manifest.json']=json.dumps(m).encode()
    r=health.Report(NOW)
    health.inspect_bundle(r,'test',files.__getitem__)
    assert gate(r,'.manifest.coverage')['status']=='FAIL'
from corporate_valuation import validate_valuation


@pytest.mark.parametrize('filename,marker', [
    ('treasury-curve.json', 'treasury_curve_schema'),
    ('corporate-valuation.json', 'corporate_valuation_schema'),
    ('twse-valuation.json', 'twse_valuation_schema'),
    ('implied-erp.json', 'implied_erp_schema'),
    ('wdi-equity-size.json', 'wdi_equity_size_schema'),
    ('commodity-inventory.json', 'commodity_inventory_schema'),
    ('real-dollar-index.json', 'real_dollar_schema'),
    ('company-research.json', 'company_research_schema'),
    ('global-company-research.json', 'global_company_research_schema'),
])
@pytest.mark.parametrize('catalog_marker,manifest_marker,listed,expected', [
    (None,None,False,'PASS'), # genuinely legacy bundle
    (None,None,True,'FAIL'), # silently hiding published context
    (1,None,True,'FAIL'),
    (None,1,True,'FAIL'),
    (1,1,False,'FAIL'),
    (True,1,True,'FAIL'),
    (1,1,True,'PASS'), # coverage only; separate gate validates contents
])
def test_new_context_manifest_marker_consistency(filename,marker,catalog_marker,manifest_marker,listed,expected):
    files=bundle()
    cat=json.loads(files['catalog.json'])
    manifest=json.loads(files['manifest.json'])
    if catalog_marker is not None:
        cat[marker]=catalog_marker
    if manifest_marker is not None:
        manifest[marker]=manifest_marker
    files['catalog.json']=json.dumps(cat).encode()
    manifest['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    if listed:
        files[filename]=b'{}'
        manifest['files'][filename]=hashlib.sha256(files[filename]).hexdigest()
    files['manifest.json']=json.dumps(manifest).encode()
    report=health.Report(NOW)
    health.inspect_bundle(report,'test',files.__getitem__)
    assert gate(report,'.manifest.coverage')['status']==expected


@pytest.mark.parametrize('scenario', ['match', 'different_generation', 'missing_generation', 'invalid_json', 'omitted'])
def test_release_gate_requires_consistent_macro_watch_even_with_valid_manifest_digests(scenario):
    files = bundle()
    manifest = json.loads(files['manifest.json'])
    manifest['macro_watch_sources_total'] = 0
    if scenario != 'omitted':
        payload = {'generated': manifest['generated']}
        if scenario == 'different_generation':
            payload['generated'] = (NOW + timedelta(seconds=1)).isoformat()
        elif scenario == 'missing_generation':
            del payload['generated']
        raw = b'invalid json' if scenario == 'invalid_json' else json.dumps(payload).encode()
        files['macro-watch.json'] = raw
        manifest['files']['macro-watch.json'] = hashlib.sha256(raw).hexdigest()
    files['manifest.json'] = json.dumps(manifest).encode()
    report = health.Report(NOW)
    health.inspect_bundle(report, 'test', files.__getitem__)
    assert gate(report, '.manifest.coverage')['status'] == ('FAIL' if scenario == 'omitted' else 'PASS')
    if scenario != 'omitted':
        assert gate(report, '.manifest.integrity')['status'] == 'PASS'
        assert gate(report, '.release.consistency')['status'] == ('PASS' if scenario == 'match' else 'FAIL')
@pytest.mark.parametrize('addressed', [False, True])
@pytest.mark.parametrize('corrupt', [False, True])
def test_twse_independent_context_health_offline_or_invalid(corrupt, addressed):
    from twse_valuation import build_twse
    files=addressed_bundle()[0] if addressed else bundle()
    c=json.loads(files['catalog.json'])
    m=json.loads(files['manifest.json'])
    c['twse_valuation_schema']=m['twse_valuation_schema']=1
    payload=build_twse(NOW,offline=True)
    if corrupt:
        payload['listings'][0]['pe']=42
    files['catalog.json']=json.dumps(c).encode()
    files['twse-valuation.json']=json.dumps(payload).encode()
    for name in ['catalog.json','twse-valuation.json']:
        m['files'][name]=hashlib.sha256(files[name]).hexdigest()
    if addressed:
        alias='releases/'+m['release_id']+'/twse-valuation.json'
        files[alias]=files['twse-valuation.json']
        m['files'][alias]=m['files']['twse-valuation.json']
    files['manifest.json']=json.dumps(m).encode()
    r=health.Report(NOW)
    health.inspect_bundle(r,'test',files.__getitem__)
    assert gate(r,'.manifest.coverage')['status']=='PASS'
    if addressed:
        assert gate(r,'.release.companions')['status']=='PASS'
    assert gate(r,'.context.twse-valuation')['status']==('FAIL' if corrupt else 'PASS')
    if not corrupt:
        warning=gate(r,'.context_freshness.twse-valuation')
        assert warning['status']=='WARN' and warning['alert'] is True
        assert warning['details']['source_error']=='Offline preview; source not requested.'
        assert warning['details']['missing_listings']==['2330','2317','2454']
    assert gate(r,'.availability')['status']=='WARN'
    assert set(gate(r,'.availability')['details']['series'])==WITHHELD_IDS


@pytest.mark.parametrize('addressed', [False,True])
@pytest.mark.parametrize('corrupt', [False,True])
def test_erp_independent_context_health_offline_or_invalid(corrupt,addressed):
    from implied_erp import build_erp
    files=addressed_bundle()[0] if addressed else bundle()
    c=json.loads(files['catalog.json']); m=json.loads(files['manifest.json'])
    c['implied_erp_schema']=m['implied_erp_schema']=1
    payload=build_erp(NOW,offline=True)
    if corrupt:payload['points']=[{'date':'2026-01-01','value':3}]
    files['catalog.json']=json.dumps(c).encode()
    files['implied-erp.json']=json.dumps(payload).encode()
    for name in ['catalog.json','implied-erp.json']:
        m['files'][name]=hashlib.sha256(files[name]).hexdigest()
    if addressed:
        alias='releases/'+m['release_id']+'/implied-erp.json'
        files[alias]=files['implied-erp.json']
        m['files'][alias]=m['files']['implied-erp.json']
    files['manifest.json']=json.dumps(m).encode()
    r=health.Report(NOW);health.inspect_bundle(r,'test',files.__getitem__)
    assert gate(r,'.manifest.coverage')['status']=='PASS'
    if addressed:assert gate(r,'.release.companions')['status']=='PASS'
    assert gate(r,'.context.implied-erp')['status']==('FAIL' if corrupt else 'PASS')
    if not corrupt:assert gate(r,'.context_freshness.implied-erp')['status']=='WARN'


def test_health_entrypoint_works_with_standard_library_only():
    """Scheduled health runs without pip dependencies; exercise its real CLI."""
    import subprocess
    import sys
    script = Path(__file__).resolve().parents[1] / 'scripts/check_health.py'
    result = subprocess.run([sys.executable, '-I', '-S', str(script), '--help'],
                            capture_output=True, text=True, timeout=15)
    assert result.returncode == 0, result.stderr
    assert '--require-site' in result.stdout and '--remote-only' in result.stdout


def test_only_exact_publication_holds_are_exempt_from_retrieval_gap_counts():
    data = catalog()
    first, held = data['indicators'][0], data['indicators'][-1]
    first['live_ok'] = False
    held['retrieved'] = NOW.isoformat()
    report = health.Report(NOW)
    health.check_catalog(report, 'test', data)
    assert gate(report, '.publication_rights.catalog')['status'] == 'FAIL'
    feeds = gate(report, '.feeds')
    assert feeds['status'] == 'FAIL'
    assert set(feeds['details']['retrieval_gaps']) == {first['series_id'], held['series_id']}
    assert held['series_id'] in gate(report, '.availability')['details']['observation_gaps']


def test_generation_availability_alerts_even_with_intact_json():
    from boomer_cycle import build_boomer_context
    header = 'Date,Category,Net worth,Corporate equities and mutual fund shares,Real estate'
    rows = [f'{i//4}:Q{i%4+1},{label},25,25,25' for i in range(1989*4+2, 2026*4+3)
            for label in ('Silent', 'BabyBoom', 'GenX', 'Millennial')]
    data = build_boomer_context(NOW, fetch=lambda: '\n'.join([header, *rows]).encode())

    def gate(payload, now=NOW):
        report = health.Report(now)
        health.check_generations(report, 'remote', json.dumps(payload).encode())
        return report.gates[-1]

    assert gate(data)['status'] == 'PASS'
    assert gate(data)['details']['latest_observation'] == '2026 Q3'
    assert gate(data, NOW + timedelta(days=275))['alert']
    assert gate(build_boomer_context(NOW, offline=True))['alert']
    data['generations'][0]['genx']['netWorth'] = 23
    assert gate(data)['alert']


@pytest.mark.parametrize('scenario',[
    'verified_offline', 'wrong_generation', 'wrong_currency', 'mode_mismatch',
    'canonical_digest_failure', 'companion_digest_failure', 'companion_missing',
])
def test_global_company_context_health_is_release_bound_and_independent(scenario):
    from global_company import build_global_company
    files, _ = addressed_bundle()
    c=json.loads(files['catalog.json'])
    m=json.loads(files['manifest.json'])
    c['global_company_research_schema']=m['global_company_research_schema']=1
    c['mode']='scheduled' if scenario=='mode_mismatch' else 'offline'
    payload=build_global_company(NOW,offline=True)
    if scenario=='wrong_generation':
        payload['generated']=(NOW-timedelta(seconds=1)).isoformat()
    if scenario=='wrong_currency':
        payload['companies'][0]['currency']='USD'
    name='global-company-research.json'
    alias='releases/'+m['release_id']+'/'+name
    files['catalog.json']=json.dumps(c).encode()
    files[name]=json.dumps(payload).encode()
    files[alias]=files[name]
    for path in ('catalog.json',name,alias):
        m['files'][path]=hashlib.sha256(files[path]).hexdigest()
    if scenario=='canonical_digest_failure':
        files[name]+=b' '
    if scenario=='companion_digest_failure':
        files[alias]+=b' '
        m['files'][alias]=hashlib.sha256(files[alias]).hexdigest()
    if scenario=='companion_missing':
        files.pop(alias)
        m['files'].pop(alias)
    files['manifest.json']=json.dumps(m).encode()
    report=health.Report(NOW)
    health.inspect_bundle(report,'test',files.__getitem__)
    assert gate(report,'.manifest.coverage')['status']=='PASS'
    assert gate(report,'.release.companions')['status']==(
        'FAIL' if scenario in ('companion_digest_failure','companion_missing') else 'PASS')
    assert gate(report,'.manifest.integrity')['status']==(
        'FAIL' if scenario=='canonical_digest_failure' else 'PASS')
    assert gate(report,'.context.global-company-research')['status']==(
        'FAIL' if scenario in ('wrong_generation','wrong_currency','mode_mismatch','canonical_digest_failure') else 'PASS')
    if scenario=='verified_offline':
        warning=gate(report,'.context_freshness.global-company-research')
        assert warning['status']=='WARN' and warning['alert'] is True
        assert warning['details']=={'requested_issuers':5,'usable_latest_fcf':0,
                                   'unavailable':['ASML','NVO','SAP','TM','TSM'],
                                   'incomplete':[],'late':[],
                                   'partial_history':['ASML','NVO','SAP','TM','TSM']}
