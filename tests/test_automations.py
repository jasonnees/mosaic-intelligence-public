from datetime import datetime, timedelta, timezone
import importlib.util
import json
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location('check_automations', Path(__file__).resolve().parents[1] / 'scripts/check_automations.py')
audit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(audit)
NOW = datetime(2026, 11, 29, 12, tzinfo=timezone.utc)


class FakeAPI:
    def __init__(self):
        self.states = {}
        self.ages = {'deploy.yml': 2, 'security.yml': 3, 'health.yml': 1, 'browser.yml': 24}
        self.job_conclusions = {}
        self.job_statuses = {}
        self.missing_jobs = set()
        self.run_ids = {name: index + 10 for index, name in enumerate(audit.WORKFLOWS)}
        self.empty = set()
        self.failures = set()
        self.run_branch = 'main'
        self.event = 'schedule'
        self.calls = []
        self.schedule_hours = list(range(1, 25))

    def __call__(self, path, params=None):
        self.calls.append((path, params))
        if path == '/repos/jasonnees/mosaic-income':
            return {'default_branch': 'main'}
        if path.endswith('/jobs'):
            run_id = int(path.split('/runs/')[1].split('/')[0])
            name = 'health.yml' if run_id >= 100 else next(
                name for name, value in self.run_ids.items() if value == run_id)
            if name in self.missing_jobs:
                return {'jobs': []}
            return {'jobs': [{'name': audit.REQUIRED_JOBS[name],
                              'status': self.job_statuses.get(name, 'completed'),
                              'conclusion': self.job_conclusions.get(name, 'success')}]}
        name = path.split('/workflows/')[1].split('/')[0]
        if self.states.get(name) == 'missing':
            raise ValueError('Unavailable')
        if not path.endswith('/runs'):
            return {'state': self.states.get(name, 'active'), 'path': '.github/workflows/' + name}
        if name in self.empty:
            return {'workflow_runs': []}
        run = {'id': self.run_ids[name], 'head_branch': self.run_branch, 'event': self.event, 'status': 'completed',
               'conclusion': 'success', 'updated_at': (NOW-timedelta(hours=self.ages[name])).isoformat()}
        run['created_at'] = run['updated_at']
        if params.get('event') == 'schedule' and name == 'health.yml':
            return {'workflow_runs': [dict(run, id=run['id'] if n == 0 else 100+n,
                                           created_at=(NOW-timedelta(hours=h)).isoformat())
                                      for n, h in enumerate(self.schedule_hours)]}
        if name in self.failures and 'status' not in params:
            run.update(id=11, conclusion='failure', updated_at=NOW.isoformat())
        return {'workflow_runs': [run]}


def healthy_get(url):
    if url.endswith('/status'):
        return json.dumps({'checked': NOW.timestamp()*1000, 'status': 'PASS'}).encode()
    return b'Mosaic Income /js/app.js id="content"'


def run(api=None, get=healthy_get, **kwargs):
    return audit.audit('jasonnees/mosaic-income', 'https://mosaicincome.com',
                       'https://mosaic-monitor.workers.dev', api=api or FakeAPI(), get=get, now=NOW, **kwargs)


def gate(report, gate_id):
    return next(g for g in report['gates'] if g['id'] == gate_id)


def test_recent_successful_default_branch_runs_and_heartbeat_pass():
    api = FakeAPI()
    r = run(api)
    assert r['status'] == 'PASS'
    assert not r['alert_required']
    queries = [params for _, params in api.calls if params]
    assert all(p['branch'] == 'main' for p in queries if 'branch' in p)
    assert sum(p.get('status') == 'success' for p in queries) == 4


@pytest.mark.parametrize('workflow,age,status', [
    ('deploy.yml', 27, 'WARN'), ('deploy.yml', 37, 'FAIL'),
    ('security.yml', 31, 'WARN'), ('security.yml', 49, 'FAIL'),
    ('health.yml', 9, 'WARN'), ('health.yml', 15, 'FAIL'),
    ('browser.yml', 31, 'WARN'), ('browser.yml', 49, 'FAIL')])
def test_success_recency_thresholds(workflow, age, status):
    api = FakeAPI()
    api.ages[workflow] = age
    r = run(api)
    assert gate(r, 'automation.' + workflow[:-4] + '.recency')['status'] == status


@pytest.mark.parametrize('state', ['disabled_manually', 'disabled_inactivity', 'deleted', 'missing'])
def test_inactive_or_missing_workflow_cannot_pass(state):
    api = FakeAPI()
    api.states['health.yml'] = state
    r = run(api)
    assert gate(r, 'automation.health.enabled')['status'] == 'FAIL'


def test_no_successful_run_is_explicit_bootstrap_pending():
    api = FakeAPI()
    api.empty.add('deploy.yml')
    r = run(api)
    g = gate(r, 'automation.deploy.recency')
    assert g['status'] == 'FAIL'
    assert g['details']['state'] == 'BOOTSTRAP_PENDING'


@pytest.mark.parametrize('workflow', audit.WORKFLOWS)
@pytest.mark.parametrize('conclusion', ['skipped', 'failure', None])
def test_workflow_success_without_completed_required_job_is_not_evidence(workflow, conclusion):
    api = FakeAPI()
    api.job_conclusions[workflow] = conclusion
    g = gate(run(api), 'automation.' + workflow[:-4] + '.recency')
    assert g['status'] == 'FAIL'
    assert g['details']['state'] == 'BOOTSTRAP_PENDING'
    assert g['details']['required_job'] == audit.REQUIRED_JOBS[workflow]


@pytest.mark.parametrize('workflow', audit.WORKFLOWS)
@pytest.mark.parametrize('condition', ['missing', 'in_progress'])
def test_required_job_must_exist_and_be_completed(workflow, condition):
    api = FakeAPI()
    if condition == 'missing':
        api.missing_jobs.add(workflow)
    else:
        api.job_statuses[workflow] = condition
    assert gate(run(api), 'automation.' + workflow[:-4] + '.recency')['status'] == 'FAIL'


def test_inactive_browser_workflow_fails():
    api = FakeAPI()
    api.states['browser.yml'] = 'disabled_manually'
    assert gate(run(api), 'automation.browser.enabled')['status'] == 'FAIL'


@pytest.mark.parametrize('change', ['branch', 'event'])
def test_other_branch_or_pull_request_success_does_not_count(change):
    api = FakeAPI()
    if change == 'branch':
        api.run_branch = 'feature'
    else:
        api.event = 'pull_request'
    r = run(api)
    assert gate(r, 'automation.deploy.recency')['status'] == 'FAIL'


def test_new_failure_after_recent_success_is_detected():
    api = FakeAPI()
    api.failures.add('security.yml')
    r = run(api)
    assert gate(r, 'automation.security.recency')['status'] == 'PASS'
    assert gate(r, 'automation.security.latest')['status'] == 'FAIL'


def test_future_success_timestamp_is_invalid():
    api = FakeAPI()
    api.ages['health.yml'] = -1
    r = run(api)
    assert gate(r, 'automation.health.evidence')['status'] == 'FAIL'


def test_missing_repo_token_and_site_are_not_green():
    r = audit.audit('', '', now=NOW)
    assert r['status'] == 'FAIL'
    assert gate(r, 'site.live')['details']['state'] == 'BOOTSTRAP_PENDING'
    r = audit.audit('jasonnees/mosaic-income', '', now=NOW)
    assert gate(r, 'automation.authentication')['status'] == 'FAIL'


@pytest.mark.parametrize('hours,status', [(1, 'PASS'), (2, 'PASS'), (2.01, 'FAIL'), (-1, 'FAIL')])
def test_monitor_heartbeat_age(hours, status):
    def get(url):
        if url.endswith('/status'):
            return json.dumps({'checked': (NOW-timedelta(hours=hours)).timestamp()*1000, 'status': 'PASS'}).encode()
        return healthy_get(url)
    assert gate(run(get=get), 'monitor.heartbeat')['status'] == status


def test_monitor_attention_is_not_healthy_even_with_fresh_heartbeat():
    def get(url):
        if url.endswith('/status'):
            return json.dumps({'checked': NOW.timestamp()*1000, 'status': 'ATTENTION'}).encode()
        return healthy_get(url)
    assert gate(run(get=get), 'monitor.health')['status'] == 'FAIL'


def test_unconfigured_or_unreachable_monitor_explicitly_reported():
    r = audit.audit('jasonnees/mosaic-income', 'https://mosaicincome.com', api=FakeAPI(), get=healthy_get, now=NOW)
    assert r['status'] == 'WARN'
    assert gate(r, 'monitor.config')['details']['heartbeat_verified'] is False
    def get(url):
        if url.endswith('/status'):
            return b'{"checked":null,"status":"NOT_CONFIGURED"}'
        return healthy_get(url)
    assert gate(run(get=get), 'monitor.heartbeat')['status'] == 'FAIL'


def test_wrong_homepage_content_fails():
    def get(url):
        return healthy_get(url) if url.endswith('/status') else b'Parked domain'
    assert gate(run(get=get), 'site.live')['status'] == 'FAIL'


def test_network_diagnostics_never_leak_credentials():
    def api(path, params=None):
        raise RuntimeError('secret-token-should-never-be-reported')
    r = run(api=api)
    assert r['status'] == 'FAIL'
    assert 'secret-token' not in json.dumps(r)


def test_token_only_attached_to_fixed_github_api_host():
    calls = []
    def transport(url, headers):
        calls.append((url, headers))
        return b'{"workflow_runs":[]}'
    api = audit.GitHub('test-token', transport=transport)
    api('/repos/test/repo/actions/workflows/health.yml/runs', {'branch': 'main', 'status': 'success'})
    url, headers = calls[0]
    assert url.startswith('https://api.github.com/repos/test/repo/')
    assert headers['Authorization'] == 'Bearer test-token'
    assert 'test-token' not in url
    with pytest.raises(ValueError):
        api('https://other.invalid/steal')


def test_report_written_without_live_calls_when_bootstrap_unconfigured(tmp_path, monkeypatch):
    monkeypatch.delenv('GH_TOKEN', raising=False)
    monkeypatch.delenv('GITHUB_REPOSITORY', raising=False)
    monkeypatch.delenv('SITE_URL', raising=False)
    monkeypatch.delenv('MONITOR_URL', raising=False)
    path = tmp_path/'audit.json'
    assert audit.main(['--report', str(path)]) == 1
    assert json.loads(path.read_text())['status'] == 'FAIL'


@pytest.mark.parametrize('event', ['workflow_run', 'workflow_dispatch', 'push', 'repository_dispatch'])
def test_followup_success_does_not_prove_schedule(event):
    api = FakeAPI()
    api.event = event
    result = run(api)
    assert gate(result, 'automation.health.recency')['status'] == 'PASS'
    assert gate(result, 'automation.health.schedule')['status'] == 'FAIL'


@pytest.mark.parametrize('hours,expected', [([1, 9, 18, 22], 'WARN'), ([16], 'FAIL'),
                                            ([], 'FAIL'), ([-1], 'FAIL'), ([1], 'WARN'),
                                            (list(range(1, 25)), 'PASS')])
def test_schedule_gaps_and_original_creation_time(hours, expected):
    api = FakeAPI()
    api.schedule_hours = hours
    result = run(api)
    assert gate(result, 'automation.health.recency')['status'] == 'PASS'
    assert gate(result, 'automation.health.schedule')['status'] == expected


def test_skipped_schedule_job_is_not_a_success():
    api = FakeAPI()
    api.schedule_hours = [1]
    api.job_conclusions['health.yml'] = 'skipped'
    assert gate(run(api), 'automation.health.schedule')['status'] == 'FAIL'


def test_schedule_uses_an_older_actual_success_after_a_skipped_run():
    class SkippedLatest(FakeAPI):
        def __call__(self, path, params=None):
            if path.endswith(f"/runs/{self.run_ids['health.yml']}/jobs"):
                return {'jobs': [{'name': 'health', 'status': 'completed', 'conclusion': 'skipped'}]}
            return super().__call__(path, params)
    report = run(SkippedLatest())
    assert gate(report, 'automation.health.schedule')['details']['age_hours'] == 2


def test_unreadable_schedule_does_not_erase_operational_check():
    class BadHistory(FakeAPI):
        def __call__(self, path, params=None):
            if params and params.get('event') == 'schedule':
                raise ValueError('Unreadable')
            return super().__call__(path, params)
    report = run(BadHistory())
    assert gate(report, 'automation.health.schedule')['status'] == 'FAIL'
    assert gate(report, 'automation.health.recency')['status'] == 'PASS'
