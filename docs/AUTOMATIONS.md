# Daily verification after launch

`automation-audit.yml` verifies that maintenance actually ran successfully; the presence of workflow files is not evidence that a schedule is active. The check is read-only. It cannot change the site, DNS, source data, workflow settings, or dependencies.

The daily job runs at **11:17 UTC**, after the 09:43 UTC security scan. The browser suite runs at 11:29 UTC, so the audit normally examines the previous day's browser success, within its 30-hour target. Scheduled execution is gated by repository variable `SITE_LIVE=true`. Before launch it remains inactive. Manual execution on the default branch is available for commissioning and produces explicit bootstrap failures when the required evidence does not yet exist.

## What it verifies

| Maintenance workflow | Target since last successful run | Failure threshold |
| --- | --- | --- |
| `deploy.yml`: tests, data refresh and deployment | 26 hours | Over 36 hours |
| `security.yml`: policy and dependency scans | 30 hours | Over 48 hours |
| `health.yml`: published site and data checks | 8 hours | Over 14 hours |
| `browser.yml`: desktop/mobile smoke checks and error evidence | 30 hours | Over 48 hours |

Each workflow must exist at its expected path and have state `active` in GitHub. Disabled-by-inactivity and manually disabled workflows fail. Only completed successful runs on the repository's actual default branch count; pull-request evidence does not count. The report also flags a failed latest attempt after a recent success, even if that previous success is still within its age budget.

Every accepted run requires its actual maintenance job to have completed successfully: `deploy.yml` → `deploy`, `security.yml` → `scan`, `health.yml` → `health`, and `browser.yml` → `smoke`. A successful workflow conclusion with a skipped, absent, or unfinished maintenance job does not count. This prevents pre-launch schedule skips from becoming green health evidence. A failed browser launch is a failure even when no screenshot could be captured; inspect the `browser-health-evidence` artifact's setup logs as well as any actual screenshots and traces.

No successful run produces `BOOTSTRAP_PENDING` with FAIL. A missing token, missing repository configuration, or unconfigured production site is similarly explicit. There is no synthetic green state for first-time setup.

The production `SITE_URL` must serve the Mosaic Income application over HTTPS. When `MONITOR_URL` is configured, its public `/status` endpoint must report a completed check within two hours and status `PASS`. `ATTENTION`, `NOT_CONFIGURED`, an expired heartbeat, and an invalid timestamp fail. If no monitor URL is configured, the report is WARN with `heartbeat_verified=false`; it is not an assertion that alert delivery is working.

## Launch activation

1. Deploy the site and independent monitor to their permanent Cloudflare URLs.
2. Set repository variables `SITE_URL` and `MONITOR_URL` to their HTTPS origins.
3. Set secret `MONITOR_WEBHOOK_TOKEN` to the protected monitor's matching token. The monitor fixes delivery to **jason.nees@live.com**.
4. Run deployment, security maintenance, site-health, and browser-health workflows on the default branch. Confirm all required checks complete successfully, including the browser `smoke` job.
5. Run **Daily automation verification** manually. Inspect the JSON artifact, job summary, and incident/recovery email delivery. A first run may correctly report bootstrap pending until all prerequisite workflows have succeeded.
6. Set `SITE_LIVE=true` only once the site is live and the checks and email channel have been commissioned. Verify the next scheduled daily run.

The workflow uses the ephemeral repository `GITHUB_TOKEN` with `actions: read` and `contents: read`. It does not need a personal access token in GitHub Actions. The audit script sends that token only to `api.github.com`, in an authorization header, and refuses redirects. The email webhook token is exposed only to the notification step. Pull requests and non-default branches cannot run this scheduled/manual job with those credentials.

The notification helper uses channel `automation`. Failures and alerting warnings send an incident; recovery sends an empty issue list to clear the previous incident. The monitor handles deduplication and limits unchanged reminders. A missing email configuration fails the notification step visibly. This does not assume GitHub's notification settings deliver to the required recipient.

## Local use

```sh
python -m pytest tests/test_automations.py -q
python scripts/check_automations.py --repository OWNER/REPOSITORY --site-url https://mosaicincome.com --monitor-url https://YOUR-MONITOR.workers.dev --report test-results/automations.json
```

For the live local audit, supply `GH_TOKEN` through the environment with read-only Actions access to that repository. Never put a token in a command argument or commit it. The script uses only Python's standard library. Its network tests use mock transports and do not query GitHub, send email, or modify accounts.

The JSON report records `checked_at`, repository, overall status, alert requirement, counts, and independently checkable gates. Each workflow gate records the run ID, successful completion timestamp, branch, event, measured age, and thresholds. Exit code is nonzero for FAIL. WARN means a target was missed or a monitor was not configured; it is not a clean bill of health.

## Operating limits

GitHub schedules can be delayed or disabled. A daily auditor running inside GitHub cannot detect its own non-execution by sending an alert from a run that never happened. Review the daily workflow's last successful run, and use an independent dead-man check if a guaranteed missed-audit alert is required. The separate Cloudflare half-hourly monitor supplies independent data/uptime checks, but its ordinary `/status` heartbeat is not proof that this GitHub audit ran.

The audit verifies script/workflow completion and exposed health evidence. It cannot certify that a site has no vulnerabilities, that all dependencies are vulnerability-free, or that an email reached the recipient's inbox. Incident delivery and recovery must be tested after activation.

GitHub API contracts: [workflow details](https://docs.github.com/en/rest/actions/workflows#get-a-workflow) and [workflow run history](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow).

### Checking the scheduler separately

Each workflow has a separate schedule check. Only scheduled runs on the default branch with a successful required job qualify. The audit uses the original creation time and the operating windows above. A retry of an old run cannot make it recent. Pushes, manual runs and post-deployment checks still count toward operational recency.

For hourly site health, the audit also warns when any interval without a scheduled arrival exceeds three hours in the preceding 24 hours, including either edge of that window. This tolerates short delays. The arrival count includes failed and pending attempts. A gap describes the history visible in GitHub, without identifying its cause. Inspect the scheduled runs and the independent monitor before deciding on recovery. The audit never dispatches a deployment.
