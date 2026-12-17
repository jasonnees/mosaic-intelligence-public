# Migration review — November 29, 2026

The native Mosaic Income replacement is live on both production hostnames. [PR #18](https://github.com/jasonnees/mosaic-intelligence-public/pull/18) is merged into `main`; the previous Streamlit source is archived. The deployment credential is installed and the production deployment, security, health, and browser workflows have passed. Jason confirmed receipt of both commissioning emails. Scheduled recovery passed after the monitor repair; all 16 final automation-audit gates passed and recurring GitHub jobs are enabled. See the [launch checkpoint](LAUNCH.md) for the completed commissioning record.

## Evidence

- 155 Python tests passed locally, including 50 mocked automation audit tests.
- 11 Node tests passed, including 220 parity cases against the retained Python portfolio engine.
- All 77 live feeds were retrieved successfully for this snapshot. Known missing CPI comparison observations remain unavailable.
- Local health audit: 23 PASS, 2 WARN, 0 FAIL. Warnings cover documented CPI gaps and unconfigured production verification.
- Static security audit: seven PASS; hosted HTTPS verification remains WARN until deployed. Python and JavaScript advisory scans passed; this is not a claim that no vulnerabilities exist.
- GitHub independently passed regression and security jobs. The first browser run passed 33 checks, failed two historical-selector checks, and skipped the desktop-only exclusion for the mobile menu test. The corrected browser run [46302116590](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46302116590) passes; all 35 applicable checks pass, with the desktop exclusion for the mobile-only menu test skipped.
- Browser CI uses the actual checked-in Content Security Policy and captures desktop/mobile error screenshots, traces, and machine logs. Successful Overview, CPI, and Portfolio views also have labeled review screenshots.

## Saved review screens

Desktop and mobile Overview screenshots are omitted from the current checkout because they showed numeric values from a source now under a [publication hold](MARKET_SOURCE_RIGHTS.md). The historical review finding remains unchanged.

[CPI](screenshots/2026-11-29-cpi-desktop-review.png) · [Mobile portfolio](screenshots/2026-11-29-portfolio-mobile-review.png)

## Saved errors and fixes

| Evidence | Finding | Change / verification |
| --- | --- | --- |
| [CPI source-gap screen](screenshots/2026-11-29-cpi-gap-before.png) | Annual CPI values were unavailable without a prominent explanation of the missing comparison month. | Added a plain explanation and a direct BLS notice link for the October 2026 comparison. Missing values remain missing. |
| [CPI residual legend](screenshots/2026-11-29-cpi-residual-legend-before.png) | The residual legend swatch was green while its bars were gray. | Matched the legend swatch to the actual trace color. [Corrected screen](screenshots/2026-11-29-cpi-desktop-review.png). |
| Desktop historical selector failure (prior screenshot omitted) | Browser test could not resolve the exact historical-period label; it timed out before changing the period. The prior screenshot recorded the screen at that failure, not a rendered error banner. | Added an explicit accessible name to the selector. Both desktop and mobile interactions passed in the corrected CI run. |
| Mobile historical selector failure (prior screenshot omitted) | Same selector-label failure on the mobile viewport. | Same fix; prior failed-run evidence was recorded. Both history screenshots depicted the former daily equity benchmark and are omitted from the current checkout as a precaution; [source review](HISTORICAL_MARKET_SOURCE_RIGHTS.md). |

Original failed browser run: [46300616642](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46300616642). Its complete downloaded artifacts are saved locally under `test-results/ci-46300616642/`; selected PNGs are preserved in Git so they do not depend on the seven-day CI artifact retention.

The initial native browser connection later timed out, so subsequent visual verification uses GitHub's independently executed Chromium suite. No screenshot was fabricated for the browser-control infrastructure timeout. One pandas future-deprecation warning remains in a tested archive fallback; pinned current dependencies pass.

## Commissioning complete

The monitor's unsupported redirect mode was repaired in PR #27. Its deployed diagnostic and subsequent automatic checks pass, a recovery email was submitted, and the normal half-hour cadence is restored. All 16 final automation-audit gates pass. `SITE_LIVE=true` enables recurring data refresh, health, security, browser, and automation checks. The repair passed 155 Python tests and 15 Node tests, plus GitHub security and desktop/mobile preview jobs.

The earlier requested SMS review notification remains unsent; no mobile destination or sending method has been provided. Operational email delivery is confirmed.

The prepared daily checks are deterministic automation. The two scoped maintenance-agent runbooks describe how an AI session should investigate and propose repairs; they do not establish persistent autonomous AI execution.

Review notification was sent by Gmail to the specified operational email address on November 29, 2026. This one-time notification is separate from the production monitor, whose incident and recovery email delivery Jason confirmed during launch commissioning. No SMS was sent.

## CPI tile follow-up

The summary tiles now select the latest finite observed reading separately for each series and show its actual month and comparison period. With the current snapshot, September 2026 annual readings are shown because the October comparison is missing. Charts and CSV downloads retain missing October values; no data are imputed. Regression tests also cover legitimate zero values, fully unavailable histories, and future/invalid observations.

[Updated desktop tiles](screenshots/2026-11-29-cpi-available-desktop.png) · [Updated mobile tiles](screenshots/2026-11-29-cpi-available-mobile.png). CI run [46302857728](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46302857728) passed 37 applicable browser checks, with one intentional desktop exclusion, alongside the regression and security jobs. The Node suite now has 12 passing tests.

## Production-domain acceptance — November 29, 2026

Both production hostnames serve the Cloudflare site over HTTPS. The full production Chromium suite passed 37 checks with one intentional desktop exclusion. The hosted health audit reports 26 PASS, 1 documented CPI-gap WARN, 0 FAIL; all eight security gates pass. Local regressions pass: 155 Python tests and 12 Node tests.

Two production issues were fixed: an edge-injected analytics beacon conflicted with the existing CSP, resolved with `Cache-Control: no-transform`; a large ending-value amount overflowed its mobile card, resolved with card-relative metric typography. The CSP remains intact. Data and asset cache lifetimes remain 300 and 86,400 seconds, with narrower rules explicitly replacing the general cache header.

The production desktop, mobile and beacon-conflict screenshots are omitted from the current checkout because they showed numeric values from a source now under a [publication hold](MARKET_SOURCE_RIGHTS.md). The beacon error was recorded in browser diagnostics; the omitted screenshot showed the rendered page, not a visible error message. [Mobile overflow before fix](screenshots/2026-11-29-mobile-ending-value-overflow.png) remains as separate evidence.


## CPI approximation and history controls — November 29, 2026

The CPI view can include unofficial estimates for the documented October 2025 gap using the [BLS geometric-mean method](https://www.bls.gov/cpi/factsheets/approximating-missing-data.htm). Each missing index requires finite, positive September and November observations from the same series. Original indexes are retained, other gaps remain blank, and calculated rates are labeled in tiles, chart tooltips, tables, and CSV exports. Diamonds identify affected rates and hatching identifies contribution bars using approximated inputs. A checkbox restores the observed-only view; a separate CSV contains both adjacent inputs, the estimated index, method, and source.

The November 29 source snapshot produces October 2026 unadjusted annual estimates of 4.02% headline, 2.81% core, 3.38% shelter, and 20.77% energy. Independent Decimal arithmetic using the raw neighboring indexes matches the exported values within 1e-10 percentage points. The indicator catalog's seasonally adjusted series have separate, labeled estimates; official observations, freshness status, watch rules, and direction are unchanged. The known-source-gap health warning remains non-alerting.

History selections now set explicit chart date ranges for indicator, CPI, and GDP views. Previously, Plotly autoscaling could show the same chart for different requested windows when the available data covered a shorter interval. The CPI contributions caption explains its limited verified-weight coverage. Browser regression cases cover 1-year, 10-year, all-available, and rapid consecutive range changes on desktop and mobile. Table estimate labels appear beside individual values without creating oversized rows.

Local validation: 163 Python tests and 16 Node tests pass. The 39 existing/approximation browser checks pass with one intentional exclusion; all six focused history-range checks pass. CI and hosted verification are recorded in the pull request and deployment evidence.


Release verification: [PR #28](https://github.com/jasonnees/mosaic-intelligence-public/pull/28) merged as `51cf9de6b5cfef0ce5d776e76332c9cc1d0ff4c6`. [Deployment 46312013744](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/46312013744) published version `1748b3f2-61a1-4835-9beb-48eaa4b08989` at 21:26 UTC. Hosted health recorded 26 PASS, one non-alerting official CPI-gap warning, and zero failures; hosted security passed. The final live desktop/mobile suite passed 45 checks with one intentional exclusion. The independent Cloudflare diagnostic passed at 21:27:46 UTC. [Desktop CPI](screenshots/2026-11-29-cpi-approximations-desktop.png) · [Mobile CPI](screenshots/2026-11-29-cpi-approximations-mobile.png).
