# Launch on Jason's Cloudflare account

The production domain is connected to the Cloudflare static website. GoDaddy remains the domain registrar. The dated checkpoint records observed results; the procedure below describes commissioning and rollback.

## Production commissioning — 2026-11-29

- Both https://mosaicincome.com and https://www.mosaicincome.com serve the Cloudflare static site over HTTPS. The 17 existing mail/service records were preserved. GoDaddy remains the registrar; the active nameservers are `albert.ns.cloudflare.com` and `cruz.ns.cloudflare.com`.
- PR #18 merged into `main` at 20:38 UTC, commit `c4877f259a5251c0a3e6e009871bfdbe59ae392c`. The previous Streamlit source is preserved at tag `archive/streamlit-before-cloudflare-2026-11-29`.
- The owner approved creation and GitHub storage of `Mosaic Income GitHub deployment`. The account-owned token has Workers Scripts Write in this account and Workers Routes Write plus Zone Read only for `mosaicincome.com`, with no expiration. It is stored as the encrypted repository secret `CLOUDFLARE_API_TOKEN`; its value is not in this repository or report.
- The first GitHub deployment successfully refreshed the source data and published version `b0e4d31e-fd9b-4db4-858c-d05d20ec3146` at 20:40 UTC. The separate post-deployment health check at 20:41 UTC recorded 26 PASS, 1 WARN, 0 FAIL; the warning is the documented CPI comparison gap. All eight hosted security gates passed.
- Production workflow evidence: [deployment](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46307620712), [security and dependency scans](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46307620709), [site health](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46307658395), and [browser health](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46307660641). Every required job completed successfully. Browser evidence confirms 37 passed checks and one intentional desktop exclusion. Artifacts are downloaded under local `test-results/commissioning-*` directories.
- The monitor accepted a clearly labeled commissioning incident and recovery at approximately 20:38 UTC. Jason confirmed that **both emails arrived** at `jason.nees@live.com`. Unauthenticated rejection and duplicate suppression were verified during the earlier infrastructure setup.
- The 20:47 UTC scheduled check sent an availability incident. Authenticated runtime diagnostics reproduced the cause: Cloudflare rejects `redirect: "error"` before making requests. The monitor now uses `manual` and rejects non-2xx responses, with protected diagnostics that cannot advance the scheduled heartbeat or send mail. The deployed diagnostic passed at 20:53:16 UTC. Logs and traces are enabled; 155 Python and 15 Node tests pass. [Repair PR #27](https://github.com/jasonnees/mosaic-intelligence-public/pull/27) merged at 20:56 UTC as `3cb17c129c6ae3c296493134ed4cec58fec7dae2`. Regression, security, and desktop/mobile PR jobs passed. The temporarily accelerated cron completed a genuine scheduled recovery at 21:03:11.844 UTC and another passing run at 21:04:10.897 UTC. KV confirms recovery email submission and no duplicate on the second healthy run. Monitor version: `e3f8176f-e83d-4f0b-9405-0bbd9da8653b`. The normal `17,47 * * * *` cadence was restored at 21:04 UTC. The [final automation audit](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46310071787) passed all 16 gates at 21:04 UTC. `SITE_LIVE=true` was enabled and read back at 21:05 UTC, activating all five recurring GitHub workflows. The first regular GitHub schedule executions will occur at their configured UTC times; commissioning used real manual runs.
- After the repair merged, [deployment run 46309357391](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46309357391) published site version `bb401a82-976e-4ccd-9d85-5a8811e8a72f` at 20:58 UTC. [Security](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46309357716) and [fresh production health](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46309570864) passed.
- Production acceptance fixed two browser issues: Cloudflare's edge-injected analytics beacon conflicted with the existing CSP, so `Cache-Control: no-transform` prevents injection; large portfolio currency values now scale to their card width. Data and asset cache lifetimes remain 300 and 86,400 seconds. The [Cloudflare Web Analytics FAQ](https://developers.cloudflare.com/web-analytics/faq/#my-website-is-proxied-through-cloudflare-but-web-analytics-automatic-setup-is-not-working) documents `no-transform`. The existing CSP remains intact.

## Earlier infrastructure checkpoint — 2026-11-29

- Cloudflare's official Codex setup is installed: 24 skills in the local Codex skills directory and an authenticated MCP connection at `https://mcp.cloudflare.com/mcp`. Restart Codex to expose the new MCP tools. The existing project uses pinned Wrangler; the optional beta `cf` CLI was not installed.
- The free-plan account is authenticated and the domain is active on `albert.ns.cloudflare.com` and `cruz.ns.cloudflare.com`.
- The static site is deployed at https://mosaic-income.mosaic-income-explorer.workers.dev. After an initial TLS handshake failure, HTTPS succeeded. Hosted health checks recorded 26 PASS, 1 WARN, 0 FAIL; the warning covers the documented missing October 2025 CPI comparison base. All eight hosted/static security gates passed. These checks do not replace the final production-domain browser suite.
- Custom-domain attachment is **blocked** by the two imported apex A records and the `www` CNAME. Their values are preserved in `test-results/pre-cutover-web-dns.json`. The domain routes in `wrangler.jsonc` declare the intended configuration but are not yet attached. Action-time approval was requested for the dashboard's permanent-deletion confirmation. See [the saved error screenshot](screenshots/2026-11-29-cloudflare-domain-conflict.png).
- `mosaic-income-monitor` is deployed at https://mosaic-income-monitor.mosaic-income-explorer.workers.dev with the half-hourly cron and a real KV namespace. Its authenticated webhook accepted a commissioning incident and recovery, suppressed the duplicate, and rejected an unauthenticated request with HTTP 401. Inbox receipt has not been independently verified. The scheduled `/status` check still reported `NOT_CONFIGURED` at this checkpoint; a successful scheduled run remains an acceptance requirement.
- Email Sending is enabled for the domain and `jason.nees@live.com` is verified. Cloudflare added sending records on `cf-bounce`; the preexisting apex MX, SPF and DMARC records remain present. No mailbox was purchased or recreated.
- The migration remains on the draft PR. Unattended deployment still requires a scoped `CLOUDFLARE_API_TOKEN`; local Wrangler OAuth is not a CI credential. Production schedules must remain disabled until launch acceptance is complete.

The following sections are the reusable launch procedure; do not recreate resources already recorded above.

## Account access and prerequisites

- Confirm Cloudflare login and select the intended **free-plan** account. The local Wrangler session is authenticated at the checkpoint above.
- GitHub CLI access has been verified for `jasonnees` with repository/workflow scopes. The earlier failed check was caused by restricted networking. Keep the migration on a review branch and draft pull request in `jasonnees/mosaic-intelligence-public`; preserve the current deployment until Cloudflare access and launch acceptance are complete.
- Have access to GoDaddy domain/DNS settings. Preserve existing records before changing delegation.
- Use the repository's locked dependencies and review the current test/security evidence. No account secrets belong in Git, browser assets, command arguments, or screenshots.

## Publish the website first

From the project root, after the README's install and validation steps:

```sh
pnpm exec wrangler login
pnpm exec wrangler whoami
python scripts/export_data.py --env-file .env --require-live
python scripts/check_health.py --report test-results/release-health.json
python scripts/security_check.py --output test-results/release-security.json
pnpm exec wrangler deploy
```

Keep the returned permanent URL and version ID as release evidence. `wrangler.jsonc` publishes only `web/`; it does not expose `.env`, the Python engine, test reports, or the monitor's configuration. Do not replace the config's static-assets deployment with an unnecessary paid backend.

Run hosted health and security checks against the returned URL, then exercise the navigation, charts, filters, downloads, historical cases, and both portfolio tools on desktop and mobile. A deployed HTTP 200 is insufficient if an asset or JSON request returns the single-page HTML fallback.

```sh
python scripts/check_health.py --remote-only --require-site --site-url https://YOUR-SITE.workers.dev --report test-results/live-health.json
python scripts/security_check.py --url https://YOUR-SITE.workers.dev --output test-results/live-security.json
pnpm exec playwright install chromium
SITE_URL=https://YOUR-SITE.workers.dev pnpm run test:browser
```

Keep the Playwright HTML/JSON reports and inspect any failure screenshots, traces, console/network diagnostics, or setup logs. Commission a controlled failing test against a local test fixture, verify that evidence is captured, then restore the fixture and obtain a passing run; do not break production to test alerting. Repeat the smoke suite on the final custom domain.

## Connect MosaicIncome.com

1. Add `mosaicincome.com` to Cloudflare using the free plan. Export or record the existing GoDaddy DNS zone, including A/AAAA/CNAME, MX, TXT, SPF/DKIM/DMARC, verification, and other subdomain records.
2. Reconcile Cloudflare's imported records with that record set. Preserve mail and unrelated service records. Review existing DNSSEC delegation before a nameserver change; use the providers' documented transition sequence so the domain does not retain a mismatched DS record.
3. At GoDaddy, change only the domain's nameservers to the two Cloudflare nameservers assigned to this zone. A registrar transfer and GoDaddy hosting purchase are unnecessary.
4. Wait for the zone to become active. In the `mosaic-income` Worker's **Settings → Domains & Routes**, add `mosaicincome.com` as a custom domain. Add `www.mosaicincome.com` if desired and choose a canonical redirect deliberately.
5. Verify HTTPS, both selected hostnames, existing mail/service DNS, and the same health/security checks on the custom domain. Only then change monitor and workflow `SITE_URL` values to that canonical origin.

Provider references: [GoDaddy nameserver changes](https://www.godaddy.com/help/change-my-domain-nameservers-664), [Cloudflare zone setup](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/), and [Worker custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).

## Commission the independent monitor and email

`ops/wrangler.jsonc` defines `mosaic-income-monitor`; it is a separate small Worker with no website deployment or DNS privileges. Its `STATE` namespace is already provisioned in the selected account.

1. In Cloudflare Email Service, verify destination **jason.nees@live.com**. Configure and verify the `mosaicincome.com` sending domain and `alerts@mosaicincome.com` sender as required by the service. This sender does not require purchasing a mailbox. Preserve existing email records; follow the service's actual DNS instructions.
2. For a new account only, create a KV namespace and set its returned ID under binding `STATE`. Reuse the existing namespace in this account:

   ```sh
   pnpm exec wrangler kv namespace create STATE --config ops/wrangler.jsonc
   ```

3. Set `ops/wrangler.jsonc`'s `SITE_URL` to the verified site origin. Retain the fixed destination and sender restrictions in its `EMAIL` binding.
4. Generate a strong token of at least 32 characters using an appropriate secret manager. Enter it interactively; never print or commit it:

   ```sh
   pnpm exec wrangler secret put WEBHOOK_TOKEN --config ops/wrangler.jsonc
   pnpm exec wrangler deploy --config ops/wrangler.jsonc
   ```

5. Record the monitor's permanent URL. Store the same token as the repository secret `MONITOR_WEBHOOK_TOKEN` and its URL as repository variable `MONITOR_URL`.
6. Verify the monitor's `/status` endpoint after its scheduled invocation. Send a commissioning incident and recovery through `scripts/notify_monitor.py` using environment-supplied credentials, then confirm **both** messages arrive at `jason.nees@live.com`. Check deduplication and a changed incident. A successful webhook response does not prove inbox delivery.

For troubleshooting, authenticated `POST /check` runs the same site checks and returns bounded request diagnostics. It does not send email, modify incident state, or update `/status`; only a scheduled execution establishes the heartbeat. Never put the bearer token in a URL or committed command.

The configured cadence is every half hour. The free email path is restricted to the verified destination; it is not a general business mailbox. Confirm current free allowances in the account before activating, without upgrading the plan.

## Activate repository automation

Publish the reviewed source to the intended GitHub repository. Keep its production branch consistent with the workflows' current `main` trigger, or adjust that trigger before activation.

| GitHub setting | Values |
| --- | --- |
| Secrets | `FRED_API_KEY`, `EIA_API_KEY`, optional `BEA_API_KEY`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `MONITOR_WEBHOOK_TOKEN` |
| Variables | `SITE_URL`, `MONITOR_URL`; set `SITE_LIVE=true` only after commissioning |

Scope the deployment token to the intended Cloudflare account and required Worker deployment access. Source-feed secrets belong only in the trusted deployment job. Review the account's GitHub Actions allowance: public standard runners are free; private repositories use the account's included allowance.

Run deployment, health, security, and browser health manually on the default branch, followed by daily automation verification. Download `browser-health-evidence` and confirm desktop/mobile checks actually ran; a skipped smoke job does not commission the browser monitor. Inspect all artifacts, incident lifecycle, and email delivery. Then enable `SITE_LIVE=true` and verify the next scheduled runs. The browser suite runs at 11:29 UTC; the 11:17 UTC auditor checks the previous day's successful browser run. Configured workflow files alone do not establish activation.

## Acceptance and rollback

Go live only with recorded evidence for the permanent deployment URL/version, passing regression/parity tests, hosted integrity/security gates, desktop/mobile Playwright reports and manual interactions, current data timestamps, functioning alerts/recovery, and successful default-branch maintenance runs. Record any retained WARN explicitly, including documented BLS comparison gaps or an unavailable electricity feed; never substitute invented values to make a check green.

Keep the previous Streamlit deployment available during acceptance. Rollback does not require deleting the new source or changing GoDaddy registration.

For an application regression, inspect versions and roll back the static Worker to a verified prior version:

```sh
pnpm exec wrangler deployments list
pnpm exec wrangler rollback VERIFIED_VERSION_ID --message "Restore the verified release after regression"
```

Recheck hosted integrity, headers, and data expiry after rollback. Old data does not become fresh because the code was restored. Monitor rollback uses the same commands with `--config ops/wrangler.jsonc`; do not delete KV incident state or rotate credentials as an ordinary code rollback. If domain routing must be reversed, use the saved DNS record set and verify mail/service continuity.
