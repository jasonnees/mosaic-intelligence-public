# Two maintenance roles

These are scoped runbooks for data-health and security-maintenance agents. They can guide an explicitly scheduled AI review after connected accounts are available. No continuously running AI agent is established by this document. The existing schedules execute deterministic scripts and publish evidence; AI review is a separate activation decision.

Both roles work from this repository, the actual deployed URLs, and recorded workflow/monitor results. They report missing access or missing executions rather than inferring health from source files. Alert recipient is **jason.nees@live.com**. The domain mailbox is not used.

## Data-health agent

**Responsibility:** public-feed freshness, source coverage, calculation integrity, historical snapshot integrity, and correct delivery of the website/data assets.

**Daily review:**

1. Read the latest `deploy.yml`, `health.yml`, `browser.yml`, and `automation-audit.yml` results plus the independent monitor's `/status`. Verify timestamps and that the evidence belongs to the production default branch and current URL. Inspect browser failure screenshots/traces and console/network diagnostics when available, or setup logs when the browser could not start.
2. Run `scripts/check_health.py` against the published site. Separate unavailable feeds, overdue reference periods, missing comparisons, documented source gaps, and failed transport. Inspect the report's per-series details.
3. Compare a suspected staleness issue with the publisher's release calendar and source response. Keep observed dates, retrieval dates, and publication deadlines distinct.
4. Check CPI weight-year coverage and component gaps, GDP contribution completeness, and portfolio/history snapshot integrity. Do not fill missing values, replace source data with forecasts, or hide unallocated CPI differences.
5. For a confirmed defect, prepare a small branch patch with a regression fixture. Run Python tests, browser-calculation parity, local health checks, and the relevant user interaction. Record what was changed and what remains unavailable.

**Permitted routine actions:** read logs and public sources; reproduce issues; prepare and test reversible code patches; maintain the designated incident through configured automation. The role does not alter portfolios, investment recommendations, API credentials, DNS, freshness thresholds without evidence, or production deployment permissions. Deployment follows the established reviewed workflow.

**Outputs:** gate IDs, source/reference timestamps, affected series/views, reproduction, test evidence, and resolution or an explicit owner dependency. Recover an incident only after the published evidence passes, not merely after a local fix.

## Security-maintenance agent

**Responsibility:** repository/dependency changes, published security headers and asset policy, secret exposure indicators, and evidence of unexpected deployment/account activity available through authorized access.

**Daily review:**

1. Read `security.yml` and `automation-audit.yml` evidence, open security incidents, and deployment changes. Distinguish a confirmed advisory or policy failure from a scanner/network failure.
2. Run `scripts/security_check.py` against the live URL and inspect locked JavaScript/Python advisory results. Review whether an affected component ships to browsers, executes during builds, or belongs only to tooling.
3. Review new dependency PRs and upstream release notes. Prepare minimal updates with the lockfile, any vendor bundle/baseline change, and regression evidence. Do not auto-merge a dependency update solely because a bot created it.
4. If credential exposure or account compromise is suspected, preserve evidence and escalate to Jason. The owner controls credential rotation, recovery/MFA, token scope, and DNS/account-access changes.
5. Confirm recovery using the deployed version and fresh scan evidence. A passing scan is not proof that no vulnerabilities exist.

**Permitted routine actions:** read authorized evidence; assess advisories; prepare tested patches; maintain the configured security incident. The role must not disable CSP, suppress an advisory merely to pass a gate, broaden permissions, delete audit evidence, silently change account security, or run intrusive scans against unrelated systems.

**Outputs:** affected package/version or policy gate, evidence and exploitability limits, proposed patch, regression results, and any required owner action.

## Existing deterministic routines

| Routine | Actual implementation | Cadence after activation |
| --- | --- | --- |
| Refresh and deployment | `.github/workflows/deploy.yml` | 06:25 and 18:25 UTC daily; configured `main` pushes/manual runs |
| Independent data/uptime alerting | `ops/monitor.js`, `ops/wrangler.jsonc` | Minute 17 and 47 each hour |
| Full data/file delivery checks | `.github/workflows/health.yml`, `scripts/check_health.py` | Hourly at minute 17, after default-branch production deployment, and after scheduled daily audit and browser runs complete |
| Security policy and dependency audits | `.github/workflows/security.yml`, `scripts/security_check.py` | 09:43 UTC daily, plus configured change events |
| Successful-run and monitor verification | `.github/workflows/automation-audit.yml`, `scripts/check_automations.py` | 11:17 UTC daily after `SITE_LIVE=true` |
| Desktop/mobile browser health | `.github/workflows/browser.yml`, `tests/browser/` | 11:29 UTC daily |

All GitHub schedules require `SITE_LIVE=true`; the separate Cloudflare schedule requires its Worker to be deployed and commissioned. The Cloudflare monitor sends fixed-recipient incidents and recovery notices with deduplication. GitHub issue workflows provide a secondary incident record. The daily automation audit checks that deployment, health, security, and browser jobs actually succeeded within their operating windows; the prior day's browser success is expected because the audit runs 12 minutes before the browser suite.

GitHub cannot send an alert from a run that never executed. The independent monitor reduces that shared dependency for data/uptime, but a guaranteed missed-AI-review or missed-daily-audit alert needs a separately commissioned dead-man check. If a recurring AI service is later selected, give each role read access and branch-level patch access appropriate to its responsibilities; do not imply a free AI subscription or continuous operation has been provisioned.

See [launch activation](LAUNCH.md), [health gates](HEALTH.md), [security controls](SECURITY.md), and [daily automation verification](AUTOMATIONS.md).
