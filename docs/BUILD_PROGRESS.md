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

## Matched shipping seasonal coverage — December 13, 2026
Current main before this increment: `17c6188` (PR44); open PRs19–25 and33–34 are dependency updates, not overlapping shipping/calendar changes. Same-target workflow-run health49055670858 executed against https://mosaicincome.com at02:18:53 UTC and passed 29 gates at02:18:56 UTC. Direct desktop inspection during this iteration confirmed populated Overview (13/13 fresh,77/77 feeds) and a visibly drawn S&P 500 history; this is a spot check, not a full desktop/mobile deployed battery.

Replace sparse pooled seasonal days with equally weighted complete seven-calendar-day historical windows ending on the same date in each prior year. Require at least three of the prior five years, publish exact contributing window dates/means and counts, and display coverage such as3/5 in the table. This is an explicit Mosaic adequacy policy for an exploratory screen, not statistical confidence or an IMF threshold. Missing historical dates cannot be filled; February29 has no matching endpoint in non-leap years. Month/year boundary windows remain complete. Insufficient coverage remains not evaluated even when source observations are current.

Synthetic controls pass: Nov25–Dec1 current75/day against only Dec1–4 historical100/day stays unevaluated; three complete prior-year100/day windows yield exactly25% and watch at75/day,24% and no signal at76/day. Two full years plus a partial third remain unevaluated. Full local Python suite:215 passed; GitHub test/security/desktop-mobile checks are required before merge.

Next priority: ECB publication calendar, separate from HTTP retrieval and five-day age safety budget. Independent review of the official [reference-rate publication page](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) and [TARGET holiday calendar](https://www.ecb.europa.eu/ecb/contacts/working-hours/html/index.en.html) confirms around16:00 local working-day publication excluding TARGET closures. Implement Europe/Frankfurt with a clearly labeled Mosaic grace policy (two hours would mean17:00 UTC in December). Dec24/31 are not TARGET closure days. A post-deadline successful retrieval returning Friday-only data can establish an expected release missing; a static snapshot fetched before the deadline cannot establish publisher failure. Keep retrieval, observation, expected publication and signal evaluation separate; test Sunday, Monday before/after deadline, Christmas, Easter, DST and year boundaries. No ECB policy change is included in this shipping increment.

## ECB publication calendar — December 13, 2026
Baseline main `7c934ec` contains PR45's complete seasonal windows and coverage disclosure; no duplicate shipping changes are included. The same-target deployment-follow-up health run [49060111793](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/49060111793) checked https://mosaicincome.com at 03:10:13 UTC and reported 29 PASS at 03:10:17 UTC. This is remote payload/service evidence, separate from browser rendering.

ECB daily reference rates now distinguish source retrieval, observation age, expected publication and signal evaluation. Use Frankfurt local time through the IANA `Europe/Berlin` zone (`Europe/Frankfurt` is not an IANA identifier). The official usual 16:00 publication time receives an explicit two-hour Mosaic grace, making the winter deadline 17:00 UTC and summer deadline 16:00 UTC. This is a monitoring policy, not an ECB service guarantee. Weekends and TARGET closing days (January 1, Good Friday, Easter Monday, May 1, December 25/26) do not require a new fixing. December 24/31 remain publication days when weekdays.

A successful post-deadline retrieval containing an older fixing is `expected_release_missing`; a snapshot retrieved before that deadline is `snapshot_behind`, with publisher availability unknown. Both withhold current currency signals. Browser assessment is recomputed at viewing time. Health records the pre-deadline snapshot assessment without creating a new incident until existing snapshot/retrieval budgets are exceeded; an actual post-deadline old response raises a source warning. Transport failures remain unavailable, future/invalid evidence is rejected, and the five-day observation safety budget remains intact.

Acceptance controls cover Friday December 11 valid on Sunday and before Monday's deadline, Monday missing/new fixings, Christmas, Easter, daylight saving and year boundaries. Source attribution: [ECB reference-rate publication](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html), [TARGET closures](https://www.ecb.europa.eu/ecb/contacts/working-hours/html/index.en.html). Validation and production follow-up are recorded below when completed.

Local validation: 250 Python tests passed (plus 16 subtests), 29 JavaScript tests passed, and 220 existing portfolio parity scenarios were regenerated successfully. An additional independent sweep compared 4,380 Python/JavaScript release-calendar boundaries across 2026–2027, including DST transitions; all agreed. Seven local security policy checks passed; live headers and dependency advisories remain separately covered by deployed/GitHub checks. Read-only independent review verified transport/future/age gates and the currency-only calendar status allowlist. The newly imported browser calendar module is included in remote asset availability checks. Require GitHub test/security and both desktop/mobile preview execution before merge; no manual dispatch.

Direct remote production check at 2026-12-13T04:05:34.283868+00:00 passed all29 gates before deployment, including recomputed ECB publication assessments against the existing Friday snapshot. This confirms payload/source health only. A final malformed/naive timestamp control was added so the health checker cannot infer UTC and disagree with browser invalidation.

## ECB warning continuity and deployment evidence
PR46 merged as `00db231` after 250 Python tests, 29 JavaScript tests, security scans and 65 desktop/mobile preview checks passed (one intentional desktop mobile-navigation exclusion). The three calendar scenarios executed on both viewport projects. Pre-merge direct production Overview and visible S&P 500 plot were verified at approximately 04:10 UTC; this remains a desktop spot check.

Natural push deployment [49065534972](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/49065534972) published version `b61c8b84-ea3c-49ad-b995-70cc76fb5b0b` to both production hostnames at 04:16:10 UTC. Its same-target immediate verification failed at 04:16:16 with 27 PASS and 2 FAIL: manifest digests and catalog/history consistency for CIVPART and DGS2. Native alert delivery was accepted at 04:16:18; no duplicate custom message was sent. Follow-up [49065758571](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/49065758571) actually checked https://mosaicincome.com at 04:16:30 UTC and passed 29 gates at 04:16:33. Later payload health does not retroactively make the deployment job successful or prove rendered recovery.

Post-merge boundary review found that advancing from Monday's deadline to Tuesday's could downgrade an unchanged Friday-only Monday retrieval from known missing to unknown snapshot coverage, falsely clearing the source warning. Preserve an omission established at retrieval until new observations resolve it. Current expected publication metadata and the confirmed missing fixing/date are separate, so a known missing Monday fixing does not claim Tuesday's publisher state is known. Regression controls include unchanged evidence across deadlines, actual observation updates, new unobserved deadlines and the existing five-minute clock tolerance.

Next reliability investigation: capture bounded expected/actual hashes and response date/cache metadata for mismatches, and verify the intended release in post-deploy checks. Complete staged export and serialized deployment do not show a local partial-write race. [Cloudflare documents version skew across separate requests during propagation](https://developers.cloudflare.com/workers/versions-and-deployments/); it is a plausible explanation for the two observed transient mixed-file failures, not a proven cause without per-response evidence. Preserve every integrity gate and the original failed result; a diagnostic second read must not overwrite it.

Direct desktop production inspection after PR46 at approximately 04:18 UTC confirmed populated Overview (13/13 fresh; 77/77 feeds), Macro Watch 10/10 current, all six ECB source rows with separate retrieval/observation/publication fields, and visibly drawn maritime and climate histories. This is an unmocked production spot check; deadline scenarios remain synthetic preview coverage. The warning-continuity increment passes 263 local Python tests plus 16 subtests and 32 JavaScript tests; GitHub security and desktop/mobile execution are required before merge.

Public-source breadth remains behind reliability and quality work. Independently verified next candidate: [BIS euro-area daily policy rate D.XM](https://stats.bis.org/api/v2/data/dataflow/BIS/WS_CBPOL/1.0/D.XM?lastNObservations=400), HTTP 200 at 04:19:38 UTC, 400 observations through December 8 at 2.5 percent per year. The [official topic](https://data.bis.org/topics/CBPOL) lists December 10/17 release dates and mid-week publication of daily reference periods; do not reuse the daily FX freshness policy. Retain the ECB originator and instrument change to the deposit facility on September 18, 2024. [Reuse terms](https://data.bis.org/help/legal) require BIS attribution, no misleading endorsement and no additional charge for inclusion; national-source attribution remains visible. Next increment should be a source registry and bounded parser with units, missing/revised observations, instrument breaks and publication lag tests before adding a dated level/history panel. No production BIS source or new risk threshold is introduced here.

## Bounded integrity failure evidence — December 13, 2026
Baseline main `cbb6430` (PR47) already contains the requested shipping and ECB acceptance controls; independent review reran them successfully. Existing open dependency PRs do not overlap this change. Current deployment [49066394405](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/49066394405) published both documented hostnames at 04:25:59 UTC and its exact-apex remote check passed 29 gates at 04:26:04 UTC. This is payload/service evidence; the separate 04:52 UTC rendered desktop spot and earlier scheduled desktop/mobile battery retain their own scope.

Manifest integrity failures now preserve expected and actual SHA-256, actual byte count and a fixed reason for up to 20 mismatches, with an omitted-detail count. All failed filenames and the original FAIL/alert outcome remain. No retry can replace the original mismatch, and no response body, header or exception text is recorded. These diagnostics can help compare observed files with a release; they do not prove propagation as the cause. Response cache metadata and explicit intended-release comparison remain future work.

Local validation: 269 Python tests plus 16 subtests; 32 JavaScript tests; 220 portfolio parity scenarios regenerated; seven local security policy gates passed (live headers and dependency advisories remain separate). A second agent independently reviewed the diff and passed 29 health tests plus the existing shipping/calendar controls. GitHub test, security and desktop/mobile preview execution are required before merge. Next quality priority remains independent FX comparison-date/value and watch-threshold consistency; breadth expansion stays behind it.

## Independent FX comparison verification — December 13, 2026
Baseline main `dfd7919` (PR48); open dependency PRs do not overlap. Current LAUNCH and workflows were reread. Natural deployment [49070011146](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/49070011146) logged the exact production apex and passed 29 post-deploy health gates at 05:09:33 UTC plus hosted security checks. A separate direct remote check at 06:05:48 UTC passed all 29 gates. These are payload/service checks, not new browser rendering evidence; the prior 05:49 UTC desktop spot and 03:04–03:05 UTC scheduled desktop/mobile battery retain their separate scope.

The health checker now independently reconstructs FX comparison dates and percentage changes from published histories, including the latest eligible denominator and five-day maximum gap. It verifies 30/90-day watch thresholds using unrounded recomputed changes, preserves partial comparisons as unevaluated unless an available horizon triggers, and requires noncurrent sources to remain unevaluated while permitting retained historical comparisons. Malformed or contradictory evidence produces a bounded domain warning without altering source budgets or the core release quorum. A declared denominator before the published history is explicitly reported as unverified; it cannot be independently recalculated. The exporter currently publishes full FX history.

Validation: 285 Python tests plus 38 subtests passed; 32 JavaScript tests passed; 220 portfolio parity scenarios regenerated; seven local security policy checks passed. Regression cases cover denominator selection, five/six-day gaps, modified values and dates, omitted fields, partial horizons, noncurrent sources, truncated history and threshold rounding. GitHub test/security/desktop-mobile checks must pass before merge. No new source, risk threshold, workflow, infrastructure or monitoring episode change. Next priority: release-specific deployment verification and further independent comparison checks before public-source expansion.

## Intended payload verification — December 13, 2026
Baseline main `076fa86` (PR49), current LAUNCH/workflows and open PRs reread; only unrelated dependency PRs remain open. PR49 natural deployment [49075351644](https://github.com/jasonnees/mosaic-intelligence-public/actions/runs/49075351644) published both documented hostnames, version `4bcb0c66-5992-495c-bad4-193ca2d6b9a5`; its exact-apex post-deploy health passed 29 gates at 06:13:28 UTC. The separate operations check at 06:47 UTC passed 29 remote gates and the rendered Overview/Macro Watch desktop spot was populated; these scopes remain separate from the scheduled desktop/mobile battery.

Post-deploy health now accepts `--expected-manifest web/data/manifest.json` and compares the local exported manifest SHA-256 against the same remote manifest bytes consumed by existing checks. A consistent but older release can no longer pass intended-payload verification. Matching identity cannot clear corrupt data or any other failure. Missing or malformed intended input fails closed with bounded diagnostics; no response body or exception text is included. The optional gate is absent from ordinary scheduled health, preserving monitoring thresholds. A match identifies payload bytes, not rendered behavior or Cloudflare version identity; no fixed release marker is introduced.

Validation: 296 Python tests plus 38 subtests, 32 JavaScript tests, 220 regenerated portfolio parity scenarios, and seven local security gates passed. An independent agent reviewed the actual diff with no blocking findings; its isolated interpreter could not run pytest, so execution evidence is from the primary environment. Tests cover a healthy old release, changed inventory at the same timestamp, corrupt data behind a matching manifest, missing remote manifest, invalid local input, required target, omitted-option compatibility and one manifest fetch. GitHub test/security/desktop-mobile checks remain required before merge. No dispatch, infrastructure change, or operations episode mutation is part of this increment.
