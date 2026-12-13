# Mosaic Income engineering progress

Priority order: reliability, data quality, then macro breadth and depth.
Public-source expansion does not authorize account or infrastructure permission changes.

## Completed changes
- PR37: one bounded retry for transient Macro Watch request failures; separate source availability warnings.
- PR38: source retrieval recency and contradictory error checks.
- PR39: seven complete calendar dates for shipping/climate averages; matching trailing climate baseline windows.
- PR40: bounded FX denominator gaps and published comparison dates.

Code/preview checks, production payload checks, rendered production checks and scheduled monitoring are separate evidence scopes. A merged PR or passing preview does not establish production recovery.

- PR41: partial currency comparisons cannot clear a watch; valid triggered horizons still flag it. Negative shipping transit counts are excluded; zero remains valid.

## Completed integrity increment
- PR42: independent Macro Watch consistency checks validate complete watch inventory, source mapping/status, unique ascending nonfuture finite histories, and matching source/history/card dates and values.
- Shipping/climate displayed means must match seven complete calendar dates. Degraded or incomplete windows remain unevaluated with null displayed means.
- Semantic issues raise a domain warning without changing the core feed quorum or blocking unrelated deployment. Historical seasonal baselines are not recomputed from truncated published histories.

## Next reliability and quality increments
1. Extend comparison integrity to FX denominators and evaluation rules.
2. Publish shipping seasonal baseline years/sample counts; make insufficient seasonal coverage explicit.
3. Show comparison coverage and preliminary climate status in the UI.
4. Build a publisher/source registry including dataset identifier, units, attribution, rights evidence, observation cadence, publication cadence/lag, revisions and known breaks.

## Expansion research
BIS central-bank policy rates are a candidate next domain, not sovereign bond yields. Verify exact API series, current observations, publication lag, instrument conventions and reuse terms before shipping. Do not equate free API access with redistribution permission. Do not copy ECB daily FX freshness budgets to a weekly publisher.

## Overnight operating boundary
Autonomous engineering authorized through December 13, 2026 at 06:00 America/Chicago. Push and merge only after appropriate local and GitHub test/security/desktop-mobile validation. No manual workflow dispatch, infrastructure scripts, credential/permission changes or changes to other watches. Use the 06:00 run for a final evidence-based summary.


## Verification baseline for this iteration
- Main before changes: PR41, `e6e23731153886e48eaaad1d7baaf887e41fc7e1`.
- Push deployment [49051690057](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/49051690057) published both production hostnames at 2026-12-13 01:35:15 UTC; same-target remote health at 01:35:19 UTC recorded 28 PASS, 0 WARN, 0 FAIL.
- Pre-change production Macro Watch snapshot generated 01:35:04 UTC passed the initial independent consistency check at 02:00:54 UTC. This is payload evidence only.
- The prior direct desktop Overview/Macro Watch spot check at approximately 01:48 UTC remains separate from deployed desktop/mobile scheduled battery evidence; this change does not alter the UI or establish a new browser verification.


## Climate chart repair
Production desktop inspection at approximately 2026-12-13 02:04 UTC confirmed populated Overview and currency/maritime plots, but no climate plot despite a populated climate signal. The exporter publishes `series.climate` as an array; the UI and its old fixture incorrectly expected an object keyed by indicator ID. Read the array, correct the browser fixture and verify exact plotted dates/values on both viewport projects.

PR42 merged as `b57bd46a9017d9c86958be07dcc5f74c0e138df8` after GitHub Python (210 tests), security policy/dependency scans and preview (47 passed, one intentional desktop navigation skip) succeeded. Full independent remote data health at 02:01:49 UTC passed 29 gates. These payload checks do not establish climate chart rendering.

Local climate browser execution is unavailable: Chromium is not installed and the official pinned download returned HTTP 403. JavaScript syntax checks pass; require GitHub desktop/mobile preview execution before merge, followed by a direct production climate plot check after natural deployment.


## Evaluation display repair and production follow-up
- PR43 merged as `164b2c50ab293aa3a2601a05e25a534062df929a` after 210 Python tests, all security scans and 47 desktop/mobile preview checks passed (one intentional desktop-only exclusion).
- Natural deployment [49054834271](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/49054834271) published both hostnames at 02:11:18 UTC, version `5a92b455-c232-4c1c-90e1-155a887f629e`. Its immediate remote check failed manifest/history consistency for DGS30; native alert delivery was accepted at 02:11:25 UTC. Follow-up health [49055038377](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/49055038377) actually checked the same target and passed all 29 gates at 02:11:40 UTC. This does not retroactively make the deployment job successful. No duplicate custom email was sent.
- Direct desktop browser after the deployment confirmed the restored climate panel and visibly drawn anomaly history at approximately 02:13 UTC. This is a production spot check, separate from the preview matrix and scheduled deployed battery.
- A further UI review found current-source `not evaluated` values coerced into `no signal`. Preserve explicit valid evaluations only; partial, unknown, omitted and stale states stay `not evaluated`. Six browser cases exercise both viewport projects.

## Next investigations
- Investigate brief post-publication manifest/history disagreement without weakening integrity gates; a later healthy snapshot alone does not identify the root cause.
- Shipping seasonal comparison currently permits four pooled daily points from one year and clips month boundaries. Replace pooled sparse samples with explicit annual complete seven-day windows, disclose years/sample coverage and leap-day mappings, and retain insufficient coverage as unevaluated. Review actual source coverage before selecting and labeling the minimum comparison policy.
