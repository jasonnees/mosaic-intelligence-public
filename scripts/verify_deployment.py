"""Run the existing production health gate, preserving evidence for every retry."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
# Published assets can temporarily reflect different releases. Preserve the
# first probe and all failures, then spread later checks across propagation.
RETRY_DELAYS = (15, 30, 45, 60)
MAX_ATTEMPTS = len(RETRY_DELAYS) + 1
STATUSES = ('PASS', 'WARN', 'FAIL')


def write_json(path, payload):
    path.write_text(json.dumps(payload, indent=2) + '\n', encoding='utf-8')


def read_report(path):
    """Do not treat a missing, malformed or internally inconsistent report as success."""
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        gates = data['gates']
        if data['schema'] != 1 or not isinstance(gates, list) or not gates:
            return None
        if any(not isinstance(g, dict) or g.get('status') not in STATUSES
               or not isinstance(g.get('id'), str) or not re.fullmatch(r'[a-zA-Z0-9_.:-]+', g['id'])
               or not isinstance(g.get('details'), dict) for g in gates):
            return None
        counts = {status: sum(g['status'] == status for g in gates) for status in STATUSES}
        overall = 'FAIL' if counts['FAIL'] else 'WARN' if counts['WARN'] else 'PASS'
        if data['counts'] != counts or data['status'] != overall:
            return None
        return data
    except (OSError, ValueError, KeyError, TypeError, UnicodeError, AttributeError):
        return None


def failed_gates(report):
    """Summarize failures; full original reports are retained in the artifact.

    Only the check_health manifest gates already expose bounded, sanitized hash
    diagnostics. Do not print arbitrary source payloads or HTTP headers.
    """
    result = []
    for gate in report['gates']:
        if gate['status'] != 'FAIL':
            continue
        item = {'id': gate['id']}
        details = gate['details']
        if gate['id'] == 'remote.release.expected':
            item['details'] = {key: details[key] for key in ('expected_sha256', 'actual_sha256', 'manifest_response') if key in details}
        elif gate['id'] == 'remote.manifest.integrity':
            item['details'] = {key: details[key] for key in ('failed_files', 'failure_details', 'failure_details_omitted', 'manifest_response') if key in details}
        result.append(item)
    return result


def verify(site_url, expected_manifest, report_dir, *, run=subprocess.run, sleep=time.sleep, summary_path=None):
    """Verify the complete release on each of up to five attempts."""
    report_dir = Path(report_dir)
    report_dir.mkdir(parents=True, exist_ok=True)
    final_report = report_dir / 'post-deploy-health.json'
    retry_summary = report_dir / 'post-deploy-retries.json'
    # Never accept an artifact from an earlier invocation, e.g. a local retry.
    final_report.unlink(missing_ok=True)
    retry_summary.unlink(missing_ok=True)
    for number in range(1, MAX_ATTEMPTS + 1):
        (report_dir / f'post-deploy-health-attempt-{number:02}.json').unlink(missing_ok=True)

    attempts = []
    exit_code = 1
    for number in range(1, MAX_ATTEMPTS + 1):
        path = report_dir / f'post-deploy-health-attempt-{number:02}.json'
        started = datetime.now(timezone.utc).isoformat()
        command = [sys.executable, str(ROOT / 'scripts/check_health.py'),
                   '--remote-only', '--require-site', '--site-url', site_url,
                   '--expected-manifest', str(expected_manifest), '--report', str(path)]
        try:
            checker_code = run(command, check=False).returncode
        except OSError:
            checker_code = None
        report = read_report(path)
        passed = {g['id'] for g in report['gates'] if g['status'] == 'PASS'} if report else set()
        release_proven = {'remote.release.expected', 'remote.manifest.integrity'} <= passed
        accepted = checker_code == 0 and report is not None and report['status'] in ('PASS', 'WARN') and release_proven
        record = {'attempt': number, 'started_at': started,
                  'completed_at': datetime.now(timezone.utc).isoformat(),
                  'checker_exit_code': checker_code, 'accepted': accepted,
                  'report_file': path.name if path.is_file() else None,
                  'report_status': report['status'] if report else 'UNKNOWN',
                  'counts': report['counts'] if report else None,
                  'failed_gates': failed_gates(report) if report else []}
        if report is None:
            record['diagnostic'] = 'Checker report missing or invalid; success not established.'
        elif checker_code != 0 and not record['failed_gates']:
            record['diagnostic'] = 'Checker did not exit successfully; no explicit failed gate in report.'
        elif report['status'] == 'FAIL' and checker_code == 0:
            record['diagnostic'] = 'Checker exited zero against a failed report; success rejected.'
        elif checker_code == 0 and not release_proven:
            record['diagnostic'] = 'Expected release and manifest integrity PASS evidence missing; success rejected.'
        attempts.append(record)
        # A single JSON log line escapes embedded newlines and includes the failed gate IDs,
        # affected files and the existing bounded expected/actual hash diagnostics.
        print('Post-deploy attempt ' + json.dumps(record, sort_keys=True), flush=True)
        outcome = 'verified' if accepted and number == 1 else 'recovered' if accepted else 'failed' if number == MAX_ATTEMPTS else 'retrying'
        write_json(retry_summary, {'schema': 1, 'outcome': outcome, 'attempts': attempts,
                                   'failed_attempts': sum(not a['accepted'] for a in attempts),
                                   'repeated_failures': sum(not a['accepted'] for a in attempts) >= 2})
        if accepted or number == MAX_ATTEMPTS:
            # Never present a PASS/WARN report as the canonical result if the
            # verifier rejected it (e.g. missing proof or checker crash).
            if report is not None and (accepted or report['status'] == 'FAIL'):
                shutil.copyfile(path, final_report)
            exit_code = 0 if accepted else checker_code if isinstance(checker_code, int) and checker_code > 0 else 1
            break
        delay = RETRY_DELAYS[number-1]
        print(f'Post-deploy check attempt {number} was not verified; retrying in {delay} seconds.', flush=True)
        sleep(delay)

    failed_count = sum(not a['accepted'] for a in attempts)
    if exit_code == 0 and failed_count:
        label = 'Repeated post-deployment failures recovered' if failed_count >= 2 else 'Post-deployment retry recovered'
        print(f'::warning title={label}::{failed_count} unsuccessful check(s) before verification. Review per-attempt deployment evidence.', flush=True)
    if summary_path:
        with Path(summary_path).open('a', encoding='utf-8') as summary:
            summary.write(f'### Post-deployment verification: {outcome}\n\n')
            summary.write(f'{len(attempts)} attempt(s), {failed_count} unsuccessful. '
                          'Individual diagnostic reports and retry summary are included in deployment-evidence.\n\n')
            if failed_count >= 2:
                summary.write('**Repeated unsuccessful checks:** investigate retained evidence even if the release ultimately verified.\n\n')
            summary.write('| Attempt | Checker exit | Report | Failed gates |\n|---|---:|---|---|\n')
            for a in attempts:
                gates = ', '.join(g['id'] for g in a['failed_gates']) or '—'
                summary.write(f"| {a['attempt']} | {a['checker_exit_code']} | {a['report_status']} | {gates} |\n")
    return exit_code


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--site-url', required=True)
    parser.add_argument('--expected-manifest', required=True, type=Path)
    parser.add_argument('--report-dir', type=Path, default=ROOT / 'test-results')
    args = parser.parse_args(argv)
    return verify(args.site_url, args.expected_manifest, args.report_dir,
                  summary_path=os.environ.get('GITHUB_STEP_SUMMARY'))


if __name__ == '__main__':
    sys.exit(main())
