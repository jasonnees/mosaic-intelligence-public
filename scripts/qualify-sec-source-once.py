"""One-off unpublished SEC release qualification. Never persist/log source payloads."""
from datetime import datetime, timezone, timedelta
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'engine'))
from company_research import (  # noqa: E402
    declared_sec_agent, build_company_research, validate_company_research,
    assess_companies, UNAVAILABLE_ERRORS,
)

CUTOFF = datetime(2026, 12, 31, 18, 0, tzinfo=timezone.utc)


def fail(reason):
    # Only constant, reviewed status strings may pass this boundary.
    print(json.dumps({'result': 'FAIL', 'mode': 'unpublished-preflight', 'reason': reason}))
    return 1


def main():
    now = datetime.now(timezone.utc)
    if now >= CUTOFF - timedelta(seconds=240):
        return fail('Insufficient authorized time remaining for bounded preflight; no SEC request.')
    if declared_sec_agent() is None:
        return fail('SEC operator contact absent or invalid; no SEC request.')
    node = shutil.which('node')
    if node is None:
        return fail('Node runtime unavailable; no SEC request.')
    try:
        # Actual guarded source path: no injectable getter, no extra requests,
        # no retries, mirrors the production exporter. Raw bodies stay inside
        # the client and are never persisted or printed by the preflight.
        payload = build_company_research(now, offline=False)
        validate_company_research(payload, payload['generated'])
        assessment = assess_companies(payload, datetime.now(timezone.utc))
        policy_block = any(r['error'] in (UNAVAILABLE_ERRORS[2], UNAVAILABLE_ERRORS[3])
                           for r in payload['companies'])
        # Pipe only the normalized, schema-validated payload, not raw SEC
        # responses. Node inherits neither operator contact nor any source key.
        child_env = {'PATH': os.environ.get('PATH', os.defpath), 'LANG': 'C.UTF-8', 'TZ': 'UTC', 'NO_COLOR': '1'}
        child = subprocess.run(
            [node, str(ROOT / 'scripts' / 'qualify-sec-source-once.mjs')],
            input=json.dumps({'payload': payload, 'assessment': assessment,
                              'policy_block': policy_block}, allow_nan=False),
            text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            env=child_env, timeout=30, cwd=ROOT, check=False,
        )
        # Reviewed Node script emits only whitelisted issuer identities, dates,
        # tags, public numerical sample evidence, counts and status codes. In
        # unexpected failures suppress all child output/error detail.
        if len(child.stdout) > 20000 or child.stderr:
            return fail('Chart qualification did not emit a bounded clean report.')
        report = json.loads(child.stdout)
        if (not isinstance(report, dict) or report.get('mode') != 'unpublished-preflight'
                or report.get('result') not in ('PASS', 'FAIL')
                or set(report) - {'mode', 'result', 'reason', 'generated', 'assessed_at',
                                  'source', 'total', 'acquired', 'coverage', 'omissions',
                                  'sample', 'policy_block'}
                or (child.returncode == 0) != (report['result'] == 'PASS')):
            return fail('Chart qualification emitted an invalid status report.')
        if datetime.now(timezone.utc) >= CUTOFF:
            return fail('Preflight did not finish inside authorized window.')
        print(json.dumps(report, ensure_ascii=True, separators=(',', ':')))
        return 0 if report['result'] == 'PASS' and not policy_block else 1
    except Exception:
        # Do not interpolate exception messages, URLs/headers, raw bytes, child
        # stdout/stderr or traceback into GitHub Actions logs.
        return fail('SEC acquisition, schema, or independent chart qualification failed.')


if __name__ == '__main__':
    sys.exit(main())
