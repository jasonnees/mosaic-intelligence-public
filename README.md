# Mosaic Income Market Risk Explorer

A replacement for the Streamlit Explorer, built as a static website for Jason's own Cloudflare account. The browser runs the interface, charts, and portfolio calculations. Python prepares public-data snapshots in scheduled jobs; there is no always-running Python web server.

The app includes 77 indicators across six risk domains, a first Global Macro Watch for ECB currency reference rates, IMF PortWatch shipping source metadata (acquisition and publication paused), and Copernicus global temperature anomalies, CPI/GDP components, twelve historical macro-evidence cases, seven portfolio stress periods, nine stock/Treasury allocation comparisons, and CSV downloads. It uses the original Mosaic Income wordmark and navy/blue palette. Portfolio inputs remain in the browser. Market History pairs macro evidence with [24 static US equity figures](docs/MARKET_FIGURES.md). The [daily data and reconstructible paths remain withheld](docs/HISTORICAL_MARKET_SOURCE_RIGHTS.md). Household financial stress includes an illustrative first or later adjustable-rate mortgage payment calculation that runs in the browser.

The scheduled export uses the configured FRED API key for three corporate ratios, the real broad dollar index and both trade series. When a refresh fails, [earlier readings](docs/DATA_AVAILABILITY.md) can provide dated context. They cannot satisfy a freshness check or contribute to current comparisons.

## Current state

The website is live at https://mosaicincome.com and https://www.mosaicincome.com on Cloudflare. Current coverage, source holds, warnings and verification outcomes are reported by the site health view and GitHub maintenance workflows; historical commissioning success does not establish current source availability. `SITE_LIVE=true` enables recurring GitHub jobs. See [launch steps](docs/LAUNCH.md) for the commissioning record.

## Run and validate

Use Python 3.11, Node 24, and pnpm 11.25.0. From this directory:

```sh
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-lock.txt
pnpm install --frozen-lockfile
python -m pytest -q
python scripts/build_parity_fixtures.py
node --test tests/*.test.mjs
python scripts/preview.py
```

Open `http://127.0.0.1:4173`. The checked-in snapshot supports a local preview; its current-condition assessment expires after 36 hours. Historical tools continue to use their dated, verified snapshots.

With that server running, use a second terminal for desktop/mobile Chromium smoke checks:

```sh
pnpm exec playwright install chromium
pnpm run test:browser
```

For the deployed site, set `SITE_URL` to its HTTPS origin before running the suite. Failure screenshots and traces appear under `test-results/browser/`; the HTML report is `playwright-report/index.html`. Setup failures produce logs rather than a fabricated screenshot.

To refresh public feeds, configure `FRED_API_KEY`, `EIA_API_KEY`, and optionally `BEA_API_KEY` in a local ignored `.env` file or environment:

```sh
python scripts/export_data.py --env-file .env --require-live
python scripts/check_health.py --report test-results/health.json
python scripts/security_check.py --output test-results/security.json
```

The Global Macro Watch also retrieves ECB reference rates and Copernicus Climate Pulse daily global temperature anomalies without API keys. The eight IMF PortWatch chokepoint feeds remain metadata-only and unavailable pending verified permission for automated acquisition; see [PortWatch acquisition and publication hold](docs/PORTWATCH_SOURCE_RIGHTS.md). It publishes each source's retrieval time, latest observation, freshness budget, and failure status beside exploratory watch signals. Delayed or unavailable sources are not treated as current; these signals are descriptive screens, not crisis probabilities or local insurance-loss estimates. U.S. Treasury TIC Table 5 adds recent month-end foreign Treasury holdings by reported jurisdiction, total holdings and the foreign-official subset (billions of dollars). Table 5 is a rolling history, generally 13 months; it is not a long historical archive. The holdings freshness budget is 85 days from month-end (roughly 45-day release lag plus buffer for the next monthly release). A malformed or incomplete table is withheld; a late table remains historical only. Custody can obscure actual ownership, position changes are not net transactions, and the holdings source cannot substitute for the distinct TIC net-flow source in the capital-flow quorum.

The exporter stages a complete snapshot before replacing `web/data`. It rejects a required-live release below 65 verified feeds. Missing data remains unavailable; known source gaps are recorded separately. Local health/security reports show that production is unverified until a live URL is supplied. Do not deploy merely because the shell command returned zero: inspect WARN results too.

## Structure

| Location | Purpose |
| --- | --- |
| `web/` | Publishable static HTML, CSS, JavaScript, charts, branding, and public data |
| `engine/` | Retained Python data transformations, assessments, and historical calculations |
| `scripts/export_data.py` | Credentialed public-data refresh; credentials never enter browser assets |
| `web/js/model.js` | Browser portfolio calculations, expiry logic, and CSV formatting |
| `tests/` | Calculation, parity, data-quality, alert, security, and automation regression tests |
| `tests/browser/`, `playwright.config.mjs` | Desktop/mobile rendering, interaction, and browser error checks |
| `wrangler.jsonc` | Main static website deployment |
| `ops/` | Separate Cloudflare monitor, incident state, and fixed-recipient alerts |
| `.github/workflows/` | Refresh/deployment, health, security, tests, and daily verification |

## Operations

| Routine | Configured cadence, after activation |
| --- | --- |
| Data refresh and deployment | 06:25 and 18:25 UTC daily |
| Independent Cloudflare monitor | At minutes 17 and 47 every hour |
| Full published-data health audit | Hourly at minute 17 and after production deployment completion |
| Security policy and dependency scans | 09:43 UTC daily, plus configured change events |
| Verification that maintenance actually succeeded | 11:17 UTC daily, gated by `SITE_LIVE=true` |
| Desktop/mobile browser health and error evidence | 11:29 UTC daily |

All GitHub schedules above require `SITE_LIVE=true`; manual commissioning runs are available before activation. The independent Cloudflare schedule requires deploying and commissioning its Worker.

Direct notification recipient: **jason.nees@live.com**. The optional `alerts@mosaicincome.com` sender is a verified sending identity, not a hosted inbox. No `jason@mosaicincome.com` mailbox is required or planned.

Read [data health](docs/HEALTH.md), [security](docs/SECURITY.md), [automation verification](docs/AUTOMATIONS.md), and [maintenance agent responsibilities](docs/MAINTENANCE-AGENTS.md). Scheduled scripts are deterministic checks; persistent AI agents have not been activated by these files.

The design targets Cloudflare's free static hosting and low-volume monitoring allowances. Domain renewal remains a GoDaddy expense. Free-plan limits and GitHub account allowances still apply; do not enable paid upgrades to complete this setup without a separate decision.
