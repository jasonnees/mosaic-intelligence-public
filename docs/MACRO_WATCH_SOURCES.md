# Macro Watch source governance

Macro Watch separates source retrieval, observation freshness, publication timing, and domain readiness. One source failure changes only its own domain. The health checker validates each source against this registry and reports each domain's release quorum independently.

## Registered sources

| Domain | Source and series | Cadence / expected lag | Freshness budget | Quorum | Revision and reuse notes |
| --- | --- | --- | --- | --- | --- |
| Currencies | ECB daily euro reference rates for USD, JPY, GBP, CHF, CNY, AUD, TRY, BRL, ZAR, INR, MXN and KRW; cross-calculated to USD | Working days / 1 day | 5 days | 8 of 12 | ECB publisher terms apply; rates may be revised. Cross rates divide local-currency-per-EUR by same-day USD-per-EUR; broad USD moves can affect many pairs together. |
| Shipping | IMF PortWatch Suez, Panama, Bosporus, Bab el-Mandeb, Malacca, Hormuz, Cape of Good Hope and Taiwan Strait | Daily / about 7 days | 14 days | 5 of 8 | Acquisition and publication held pending verified permission for automated acquisition; no observations or signals. See [PortWatch source rights](PORTWATCH_SOURCE_RIGHTS.md). |
| Climate | Copernicus Climate Pulse global daily air-temperature anomaly | Daily / about 2 days | 7 days | 1 of 1 | Recent observations can be preliminary or revised; retain attribution. |
| Sovereign debt | U.S. Treasury Debt to the Penny and marketable securities auction results | Business days and several auctions weekly | 5 and 7 days | 1 of 2 sources | U.S. federal debt and auction context only; public Treasury data with attribution. |
| Capital flows | U.S. Treasury TIC total, private and official net foreign inflows | Monthly / about 45 days | 120 days | 1 of 1 | U.S. cross-border portfolio flows; excludes direct investment and can be revised. |
| Trade | BEA balance-of-payments goods and services exports/imports via FRED (`BOPTEXP`, `BOPTIMP`) | Monthly / about 45 days | 120 days | 2 of 2 | U.S. trade only; BEA revisions replace the latest series values and FRED requests citation. |

Publisher pages and machine-readable endpoints:

- ECB: <https://data-api.ecb.europa.eu/service/data/EXR> — requests only the exact approved EXR series and validates CSV identity, units, dates and unique observations. Transient timeouts, ordinary connection failures or HTTP 502/503/504 have at most three attempts, with 1/3-second backoff and 25/55/55-second read timeouts. Redirects, TLS/proxy failures, auth/rate limits, invalid or empty data are not retried or substituted. Freshness and same-day USD denominator rules are unchanged.
- IMF PortWatch: <https://portwatch.imf.org/> — acquisition and publication paused; the [exact dataset, authorization review, attribution and hold](PORTWATCH_SOURCE_RIGHTS.md) describe the scope.
- Copernicus Climate Pulse: <https://pulse.climate.copernicus.eu/>
- Treasury Debt to the Penny: <https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/debt-to-the-penny/>
- Treasury marketable securities auctions: <https://fiscaldata.treasury.gov/datasets/treasury-securities-auctions-data/>
- Treasury TIC monthly history: <https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/npr_history.txt>
- FRED / BEA exports: <https://fred.stlouisfed.org/series/BOPTEXP>
- FRED / BEA imports: <https://fred.stlouisfed.org/series/BOPTIMP>

Configured exports request the two BEA series through the [FRED observations API](https://api.stlouisfed.org/fred/series/observations) using the existing server-side `FRED_API_KEY`. Each request uses the release date in Chicago for the vintage and the end of the observation window. The start is the first day of the same calendar month 20 years earlier. FRED dates trade observations on the first of the month, including the opening month of a query. Keyless runs still request the public FRED graph CSV. The source note identifies the selected route. A failed request or invalid response leaves that series unavailable without switching routes. Offline previews make no trade requests.

Both routes retain monthly observations in millions of current dollars, seasonally adjusted. Missing values stay absent. Duplicate months, malformed rows, invalid values and dates outside the requested range invalidate the series. Trade requires two current sources and the balance requires matching months. This covers aggregate U.S. trade only. The Census International Trade API remains a possible separate source for partner-level U.S. goods trade.

Mosaic Income is noncommercial. Noncommercial status does not waive publisher terms. PortWatch is on an explicit acquisition and publication hold; ECB attribution and reuse conditions remain part of the source review.

## ECB retrieval diagnostics

Each currency source row in a new scheduled export includes an additive `ecb_receipt`. Its `latest_raw_observation` is the last date with a usable parser-accepted, nonmissing ECB observation before USD normalization; `latest_usd_raw_observation` is the analogous date from this generation's USD response. `latest_paired_observation` is the last date after the existing same-day intersection (USD itself is inverted). Null means no usable observation for that stage. Existing `latest_observation` and watch calculations still use the same normalized series. These dates distinguish a missing usable individual observation from the loss of a same-day USD match; the paired calendar status is not a finding that the individual currency publisher failed.

`accepted_response` is null when no response passed the existing transport/CSV checks. Otherwise it contains the attempt (1–3) and three optional HTTP fields only: `http_date_utc`, `http_last_modified_utc` (canonical UTC timestamps parsed from IMF-fixdate) and `http_age_seconds` (bounded nonnegative integer). Absent or malformed headers are null, not zero or guessed. A validated CSV can still contain no usable rates. These provider/intermediary-reported metadata fields are not evidence of origin availability, exact publication time or a caching explanation. No raw headers, URLs with parameters, response text, rate values, cookies, authentication data or error details are included in the receipt. The existing `remote.macro_watch.sources` health detail includes only independently sanitized optional `ecb_receipts` when present. Older exports without the new assessment metadata retain their existing gate and alert behavior. Header diagnostics never decide source status or freshness. No additional requests are made to collect this information; existing retry limits and failure behavior remain unchanged.

In a new scheduled export, each currency source also records `ecb_assessed_at`: one local UTC clock read after all currency acquisitions complete. The shared `generated` timestamp remains the release identifier, not the assessment clock. Existing publication deadlines, observation-age budgets and watch thresholds are unchanged. The independent health checker validates the assessment/retrieval/generation ordering, current-source status at the recorded assessment, and the accepted raw/paired-date lineage against the retained USD date history; it then re-assesses publication coverage at monitoring time using the same existing rules. Malformed or partially omitted new acquisition evidence produces a source warning. The assessment timestamp and successful retrieval do not establish publisher publication time or cache causation. For a fixing absent from the paired snapshot, the raw and USD dates show which usable observation or intersection is lacking; they do not imply the upstream publisher omitted it. The individual source retrieval and the USD source row’s retrieval time are recorded separately. In particular, a new individual raw observation fetched after the deadline may lack a same-day match with an older pre-deadline USD receipt: `expected_release_missing` describes the absent paired observation, not a proven publisher omission. Conversely a pre-deadline individual receipt remains `snapshot_behind`. Replacing individual receipt time with the earlier of both times would suppress some existing paired-coverage warnings and is not used. Neither state qualifies a current pair or watch. No additional provider request or alternate source is introduced.

## Status interpretation

- `current`: the latest observation falls within that source's own freshness budget and the publisher retrieval succeeded.
- `late`: the observation exceeds the budget. A late monthly release is shown as late even when the source is reachable.
- `unavailable`: request or parse failure, or an explicit source acquisition/publication hold. No old value is carried forward as current; a rights hold has no retrieval timestamp.
- `invalid`: the source reports a future observation or malformed timing.
- Domain `current`: every registered source in the domain is current.
- Domain `partial`: its minimum current-source quorum is met, but at least one registered source is not current.
- Domain `degraded`: some source is current, but the domain's quorum is not met.
- Domain `unavailable`: no source in the domain is current.

These quorums indicate whether a panel has enough current inputs to remain useful. They are not crisis thresholds. Debt, auction yields, bid-to-cover ratios, flows and trade are context series with no alert threshold in this release. Auction metrics vary by security type and term; do not compare unlike offerings as a single stress scale. Revised values replace prior exports; first-published vintage storage and alert calibration remain future work.
