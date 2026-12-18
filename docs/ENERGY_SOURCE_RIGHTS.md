# Energy spot-price publication holds (2026-12-17)

Three existing daily FRED series are held pending verification of downstream
public redistribution rights. The series remain visible as metadata in the
77-indicator inventory, with their original units and definitions. No observation,
retrieval timestamp, direction, watch result, estimate, chart, history download,
or inferred substitute is published. This is a conservative publication decision,
not a finding about any particular contract or legal liability.

| Series | Evidence reviewed | Decision |
|---|---|---|
| [DCOILWTICO](https://fred.stlouisfed.org/series/DCOILWTICO), WTI spot | EIA's [STEO crude oil price methodology, section 2](https://www.eia.gov/analysis/handbook/pdf/STEO_Crude_Oil_Price.pdf) identifies historical daily WTI and Brent spot prices purchased from Refinitiv (Thomson Reuters) and published with permission. The FRED series carries a Public Domain: Citation Requested label. | Conflicting source-rights evidence; hold pending verified downstream permission. |
| [DCOILBRENTEU](https://fred.stlouisfed.org/series/DCOILBRENTEU), Brent spot | Same EIA historical spot-price methodology. The FRED series carries a Public Domain: Citation Requested label. | Hold, same unresolved downstream rights. |
| [DHHNGSP](https://fred.stlouisfed.org/series/DHHNGSP), Henry Hub spot | EIA's [natural gas price source definitions](https://www.eia.gov/dnav/ng/TblDefs/ng_pri_fut_tbldef2.asp), linked from FRED, identify Refinitiv/LSEG as the spot-price source. The FRED series carries a Public Domain: Citation Requested label. | Hold, same unresolved downstream rights. |

The [EIA copyright and reuse policy](https://www.eia.gov/about/copyrights_reuse.php)
distinguishes reusable government material from protected third-party licensed
materials. EIA's permission to publish does not document permission for Mosaic
Income's redistribution. Neither the FRED label nor personal/noncommercial access
resolves this conflict. No vendor contract or downstream grant was found in the
repository; no claim is made about unreviewed agreement terms. Obtain written
clarification from the source owner before lifting these holds, with independent
verification and release gates.

This correction concerns only the named spot prices. Independently sourced EIA
retail gasoline survey ([GASREGW methodology](https://www.eia.gov/petroleum/gasdiesel/gas_proc-methods.php)),
EIA residential electricity survey ([EIA electricity survey documentation](https://www.eia.gov/electricity/data.php)),
and commercial crude inventory statistics are not substitutes for these benchmarks
and remain separate sources, subject to their own source and rights evidence.
Metadata is classified as third-party for the spot-price rows because the upstream
source is a private provider notwithstanding dissemination by EIA and FRED.

Together with the [credit](CREDIT_SOURCE_RIGHTS.md) and [equity/housing](MARKET_SOURCE_RIGHTS.md)
holds and the separate [VIX hold](VOLATILITY_SOURCE_RIGHTS.md), ten of 77 series were initially held. The subsequent [PMMS review](MORTGAGE_SOURCE_RIGHTS.md) adds two more holds. The live quorum stays **65 of 77**; at most 65
are eligible for live-feed success. The UI and Data Health retain the unavailable
coverage and distinguish this rights-evidence conflict from the existing six
approval-based holds. A partial inflation domain is not an all-clear signal.

The exporter skips these IDs before source service retrieval, assessment or
transformation. The browser also rejects values and their history requests from
obsolete catalogs. The existing deterministic metadata-only sanitizer is replayed
on the checked-in static bundle without calling any source:

```sh
python scripts/sanitize_credit_rights.py
```

The sanitizer preserves generation, inventory and unrelated bytes while replacing
held catalog rows and canonical/addressed histories and recomputing manifest
hashes/live-feed count. Health validates the exact metadata rows and empty histories
even when hashes are recomputed, and rejects unmanifested held histories locally.
The independent audits found no direct references in portfolio, macro, research
context, archived market/vintage data or tracked review screenshots requiring a
separate deletion in this correction. Do not include old values in test fixtures,
checkpoint patches or reports. Historical Git objects, prior deployments and
client/external caches have **not** been erased; verify the active release separately.

## Weekly U.S. regular gasoline comparison

On December 17, 2026 we checked the
[EIA retail survey methodology](https://www.eia.gov/petroleum/gasdiesel/gas_proc-methods.php),
[reuse terms](https://www.eia.gov/about/copyrights_reuse.php) and
[FRED GASREGW series notes](https://fred.stlouisfed.org/series/GASREGW).
EIA estimates the national volume-weighted regular gasoline price, including
taxes, from its Monday retail survey. FRED distributes the weekly data in
dollars per gallon and requests attribution. Mosaic uses only this existing
series. The comparison introduces no new feed, proprietary spot price or
replacement for a held observation.

The Inflation risk page compares the latest verified survey with the mean and
range of five earlier Mondays. Mosaic applies the same fixed week offsets as
its [crude inventory exhibit](COMMODITY_INVENTORY.md), 52, 104, 157, 209 and
261 weeks, to put the surveys at similar times of year. This is a Mosaic
calculation. All prices are nominal and the comparison provides no estimate
of future prices or household spending. The gap in cents uses the unrounded
mean. The History selector changes the indicator chart without changing the
five reference dates.

The series must match the catalog, its generation, price and latest survey
date. Missing reference dates or prices, a stale observation, an expired
release, or a reference before EIA changed survey methods on May 14, 2018
withhold the comparison. No nearby weeks are substituted.
