"""Read-only daily audit of the live site's maintenance workflows and heartbeat."""
from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import json
import math
import os
from pathlib import Path
import re
import sys
from urllib.parse import urlencode, urlparse
from urllib.request import Request, build_opener, HTTPRedirectHandler

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = {'deploy.yml': (26, 36), 'security.yml': (30, 48), 'health.yml': (8, 14),
             'browser.yml': (30, 48)}
REQUIRED_JOBS = {'deploy.yml': 'deploy', 'security.yml': 'scan',
                 'health.yml': 'health', 'browser.yml': 'smoke'}
MAX_BYTES = 2_000_000


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def timestamp(value):
    if not isinstance(value, str):
        raise ValueError('Missing timestamp')
    parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if parsed.tzinfo is None:
        raise ValueError('Timestamp has no timezone')
    return parsed.astimezone(timezone.utc)


def https_origin(value):
    parsed = urlparse(value)
    if (parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password
            or parsed.query or parsed.fragment or parsed.path not in {'', '/'}):
        raise ValueError('Expected a credential-free HTTPS origin')
    return value.rstrip('/')


def read_http(url, headers=None):
    request = Request(url, headers={'User-Agent': 'MosaicIncome-AutomationAudit/1.0',
                                   'Cache-Control': 'no-cache', **(headers or {})})
    with build_opener(NoRedirect).open(request, timeout=20) as response:
        if response.status != 200:
            raise ValueError('Unexpected response status')
        content = response.read(MAX_BYTES + 1)
        if len(content) > MAX_BYTES:
            raise ValueError('Oversized response')
        return content


class GitHub:
    """Credentials are sent only to the fixed GitHub API host; redirects are refused."""
    def __init__(self, token, transport=read_http):
        if not token:
            raise ValueError('GH_TOKEN is not configured')
        self.token = token
        self.transport = transport

    def __call__(self, path, params=None):
        if not path.startswith('/repos/') or '..' in path or '?' in path or '#' in path:
            raise ValueError('Invalid API path')
        url = 'https://api.github.com' + path
        if params:
            url += '?' + urlencode(params)
        raw = self.transport(url, {'Authorization': 'Bearer ' + self.token,
                                  'Accept': 'application/vnd.github+json',
                                  'X-GitHub-Api-Version': '2022-11-28'})
        value = json.loads(raw)
        if not isinstance(value, dict):
            raise ValueError('Invalid API payload')
        return value


def audit(repository, site_url, monitor_url='', *, api=None, get=read_http, now=None):
    now = now or datetime.now(timezone.utc)
    gates = []

    def add(gate_id, status, claim, details=None, alert=None):
        gates.append({'id': gate_id, 'status': status, 'claim': claim, 'details': details or {},
                      'alert': status != 'PASS' if alert is None else alert})

    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repository or ''):
        add('automation.repository', 'FAIL', 'Repository is configured as owner/name', {'state': 'BOOTSTRAP_PENDING'})
    elif api is None:
        add('automation.authentication', 'FAIL', 'Read-only GitHub Actions access is configured', {'state': 'BOOTSTRAP_PENDING'})
    else:
        base = f'/repos/{repository}'
        jobs_by_run = {}

        def job_succeeded(run, filename):
            # A skipped maintenance job can leave a green workflow.
            run_id = run.get('id')
            if type(run_id) is not int or run_id <= 0:
                raise ValueError('Invalid run identifier')
            if run_id not in jobs_by_run:
                jobs = api(base + f'/actions/runs/{run_id}/jobs',
                           {'filter': 'latest', 'per_page': 100}).get('jobs')
                if not isinstance(jobs, list):
                    raise ValueError('Invalid job evidence')
                jobs_by_run[run_id] = jobs
            return any(job.get('name') == REQUIRED_JOBS[filename]
                       and job.get('status') == 'completed'
                       and job.get('conclusion') == 'success' for job in jobs_by_run[run_id])

        try:
            branch = api(base).get('default_branch')
            if not isinstance(branch, str) or not branch:
                raise ValueError('Missing default branch')
            add('automation.default_branch', 'PASS', 'Audit scopes workflow evidence to the repository default branch', {'branch': branch})
        except Exception:
            branch = None
            add('automation.default_branch', 'FAIL', 'Repository default branch can be verified through GitHub')
        if branch:
            for filename, (target, fail) in WORKFLOWS.items():
                gate_id = 'automation.' + filename.removesuffix('.yml')
                endpoint = base + '/actions/workflows/' + filename
                try:
                    workflow = api(endpoint)
                    active = workflow.get('state') == 'active'
                    correct = workflow.get('path') == '.github/workflows/' + filename
                    add(gate_id + '.enabled', 'PASS' if active and correct else 'FAIL',
                        f'{filename} exists at its expected path and is active',
                        {'state': workflow.get('state', 'unknown'), 'path': workflow.get('path')})
                    if not active or not correct:
                        continue
                except Exception:
                    add(gate_id + '.enabled', 'FAIL', f'{filename} exists and is readable',
                        {'state': 'MISSING_OR_UNREADABLE'})
                    continue
                try:
                    # A rerun keeps its original creation time. Push, dispatch and
                    # deployment follow-ups cannot establish scheduler coverage.
                    history = api(endpoint + '/runs', {'branch': branch, 'event': 'schedule',
                                                       'per_page': 30})['workflow_runs']
                    if not isinstance(history, list):
                        raise ValueError('Invalid schedule history')
                    scheduled = [(timestamp(r['created_at']), r) for r in history
                                 if r.get('event') == 'schedule' and r.get('head_branch') == branch]
                    scheduled.sort(key=lambda pair: pair[0], reverse=True)
                    if scheduled and scheduled[0][0] > now + timedelta(minutes=5):
                        raise ValueError('Future scheduled run')
                    verified = next(((t, r) for t, r in scheduled if r.get('status') == 'completed'
                                     and r.get('conclusion') == 'success'
                                     and t <= timestamp(r['updated_at']) <= now + timedelta(minutes=5)
                                     and job_succeeded(r, filename)), None)
                    details = {'target_hours': target, 'fail_hours': fail, 'branch': branch,
                               'required_job': REQUIRED_JOBS[filename]}
                    status = 'FAIL'
                    if verified:
                        created, success = verified
                        age = (now - created).total_seconds() / 3600
                        details.update(run_id=success['id'], created_at=created.isoformat(),
                                       age_hours=round(age, 2))
                        status = 'FAIL' if age > fail else 'WARN' if age > target else 'PASS'
                    else:
                        details['reason'] = 'No verified scheduled success in the last 30 scheduled runs'
                    if filename == 'health.yml':
                        # Arrival gaps measure schedule delivery, independently of job outcomes.
                        start = now - timedelta(hours=24)
                        arrivals = [t for t, _ in scheduled if start <= t <= now]
                        bounds = [now, *arrivals, start]
                        gap = max(a-b for a, b in zip(bounds, bounds[1:]))
                        details.update(arrivals_24h=len(arrivals), max_gap_hours=round(gap.total_seconds()/3600, 2),
                                       gap_target_hours=3)
                        if gap > timedelta(hours=3) and status == 'PASS':
                            status = 'WARN'
                    add(gate_id + '.schedule', status, f'{filename} scheduled runs meet coverage targets', details)
                except Exception:
                    add(gate_id + '.schedule', 'FAIL', f'{filename} schedule evidence is accessible and valid')
                try:
                    payload = api(endpoint + '/runs', {'branch': branch, 'status': 'success', 'per_page': 30})
                    candidates = payload.get('workflow_runs')
                    if not isinstance(candidates, list):
                        raise ValueError('Invalid workflow run response')
                    successes = [(timestamp(r['updated_at']), r) for r in candidates
                                 if r.get('head_branch') == branch and r.get('conclusion') == 'success'
                                 and r.get('status') == 'completed' and r.get('event') != 'pull_request']
                    for completed, run in sorted(successes, key=lambda pair: pair[0], reverse=True):
                        if completed > now + timedelta(minutes=5):
                            raise ValueError('Future successful run')
                        if job_succeeded(run, filename):
                            break
                    else:
                        add(gate_id + '.recency', 'FAIL', f'{filename} has a completed successful default-branch run',
                            {'state': 'BOOTSTRAP_PENDING', 'reason': 'No verified successful run',
                             'target_hours': target, 'fail_hours': fail,
                             'required_job': REQUIRED_JOBS[filename]})
                        continue
                    age = (now - completed).total_seconds() / 3600
                    status = 'FAIL' if age > fail else 'WARN' if age > target else 'PASS'
                    add(gate_id + '.recency', status, f'{filename} last succeeded within its operating window',
                        {'run_id': run.get('id'), 'completed_at': completed.isoformat(),
                         'age_hours': round(age, 2), 'target_hours': target, 'fail_hours': fail,
                         'event': run.get('event'), 'branch': branch,
                         'required_job': REQUIRED_JOBS[filename]})
                    latest_payload = api(endpoint + '/runs', {'branch': branch, 'per_page': 1})
                    attempts = latest_payload.get('workflow_runs')
                    if not isinstance(attempts, list):
                        raise ValueError('Invalid latest-run response')
                    latest = next((r for r in attempts if r.get('head_branch') == branch and r.get('event') != 'pull_request'), None)
                    if not latest:
                        add(gate_id + '.latest', 'FAIL', f'{filename} latest default-branch attempt is observable')
                    else:
                        newer_failure = (latest.get('status') == 'completed' and latest.get('conclusion') != 'success'
                                         and timestamp(latest['updated_at']) >= completed)
                        add(gate_id + '.latest', 'FAIL' if newer_failure else 'PASS',
                            f'{filename} has no completed failed attempt after its last success',
                            {'run_id': latest.get('id'), 'status': latest.get('status'),
                             'conclusion': latest.get('conclusion')})
                except Exception:
                    add(gate_id + '.evidence', 'FAIL', f'{filename} run history is accessible and valid')

    if not site_url:
        add('site.live', 'FAIL', 'The production site has been configured and is live', {'state': 'BOOTSTRAP_PENDING'})
    else:
        try:
            origin = https_origin(site_url)
            page = get(origin + '/').decode('utf-8')
            live = 'Mosaic Income' in page and '/js/app.js' in page and 'id="content"' in page
            add('site.live', 'PASS' if live else 'FAIL', 'The live HTTPS origin serves the Mosaic Income application', {'site_url': origin})
        except Exception:
            add('site.live', 'FAIL', 'The production site is reachable over verified HTTPS')
    if not monitor_url:
        add('monitor.config', 'WARN', 'The independent hourly monitor is configured',
            {'state': 'NOT_CONFIGURED', 'heartbeat_verified': False}, alert=False)
    else:
        try:
            origin = https_origin(monitor_url)
            payload = json.loads(get(origin + '/status'))
            checked = payload.get('checked')
            if isinstance(checked, (int, float)) and not isinstance(checked, bool) and math.isfinite(checked):
                checked_at = datetime.fromtimestamp(checked / 1000, tz=timezone.utc)
            else:
                checked_at = timestamp(checked)
            age = (now - checked_at).total_seconds() / 3600
            timely = -5 / 60 <= age <= 2
            add('monitor.heartbeat', 'PASS' if timely else 'FAIL',
                'The independent monitor completed a check within the last two hours',
                {'checked_at': checked_at.isoformat(), 'age_hours': round(age, 3)})
            monitor_status = payload.get('status')
            add('monitor.health', 'PASS' if monitor_status == 'PASS' else 'FAIL',
                'The independent monitor reports passing site and data health', {'status': monitor_status})
        except Exception:
            add('monitor.heartbeat', 'FAIL', 'The independent monitor exposes a valid completed-check timestamp',
                {'state': 'UNREACHABLE_OR_BOOTSTRAP_PENDING'})
    statuses = [g['status'] for g in gates]
    overall = 'FAIL' if 'FAIL' in statuses else 'WARN' if 'WARN' in statuses else 'PASS'
    return {'schema': 1, 'checked_at': now.isoformat(), 'repository': repository, 'status': overall,
            'alert_required': any(g['alert'] and g['status'] != 'PASS' for g in gates),
            'counts': {s: statuses.count(s) for s in ['PASS', 'WARN', 'FAIL']}, 'gates': gates}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repository', default=os.environ.get('GITHUB_REPOSITORY', ''))
    parser.add_argument('--site-url', default=os.environ.get('SITE_URL', ''))
    parser.add_argument('--monitor-url', default=os.environ.get('MONITOR_URL', ''))
    parser.add_argument('--report', type=Path, default=ROOT / 'test-results/automations.json')
    args = parser.parse_args(argv)
    token = os.environ.get('GH_TOKEN', '')
    report = audit(args.repository, args.site_url, args.monitor_url, api=GitHub(token) if token else None)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'status': report['status'], 'counts': report['counts'],
                      'alert_required': report['alert_required'], 'report': str(args.report)}))
    return 1 if report['status'] == 'FAIL' else 0


if __name__ == '__main__':
    sys.exit(main())
