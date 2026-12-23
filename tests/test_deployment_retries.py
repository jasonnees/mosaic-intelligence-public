"""Production retry orchestration uses real health report schema and no network."""
import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('verify_deployment', ROOT / 'scripts/verify_deployment.py')
verify = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(verify)


def health_report(status, *, expected='a'*64, actual='b'*64):
    if status == 'FAIL':
        gates = [
            {'id': 'remote.release.expected', 'status': 'FAIL',
             'details': {'expected_sha256': expected, 'actual_sha256': actual,
                         'manifest_response': {'cf_cache_status': 'HIT', 'age_seconds': 70}}},
            {'id': 'remote.manifest.integrity', 'status': 'FAIL',
             'details': {'failed_files': ['macro-watch.json'],
                         'failure_details': [{'path': 'macro-watch.json', 'expected_sha256': expected,
                                              'actual_sha256': actual, 'reason': 'digest_mismatch'}],
                         'failure_details_omitted': 0}},
        ]
    else:
        gates = [{'id': name, 'status': 'PASS', 'details': {}}
                 for name in ('remote.release.expected', 'remote.manifest.integrity')]
        if status == 'WARN':
            gates.append({'id': 'remote.macro_watch.sources', 'status': 'WARN', 'details': {}})
    return {'schema': 1, 'status': status, 'gates': gates, 'counts': {
        s: sum(g['status'] == s for g in gates) for s in ('PASS', 'WARN', 'FAIL')}}


def execute(tmp_path, outcomes):
    calls, sleeps = [], []
    def runner(command, *, check):
        assert check is False
        assert command[2:8] == ['--remote-only', '--require-site', '--site-url',
                                'https://mosaicincome.com', '--expected-manifest', 'manifest.json']
        path = Path(command[command.index('--report')+1])
        assert not path.exists()
        code, payload = outcomes[len(calls)]
        calls.append(path)
        if payload is not None:
            path.write_text(json.dumps(payload) if not isinstance(payload, str) else payload)
        return SimpleNamespace(returncode=code)

    code = verify.verify('https://mosaicincome.com', 'manifest.json', tmp_path, run=runner,
                         sleep=sleeps.append, summary_path=tmp_path / 'summary.md')
    summary = json.loads((tmp_path / 'post-deploy-retries.json').read_text())
    return code, summary, calls, sleeps


def test_recovered_release_retains_each_failed_attempt(tmp_path, capsys):
    first, second, third = health_report('FAIL'), health_report('FAIL', actual='c'*64), health_report('PASS')
    code, summary, calls, sleeps = execute(tmp_path, [(1, first), (1, second), (0, third)])
    assert code == 0
    assert [p.name for p in calls] == [f'post-deploy-health-attempt-{n:02}.json' for n in (1, 2, 3)]
    assert [json.loads(p.read_text()) for p in calls] == [first, second, third]
    assert json.loads((tmp_path / 'post-deploy-health.json').read_text()) == third
    assert summary['outcome'] == 'recovered' and summary['failed_attempts'] == 2 and summary['repeated_failures']
    assert sleeps == [15, 30]
    assert summary['attempts'][1]['failed_gates'][0]['details']['actual_sha256'] == 'c'*64
    log = capsys.readouterr().out
    assert 'Repeated post-deployment failures recovered' in log
    assert 'remote.release.expected' in log and 'remote.manifest.integrity' in log and 'macro-watch.json' in log
    assert 'a'*64 in log and 'c'*64 in log
    assert 'Repeated unsuccessful checks' in (tmp_path / 'summary.md').read_text()


@pytest.mark.parametrize('status', ['PASS', 'WARN'])
def test_first_pass_or_nonblocking_warning_does_not_retry(tmp_path, capsys, status):
    code, summary, calls, sleeps = execute(tmp_path, [(0, health_report(status))])
    assert code == 0 and len(calls) == 1 and not sleeps
    assert summary['outcome'] == 'verified' and not summary['repeated_failures']
    assert '::warning' not in capsys.readouterr().out


def test_all_five_fail_exit_nonzero_and_preserve_final_report(tmp_path):
    failure = health_report('FAIL')
    code, summary, calls, sleeps = execute(tmp_path, [(7, failure)] * 5)
    assert code == 7 and summary['outcome'] == 'failed'
    assert summary['failed_attempts'] == 5 and len(calls) == 5 and sleeps == [15, 30, 45, 60]
    assert json.loads((tmp_path / 'post-deploy-health.json').read_text()) == failure


@pytest.mark.parametrize('invalid', [None, '{broken', {}, health_report('FAIL')])
def test_success_exit_with_missing_malformed_or_failed_report_cannot_pass(tmp_path, invalid):
    (tmp_path / 'post-deploy-health.json').write_text(json.dumps(health_report('PASS')))
    (tmp_path / 'post-deploy-health-attempt-01.json').write_text(json.dumps(health_report('PASS')))
    code, summary, calls, sleeps = execute(tmp_path, [(0, invalid)]*5)
    assert code == 1 and summary['outcome'] == 'failed' and len(calls) == 5
    if invalid is None or isinstance(invalid, str) or not invalid:
        assert not (tmp_path / 'post-deploy-health.json').exists()
        assert all(a['report_status'] == 'UNKNOWN' for a in summary['attempts'])


def test_zero_exit_without_exact_manifest_proof_is_rejected(tmp_path):
    report = health_report('PASS')
    report['gates'].pop(0)
    report['counts']['PASS'] = 1
    code, summary, _, _ = execute(tmp_path, [(0, report)] * 5)
    assert code == 1 and summary['failed_attempts'] == 5
    assert 'manifest integrity PASS evidence missing' in summary['attempts'][0]['diagnostic']
    assert not (tmp_path / 'post-deploy-health.json').exists()


def test_checker_crash_or_nonzero_exit_never_becomes_success(tmp_path):
    code, summary, calls, sleeps = execute(tmp_path, [(2, health_report('PASS')), (0, health_report('PASS'))])
    assert code == 0 and summary['outcome'] == 'recovered'
    assert summary['attempts'][0]['checker_exit_code'] == 2 and sleeps == [15]


def test_release_workflow_invokes_retry_driver_before_security_and_upload():
    content = (ROOT / '.github/workflows/deploy.yml').read_text()
    assert 'python scripts/verify_deployment.py --site-url "$SITE_URL" --expected-manifest web/data/manifest.json --report-dir test-results' in content
    assert content.index('python scripts/verify_deployment.py') < content.index('python scripts/security_check.py --url')
    assert 'name: deployment-evidence\n          path: test-results/' in content


def test_all_checker_crashes_with_pass_reports_do_not_publish_canonical_pass(tmp_path):
    code, summary, calls, sleeps = execute(tmp_path, [(2, health_report('PASS'))] * 5)
    assert code == 2 and summary['outcome'] == 'failed'
    assert all(p.exists() for p in calls)
    assert not (tmp_path / 'post-deploy-health.json').exists()


def test_process_launch_error_preserves_unknown_attempt_and_retries(tmp_path):
    calls = []
    def runner(command, *, check):
        calls.append(command)
        raise OSError('private diagnostic')
    sleeps = []
    assert verify.verify('https://mosaicincome.com', 'manifest.json', tmp_path, run=runner, sleep=sleeps.append) == 1
    summary = json.loads((tmp_path / 'post-deploy-retries.json').read_text())
    assert len(calls) == 5 and len(sleeps) == 4
    assert all(a['checker_exit_code'] is None and a['report_status'] == 'UNKNOWN' for a in summary['attempts'])
    assert 'private diagnostic' not in json.dumps(summary)
    assert not (tmp_path / 'post-deploy-health.json').exists()
