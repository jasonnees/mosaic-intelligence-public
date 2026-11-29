# Mosaic Income security maintenance

The website serves static files; it has no visitor login, application database,
or public write API. The main risks are a compromised GitHub/Cloudflare account,
an exposed build secret, a malicious dependency or change, and stale or altered
public data. This design reduces server administration but does not remove these
risks.

## What runs

`.github/workflows/security.yml` runs on pull requests, pushes to `main`, every day
at 09:43 UTC, and on manual dispatch. Scheduled workflows run only after the file
is on the GitHub default branch and Actions is enabled. GitHub scheduling is best
effort; a configured file is not evidence that a check has executed.

The workflow checks these claims independently:

| Gate | Claim | Failure behavior |
| --- | --- | --- |
| SEC-01 | Published header configuration restricts scripts, connections, forms, embedding, MIME sniffing and device permissions | Fail |
| SEC-02 | No recognized credential pattern, supplied runtime secret value, private-key file or symlink is in `web/` | Fail without printing the secret |
| SEC-03 | HTML contains only same-origin script references and no inline script/handler execution | Fail |
| SEC-04 | Vendored Plotly matches the reviewed version and SHA-256 baseline | Fail |
| SEC-05 | The pnpm lock records registry package integrity and avoids mutable/local sources | Fail; CI additionally requires a frozen install |
| SEC-06 | The package-manager version is exact | Warn if absent |
| SEC-07 | Runtime Python packages are exactly locked | Warn if absent, fail if malformed |
| SEC-08 | Configured production HTTPS URL serves the required headers | Fail on missing headers or request failure; warn if URL is unset |
| JavaScript audit | No moderate-or-higher known advisory remains in the locked JavaScript dependency tree | Fail on advisory or incomplete scan |
| Python audit | No known advisory remains in the Python runtime dependency set | Fail on advisory or incomplete scan |

Run the local policy checks with:

```sh
python scripts/security_check.py --output test-results/security.json
python -m pytest -q tests/test_security.py
```

To check the deployment as well:

```sh
python scripts/security_check.py --url https://mosaicincome.com --output test-results/security.json
```

An unset `SITE_URL` produces **WARN**, not a claim that production was verified.
Local policy checks do not query vulnerability databases. `pnpm audit` and
`pip-audit` are separate steps and require network access. Registry/advisory
outages fail the scan; they must not be interpreted as a clean result.

## Alert delivery and access

Set repository variable `SITE_URL` to the canonical HTTPS origin after the site
is deployed. Do not put passwords, query strings, or tokens in this URL.

Scheduled/default-branch failures create one GitHub issue titled
`[Mosaic Income] Security checks need attention`. Later failures update that same
bot-owned issue; recovery adds a comment and closes it. The report points to the
run and seven-day artifacts rather than copying potentially sensitive logs.
PR jobs have read-only permissions and receive no feed or deployment credentials.
Only the separate alert job has `issues: write`. It never deploys or changes DNS.

GitHub email notifications depend on the owner's account notification settings
and verified email addresses. The requested alert destination is
`jason.nees@live.com`. Set that address in GitHub notification preferences if
security issue emails are desired. For direct notifications, scheduled/manual
default-branch runs call the separate Cloudflare notifier through
`scripts/notify_monitor.py`. This requires repository variable `MONITOR_URL`,
secret `MONITOR_WEBHOOK_TOKEN`, and an activated notifier with the destination
verified. Without them the log explicitly reports `EMAIL_NOT_CONFIGURED`.
Pull requests never receive that token. The notifier fixes the recipient and
deduplicates incidents; success sends a recovery event. No Mosaic Income mailbox
is created or required.

## Security maintenance agent responsibilities

The daily workflow is a deterministic monitor, not a persistent AI agent. A
recurring security review agent, when separately activated, should:

1. Read the latest security workflow, incident issue, Dependabot PRs, and deployment
   history. Mark missing or old executions as an observability gap.
2. Separate an actual advisory, policy regression, and unavailable scan service.
   Record the affected package/version or gate, exploitability evidence, and
   whether it ships to browsers or runs only during builds.
3. Prepare a minimal dependency/configuration patch on a branch; run the full
   calculation, browser, and security checks before proposing deployment.
4. Escalate suspected credential exposure immediately. The account owner rotates
   affected credentials, reviews audit logs, and authorizes access changes.
5. Report evidence and remaining uncertainty. Never claim the site is secure
   solely because the checks pass.

The agent may investigate and prepare patches. It must not silently weaken CSP,
ignore advisories, broaden token scopes, modify account recovery/MFA, delete logs,
or merge/deploy an unreviewed change. Establish an explicit maintenance policy
before granting it additional account permissions.

## Dependency and vendor maintenance

Dependabot opens weekly npm/pnpm, Python, and GitHub Actions updates; it does not
auto-merge them. Review changes, especially calculation dependencies. Use the
committed `pnpm-lock.yaml` with `--frozen-lockfile`. Install Python runtime from
the reviewed `requirements-lock.txt` when present. Lockfile changes must be
reviewed with their dependency changes, not regenerated automatically on deploy.

`web/assets/plotly.min.js` is vendored. The current reviewed baseline is Plotly
4.1.1, SHA-256
`3b6e15d45dbb7fca5bd2094291e961ddc5472cd887009e6009a56dab668d721f`.
This digest detects unexpected changes; it does **not** prove the library is
vulnerability-free. The matching `plotly.js-dist-min@4.1.1` package is included in
the audited JavaScript lockfile, and the checked-in bundle was verified to match
the installed package byte for byte.
Update the bundle and baseline only after reviewing upstream release notes and
testing charts, exports, and CSP behavior.

Workflow actions use release tags and Dependabot updates. For stronger
supply-chain control, resolve and pin them to official full commit SHAs and keep
Dependabot enabled for SHA updates. A package registry compromise or new zero-day
may not be detected by advisory scanners.

## Owner activation and incident checklist

- Enable MFA/passkeys on GoDaddy, Cloudflare, and GitHub; store recovery codes
  outside the repository.
- Scope the Cloudflare deployment token to the intended account and Worker. Put
  it in GitHub Actions secrets, not source code, command arguments, or reports.
- Preserve DNS/email records during cutover. Review Cloudflare audit events and
  GitHub Actions/deploy activity after any unexpected site change.
- Enable branch protection/rulesets and require tests and security checks where
  available for the repository's plan. Do not assume these settings are enabled
  by this code.
- Enable private vulnerability reporting and GitHub's available secret scanning
  features. These settings are not activated by this repository alone.
- If compromise is suspected, preserve evidence, revoke/rotate the affected
  credential, redeploy a verified revision, and then verify production headers,
  assets, data, and account access. Record the scope and the observed recovery.

References: [pnpm audit](https://pnpm.io/cli/audit),
[pip-audit](https://github.com/pypa/pip-audit), and
[Dependabot options](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference).
