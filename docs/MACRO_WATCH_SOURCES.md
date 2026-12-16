# Macro Watch source governance

Macro Watch separates source retrieval, observation freshness, publication timing, and domain readiness. One source failure changes only its own domain. The health checker validates each source against this registry and reports each domain's release quorum independently.

## Registered sources

| Domain | Source and series | Cadence / expected lag | Freshness budget | Quorum | Revision and reuse notes |
| --- | --- | --- | --- | --- | --- |
| Currencies | ECB daily euro reference rates for USD, JPY, GBP, CHF, CNY, AUD, TRY, BRL, ZAR, INR, MXN and KRW; cross-calculated to USD | Working days / 1 day | 5 days | 8 of 12 | ECB publisher terms apply; rates may be revised. Cross rates divide local-currency-per-EUR by same-day USD-per-EUR; broad USD moves can affect many pairs together. |
| Shipping | IMF PortWatch Suez, Panama, Bosporus, Bab el-Mandeb, Malacca, Hormuz, Cape of Good Hope and Taiwan Strait | Daily observations; weekly publication (Tuesday 9 AM ET) / about 7 days | 14 days | 5 of 8 | AIS-derived estimates may be revised; confirm IMF reuse terms. Rerouting screening requires current Suez and Cape seven-day averages ending on the same observation date. The pattern is not proof of causality. |
| Climate | Copernicus Climate Pulse global daily air-temperature anomaly | Daily / about 2 days | 7 days | 1 of 1 | Recent observations can be preliminary or revised; retain attribution. |
| Sovereign debt | U.S. Treasury Debt to the Penny and marketable securities auction results | Business days and several auctions weekly | 5 and 7 days | 1 of 2 sources | U.S. federal debt and auction context only; public Treasury data with attribution. |
| Capital flows | U.S. Treasury TIC total, private and official net foreign inflows | Monthly / about 45 days | 120 days | 1 of 1 | U.S. cross-border portfolio flows; excludes direct investment and can be revised. |
| Trade | BEA balance-of-payments goods and services exports/imports via FRED (`BOPTEXP`, `BOPTIMP`) | Monthly / about 45 days | 120 days | 2 of 2 | U.S. trade only; BEA revisions replace the latest series values and FRED requests citation. |

Publisher pages and machine-readable endpoints:

- ECB: <https://data-api.ecb.europa.eu/service/data/EXR>
- IMF PortWatch: <https://portwatch.imf.org/>; publication cadence and revisions: <https://portwatch.imf.org/pages/faqs> (consulted December 15, 2026)
- Copernicus Climate Pulse: <https://pulse.climate.copernicus.eu/>
- Treasury Debt to the Penny: <https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/debt-to-the-penny/>
- Treasury marketable securities auctions: <https://fiscaldata.treasury.gov/datasets/treasury-securities-auctions-data/>
- Treasury TIC monthly history: <https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/npr_history.txt>
- FRED / BEA exports: <https://fred.stlouisfed.org/series/BOPTEXP>
- FRED / BEA imports: <https://fred.stlouisfed.org/series/BOPTIMP>

The Census International Trade API is a possible next source for partner-level U.S. goods trade. Its data queries now require a Census API key, so this release uses FRED's public BEA series for keyless refreshes. These U.S. debt, flows and trade series expand coverage; they do not represent a complete global sovereign or trade panel.

Mosaic Income is noncommercial. Noncommercial status does not waive publisher terms; PortWatch and ECB attribution and reuse conditions remain part of the source review.

The PortWatch FAQ credits Kpler, the UN Global Platform and IMF PortWatch for the chokepoint observations. The existing machine-readable registry's daily cadence refers to observation frequency, not publication frequency; published records have a separate weekly update schedule. The FAQ does not establish unrestricted redistribution rights.

## Status interpretation

- `current`: the latest observation falls within that source's own freshness budget and the publisher retrieval succeeded.
- `late`: the observation exceeds the budget. A late monthly release is shown as late even when the source is reachable.
- `unavailable`: request or parse failure. No old value is carried forward as current.
- `invalid`: the source reports a future observation or malformed timing.
- Domain `current`: every registered source in the domain is current.
- Domain `partial`: its minimum current-source quorum is met, but at least one registered source is not current.
- Domain `degraded`: some source is current, but the domain's quorum is not met.
- Domain `unavailable`: no source in the domain is current.

These quorums indicate whether a panel has enough current inputs to remain useful. They are not crisis thresholds. Debt, auction yields, bid-to-cover ratios, flows and trade are context series with no alert threshold in this release. Auction metrics vary by security type and term; do not compare unlike offerings as a single stress scale. Revised values replace prior exports; first-published vintage storage and alert calibration remain future work.
