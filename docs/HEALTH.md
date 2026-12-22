# Data and site health

The monitor checks evidence from the deployed site independently of the data-refresh workflow. A successful export or deployment does not prove that visitors receive current, intact files. The owner's required email notification recipient is **jason.nees@live.com**; the domain mailbox is not used.

## Run locally

```sh
python scripts/check_health.py --report test-results/health.json
python scripts/check_health.py --remote-only --require-site --site-url https://mosaicincome.com --report test-results/live-health.json
python -m pytest tests/test_health.py -q
```

The script needs only Python's standard library. It reads no API credentials, invokes no market-data APIs, and makes no changes to the deployment. Local mode validates files under `web/data`. Remote mode fetches the published homepage, essential assets, catalog, macro data, and every data file listed in the manifest. HTTPS certificate validation stays enabled.

The JSON report contains `checked_at`, overall `status`, `alert_required`, counts, and independently checkable `gates`. Every gate has `id`, `status`, `claim`, `details`, and `alert`. The process exits 1 on FAIL and 0 on PASS/WARN. WARN is not a clean bill of health.

## Thresholds

| Gate | PASS | WARN | FAIL |
| --- | --- | --- | --- |
| Snapshot age | Up to 26 hours | Over 26 through 36 hours | Over 36 hours, expired, invalid, or future timestamp |
| Catalog | 77 unique IDs | — | Missing, malformed, duplicate, or wrong count |
| Feed retrieval success | 77 verified | 65–76 verified | Fewer than 65 |
| Observation freshness | Each reference period meets its budget | 1–15 overdue observations | More than 15 overdue observations |
| Observation availability | Usable values or documented gaps | 1–15 unexplained gaps | More than 15 unexplained gaps |
| Retrieval timestamps | Every feed retrieved within 36 hours | — | Any missing, invalid, expired, or future timestamp |
| Assessment validity | No future readings or invalid watch states | — | A future observation, missing fresh value, or watch assessment based on an unavailable/stale feed |
| CPI reference freshness | No older than 100 days | Older than 100 days | Missing or future reference period |
| GDP reference freshness | No older than 210 days | Older than 210 days | Missing or future reference period |
| Macro components | Complete latest common period | Missing components or source-fetch errors | No observations or definitions |
| CPI weights/effects | Dated basket covers latest source; effects within 62 days | Expired/missing basket or effects lag | — |
| Integrity | All file SHA-256 digests match | — | Missing, changed, unsafe-path, or mixed-release files |
| Indicator history | History IDs, timestamps, ordering, values and release match the catalog | — | Malformed, mismatched, duplicate, or empty live series |
| Published homepage | Correct application shell within 10 seconds | Over 10 seconds | Unreachable, TLS failure, wrong content |
| Published assets | Scripts, styles, chart bundle and logo have expected content | — | Missing/wrong asset or HTML fallback |

Per-indicator publication deadlines take precedence over generic age budgets. Known documented comparison gaps are listed in their own informational gate. They do not trigger an incident by themselves, and are never replaced with zero. The thresholds are operational choices, not claims about official publication schedules.

## Activate scheduled monitoring

1. Push this repository and enable GitHub Actions.
2. Set repository **Actions variable** `SITE_URL` to the final HTTPS origin, for example `https://mosaicincome.com` or the permanent Cloudflare Workers URL.
3. Run **Site and data health** manually and inspect its report artifact and job summary.
4. Confirm the incident issue can be created, updated, and closed in the repository. GitHub issues are the secondary incident log; they do not establish delivery to `jason.nees@live.com`.
5. Configure the separate email alert channel for `jason.nees@live.com` and verify a test alert and recovery notice. Until that test succeeds, email delivery is not active or verified.

The workflow runs at minute 17 every hour and after the production deployment workflow completes on the default branch, including unsuccessful deployments. The completion trigger provides a second path when GitHub schedules are delayed. It accepts only runs from this repository's default branch, checks the trusted default-branch checkout, and never executes or downloads upstream artifacts. Automatic checks require `SITE_LIVE=true`; manual runs remain available for commissioning. It checks the deployed data, not the checkout snapshot. An unset `SITE_URL` fails the check explicitly. Both triggers depend on GitHub Actions availability; the separate Cloudflare monitor continues at minutes 17 and 47, and browser expiry still withholds old current-condition assessments. The automation audit retains its 8-hour warning and 14-hour failure limits for completed successful health checks.

An alert job has `issues: write` only for maintaining one incident issue identified by a stable marker. It updates that issue while a condition persists and closes it after all alerting gates recover. Repeated runs do not create repeated issues or comments. Known source comparison gaps are recorded without generating repeated alerts. Reports are retained for seven days; they contain public-data diagnostics, not source credentials.

No email service, external alert destination, or ongoing AI-agent execution is activated merely by adding this workflow. Those require the owner's account configuration. A local PASS does not imply the hosted site, the schedule, or alert delivery has been activated.

## Response procedure

- **Snapshot expired:** inspect the refresh workflow and its secret availability, then source connectivity. Keep the existing deployment; do not remove the expiry check or relabel old data as fresh. After a verified export and deployment, rerun the remote check.
- **One source stale:** compare its reference date and release deadline with the publisher's release calendar. Preserve the source gap and metadata. Change a budget only with evidence; add a regression fixture when fixing a calculation or cadence issue.
- **Many feeds missing:** inspect shared credential or transport failures first. Do not insert preset readings or synthetic histories. Do not publish a snapshot below the release threshold.
- **Macro decomposition incomplete:** inspect component coverage and current CPI weight years. Do not fill missing bars with zero or force component sums to match the headline.
- **Integrity/asset failure:** inspect the deployment version, asset routes, and cache behavior. Redeploy a verified complete release or roll back to the last known good version; the rolled-back data must still pass freshness checks.
- **TLS or site unavailable:** verify Cloudflare service status, domain activation, and GoDaddy nameserver delegation. Escalate before DNS changes that could affect existing mail or other hosts.

These checks establish data and delivery health, not a guarantee against every cybersecurity threat. Security monitoring is maintained separately.

### Post-deployment retry evidence

After Cloudflare publication, the release workflow invokes the same production health checker with the intended deployment manifest. It allows up to five attempts with 15 seconds between unsuccessful attempts; it does not relax release, data-integrity, freshness or other health gates. A valid report must confirm the expected manifest and file integrity, and the checker must exit successfully. A nonblocking health WARN is still reported rather than silently relabeled PASS.

The `deployment-evidence` artifact retains each `post-deploy-health-attempt-NN.json` (when produced), `post-deploy-retries.json` (attempt times, exits, counts, failed gate IDs and bounded manifest diagnostics), and the final `post-deploy-health.json` when the last report was accepted or explicitly failed. A rejected PASS/WARN remains in the per-attempt evidence only. The job log and Actions summary identify unsuccessful attempts, even if the final attempt passes. Repeated failures before recovery produce an explicit workflow warning; this does not claim a cache root cause and does not trigger a separate incident email for a recovered release. Compare the expected and observed SHA-256 values, affected files and available allowlisted response metadata. Missing/unparseable reports and nonzero exits are not verified success. Artifacts retain the existing seven-day retention.

See [data availability and publisher access](DATA_AVAILABILITY.md) for the six-series historical display, its limits and the source-specific follow-up.
