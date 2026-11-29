# Browser health and error evidence

This suite checks the real deployed Mosaic Income website in Chromium at desktop
and mobile dimensions. It is prepared for future CI execution; adding these files
does not mean the suite has run or monitoring is active.

## Activation

1. Install the exact development dependency `@playwright/test@1.65.1` and commit
   the updated pnpm lock. This version was verified against the official
   [Playwright release](https://github.com/microsoft/playwright/releases/tag/v1.65.1).
2. Deploy the site, then set repository variable `SITE_URL` to its canonical HTTPS
   origin. Do not include credentials or query parameters.
3. Set repository variable `SITE_LIVE` to the literal string `true` to enable daily
   scheduled checks. The schedule is 11:29 UTC. Manual dispatch works independently
   of that switch but still requires `SITE_URL`.
4. Put the workflow on the default branch and enable GitHub Actions. Scheduling is
   best effort and is not an uptime SLA. A skipped job is not a passing site check.
5. For email, activate the separate monitor's `browser` channel, verified recipient,
   `MONITOR_URL` variable, and `MONITOR_WEBHOOK_TOKEN` secret. Direct email is sent
   only by the trusted default-branch alert job. It links to the evidence-bearing
   run; it does not attach fabricated screenshots or report unavailable evidence
   as captured.

The suite uses two workers and zero retries. A failure remains visible rather
than becoming a passing result after a retry. The workflow has a 20-minute limit.
For public repositories, standard GitHub runners are eligible for free Actions
usage; private-repository usage depends on the account's included allowance.

## What is checked

- All 15 major routes: overview, six domains, CPI, GDP, historical cases, custom
  portfolio, allocation comparison, data catalog, data health, and methodology.
- Successful document responses, Mosaic Income page titles, visible main content,
  loaded chart SVGs where charts are present, and no whole-page horizontal overflow.
- Unexpected JavaScript exceptions, browser console errors, failed requests, and
  same-origin HTTP errors. Explicitly aborted navigation requests are recorded
  without being treated as site failures.
- Invalid portfolio weights produce a validation message and withhold calculated
  metrics/charts. Correcting the weights restores the calculation.
- Switching historical cases and the pre-stress toggle works.
- The mobile menu opens, navigates, and closes correctly.

The mobile project emulates an iPhone-sized viewport in Chromium. It is not an
actual iPhone/Safari test. This is a smoke suite, not exhaustive accessibility,
financial-model validation, or pixel-perfect visual regression testing. Data
availability and freshness have their own health gates; explicit unavailable-data
states may render correctly while those independent data checks alert.

## Failure screenshots and logs

Every test attaches structured console, exception, and request/response diagnostic
logs. Failed browser tests retain a Playwright trace and full-page screenshot.
The automatic diagnostic fixture also attempts a real screenshot when console or
network errors are detected at teardown. If the browser never launches, closes,
or cannot capture a screenshot, the evidence records that limitation.

The workflow always attempts to upload `browser-health-evidence`, retained for
seven days, containing:

- Actual failure PNG screenshots when captured, and retained `trace.zip` files.
- HTML report, JSON report, JUnit XML, and attached browser diagnostics.
- Package/browser install logs, test-run output, and machine-readable
  `browser-ci/execution.json` for non-UI/setup failures.

No screenshot is manufactured for a DNS error, dependency installation failure,
missing URL, or other failure without a browser page. Logs and the failed workflow
are the evidence in those cases. If the runner or artifact service itself fails,
artifact upload may also be unavailable; the workflow logs remain the primary
record.

One bot-owned GitHub issue tracks the active browser incident. Later failures
update it; a successful run comments with evidence and closes it. The `browser`
notification channel is separate from security and deployment, so a browser
recovery cannot accidentally clear another incident.

## Reviewing artifacts

After downloading and extracting the artifact:

```sh
pnpm exec playwright show-report playwright-report
pnpm exec playwright show-trace path/to/trace.zip
```

For an explicitly authorized local browser test with the preview server already
running, `pnpm exec playwright test` defaults to `http://127.0.0.1:4173`.

The PR workflow has a separate, credential-free browser job with
`LOCAL_PREVIEW=true`. That explicit mode fixes the target to
`http://127.0.0.1:4173` and lets Playwright start `scripts/preview.py`, a temporary
Python static server for the checked-out `web/` directory that applies the
published `_headers` policy, including CSP. It does not regenerate data, contact feed
APIs, deploy, or send alerts. It uploads `pr-browser-evidence` with the same actual
failure screenshots/traces/reports and setup logs. The job has a ten-minute limit.

Production `browser.yml` explicitly sets `LOCAL_PREVIEW=false` and still requires
HTTPS `SITE_URL`. Passing PR preview checks is not production verification and
does not activate scheduled monitoring.

Official references: [configuration](https://playwright.dev/docs/test-configuration),
[failure screenshots and tracing](https://playwright.dev/docs/test-use-options),
and [CI setup](https://playwright.dev/docs/ci).
