# Keeping data available during a source failure

## December 19, 2026

The [production health incident](https://github.com/jasonnees/mosaic-intelligence-public/issues/130) identified two failed trade downloads and four unavailable research series. The 12:31 UTC release reported HTTP 403 for both trade series. The research files recorded generic failures. The 65 tracked indicators succeeded. The 12 remaining catalog entries and eight shipping routes have separate source restrictions.

The scheduled exporter can use the existing server-side credential for the [FRED observations API](https://fred.stlouisfed.org/docs/api/fred/series_observations.html). It selects the route before the request. A refused request does not trigger an attempt through a different endpoint. Only the six series below are eligible for this new path. The source checks run independently of the 65-feed minimum.

| Context | Publisher and series | Last observation verified via API on December 19 | What the local check established |
| --- | --- | --- | --- |
| Corporate valuation | Federal Reserve Board via FRED, [NCBCEPNW](https://fred.stlouisfed.org/series/NCBCEPNW), [NCBCMDPNWMV](https://fred.stlouisfed.org/series/NCBCMDPNWMV), [NCBCMDPMVCE](https://fred.stlouisfed.org/series/NCBCMDPMVCE) | 2026-09-30 | All three passed the shared quarter and ratio checks. Each grid had 324 periods, including gaps. |
| Real broad dollar | Federal Reserve Board via FRED, [RTWEXBGS](https://fred.stlouisfed.org/series/RTWEXBGS) | November 2026 | 251 monthly periods passed validation. |
| Trade | BEA via FRED, [BOPTEXP](https://fred.stlouisfed.org/series/BOPTEXP) and [BOPTIMP](https://fred.stlouisfed.org/series/BOPTIMP) | October 2026 | Both series returned 239 observations and met the two-source requirement after the query start was aligned to the first of the month. |

These checks used a local credential. The deployment environment and subsequent scheduled publications need their own evidence. FRED can revise observations. The date for a monthly observation identifies its reference period.

## What visitors see

When a download fails, the current source keeps its error and empty history. A separate **Earlier readings** panel can show the observation date, original retrieval date, source link, units and value. The panel contributes nothing to the watch, the current trade comparison, the percentile calculation, CSV files or the health result. A trade comparison requires two current readings for the same month. Ordinary missing months within a successful series stay missing.

- Each scheduled export records the final usable point at the end of each eligible series in the catalog's `reading_archive`. Each entry carries the original generation and retrieval times and the SHA-256 of the corresponding release file. No browser request to the publisher is needed.
- If any of the six is missing, the exporter reads the previous production manifest and catalog. It checks the digest, generation, release address, schedule mode, allowed IDs, fields and dates. Carrying an entry across another failed release preserves its original dates. The next successful reading takes precedence.
- The first deployment or a failed read of the prior release can use the [reviewed December 18 archive](../engine/data/reading_archive.json). It contains six observations extracted from the 13:09 UTC public release, with attribution in the table above. A failed prior read may therefore leave an older observation than the most recent successful release. The archive cannot guarantee uninterrupted access to newly published data.
- To reproduce the seed, run `reading_archive.capture` against the retained December 18 release directory and its manifest with the engine directory on the Python path. Release ID `43d8555cf2dd3e62f5829e12f9e4ab679e1f5aabebb7c7cbbdc7f21556c32f27`. The release manifest identifies the files. The archive digest covers the published payload, not the publisher's raw bytes.
- The current site remains in place if the core feed minimum or other required release checks fail. The existing 36-hour expiry still suppresses current assessments. No historical value can satisfy a missing release. For the four late household metrics and the UK equity-size gap, compare publisher coverage before investigating transport. A successful download cannot supply a period the publisher omitted.

## Getting access to the restricted sources

Website display, automated collection, downloadable histories and derived analytics each need a defined scope. Public JSON transmits observations even when the CSV button is disabled. [FRED API terms](https://fred.stlouisfed.org/docs/api/terms_of_use.html) preserve upstream rights. Keep source links available while an intended use remains unverified.

| Priority | Coverage | Next action |
| --- | --- | --- |
| 1 | 15-year and 30-year mortgage rates | [Freddie Mac](https://www.freddiemac.com/terms/linking) permits limited royalty-free automatic PMMS display subject to syndication terms. Confirm a supported feed and the required attribution for unaltered rates and survey date. Use the [content request](https://www.freddiemac.com/terms/content-use) for additional rights. Keep [history and downloads](MORTGAGE_SOURCE_RIGHTS.md) separate. |
| 2 | WTI, Brent and Henry Hub | [EIA's sample](https://www.eia.gov/opendata/petroleum_dashboard.php) covers WTI and Brent. Its example includes a client-side key. Ask [EIA](https://www.eia.gov/contactus.html) about a publisher-hosted display without disclosing credentials, Henry Hub coverage and [licensed data](ENERGY_SOURCE_RIGHTS.md). |
| 3 | Eight IMF PortWatch chokepoints | Request authorization through [IMF permissions](https://www.imf.org/en/about/copyright-and-terms) for the [specific layer, fields and routes](PORTWATCH_SOURCE_RIGHTS.md), initial backfill, bounded updates, revisions, public aggregate counts and seasonal comparisons. Confirm third-party terms. |
| 4 | S&P 500, Dow Jones Industrial Average and national Case-Shiller | Request a combined [S&P DJI license](https://www.spglobal.com/spdji/en/about-us/data-index-licensing/) for delayed daily and monthly display. Specify public history, annual growth, local snapshots and downloads separately. |
| 4 | Nasdaq Composite | Request public end-of-day display, historical coverage and derived changes from [Nasdaq Index Services](https://indexes.nasdaq.com/ContactUs). |
| 4 | VIX | Use [Cboe permissions](https://www.cboe.com/use-of-content) with the proposed screen, traffic, duration, distribution channel and watch calculation. |
| 4 | Investment-grade and high-yield option-adjusted spreads | Ask the [ICE Index team](https://indices.ice.com/html/ICEcontactUs.htm) to specify rights for both end-of-day series, historical retention, derived alerts and downloads. See [credit terms](CREDIT_SOURCE_RIGHTS.md). |

For each source, record the legal entity, permitted delivery route, cost, update limits, attribution, retention, termination conditions and exact permitted fields before changing the hold. A link or an embedded chart contributes no verified observations to the feed minimum. These are proposed requests. No permission was obtained or purchase made in this review.

## Release verification

1. Inspect the scheduled export log for failures and the list of older archive entries. Verify the release against its manifest and check the valuation and dollar freshness results and both trade sources.
2. Inspect Macro Watch and Corporate valuation on desktop and mobile. On an outage the current warning should appear before the historical values. On recovery the archive panels should disappear. A partial or mismatched trade month must never produce a directional headline.
3. Confirm the next independently scheduled refresh. Keep issue reporting active for any missing source. Compare the generated and observation dates with the preceding release to distinguish an unchanged publication from a failed fetch.

## Private Eulerpool companion

For personal research, [the local report generator](../scripts/eulerpool_private.py) reads `EULERPOOL_API_KEY` from the shell. From a checkout with the locked Python requirements installed, run `python scripts/eulerpool_private.py`. The script makes at most 12 read requests to the [Eulerpool macro API](https://eulerpool.com/developers/api/macro), with one short history for each source-only catalog series. It uses a bearer header on a fixed HTTPS origin, declines redirects and stops on authentication failure or quota exhaustion. No API key is needed for public builds.

The report is a dated personal snapshot at `~/Documents/MosaicIncome-private/eulerpool.html`. Keep it private, including on devices where Documents syncs to other accounts. It includes no scripts, raw downloads or background requests. Opening it does not refresh data. Each successful run replaces the report. If an individual source fails, the replacement omits its chart and shows a warning. If all sources fail, the previous dated file stays in place.

Charts use the level of each index, price, yield or spread. Each series may have a different last observation and lookback. Rate and spread changes use basis points. Other changes are percentages over the displayed interval. Missing values remain missing. This file does not affect watch rules or public availability.

Keep the key and private results outside Git, deployment jobs, hosted assets and CI artifacts. API access alone does not establish rights to display or redistribute data. Review the [licensing terms](https://eulerpool.com/financial-data-api/licensing), [plan limits](https://eulerpool.com/financial-data-api/pricing) and upstream rights before any public use.
