# U.S. high-quality corporate vs Treasury modeled spot spread (frozen research exhibit)

## Qualified source, scope and vintage

December 16, 2026 source qualification: U.S. Department of the Treasury [Corporate Bond Yield Curve Papers and Data](https://home.treasury.gov/data/treasury-coupon-issues-and-corporate-bond-yield-curve/corporate-bond-yield-curve/) and [Treasury Coupon Issues](https://home.treasury.gov/data/treasury-coupon-issues-and-corporate-bond-yield-curves/treasury-coupon-issues) expressly offer downloads of Treasury-produced model estimates for pensions and research. These are government-produced aggregate modeled rates, not commercial raw security quotes; no restriction identified on those published government model outputs, and the underlying proprietary inputs/workbooks are not republished here. Attribute Treasury and the [XRM methodology (Girola, Nov 2024)](https://home.treasury.gov/system/files/226/The-XRM-Yield-Curve-Methodology.pdf). The exact official links were checked using HTTPS without redirects, no credentials or paid sources. The same public source definitions are used for both curves.

| Publisher file | Response | Retrieved (UTC) | SHA-256 | Source coverage |
|---|---|---|---|---|
| [HQM end-of-month spot rates](https://home.treasury.gov/system/files/226/hqmeom_24_28.xls) | HTTP 200, application/vnd.ms-excel, 73,216 bytes | 2026-12-17T01:45:11.978877Z | b87130e49820b895742d21767f9771799c631cc4e92e4504ac5159a564385a01 | Jan 2024–Nov 2026 (35 reported months) |
| [TNC end-of-month spot rates](https://home.treasury.gov/system/files/226/tnceom_23_27.xlsx) | HTTP 200, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, 45,419 bytes | 2026-12-17T01:45:11.919526Z | a0026be23ada7969260119ff8429224bd80ff2dd87bd5c3c456fc252f2df9031 | Jan 2023–Nov 2026 (47 reported months) |

Retrieval is not the observation period or the precise publication date. The workbooks identify an end-of-month rate for each calendar month but not the trading-session date; do not invent a daily observation date or publication timestamp. Treasury publishes the estimates monthly. XRM methodology §3 describes the HQM blend of A, AA and AAA U.S. corporate bonds, nominal Treasury TNC notes and bonds, and the February 2024 HQM method/model and end-call eligibility change; §4 outlines the bond eligibility and exclusion of maturities greater than 30 years. The methodology describes spot-rate calculations with semiannual compounding (§13, p. 69). These are estimated zero-coupon spot yields, not actual traded zero-coupon quotes, CMT/par yields, effective investment returns, a default probability, high-yield spread, broad IG index or an option-adjusted spread. The spread can incorporate differences in liquidity, credit and other pricing influences.

## Frozen comparative method

Use the two exact published spot-rate workbooks on the common months from March 2024 onward (conservatively excluding February 2024 and earlier from the comparison due to HQM model/eligibility change). Select 5, 10, 20 and 30-year maturities, avoiding >30-year extrapolation. The source headings are the same "End of Month Spot Rates, Percent"; subtract HQM percent yield minus TNC percent yield in basis points (two-decimal percentages convert exactly to integer basis points). Require every one of the 33 common calendar months from March 2024 through November 2026; no skipped dates, imputation, alternate tenors or mixed frequencies. Latest November 2026 is compared with the 32 prior completed matched months through October 2026. Use median and midpoint historical rank (100 × (count below + 0.5 × count equal) / 32); this is a short post-methodology-change sample, not a long-run distribution.

| Maturity | HQM (%) | TNC (%) | Spread (bp) | Prior median (bp) | Percentile |
|---|---:|---:|---:|---:|---:|
| 5 years | 5.43 | 4.77 | 66 | 55 | 96.875 |
| 10 years | 5.88 | 4.93 | 95 | 83 | 81.25 |
| 20 years | 6.35 | 5.54 | 81 | 78 | 68.75 |
| 30 years | 6.75 | 5.39 | 136 | 100.5 | 98.4375 |

The UI always labels this dated vintage as frozen/not automatically refreshed, displays exact source month and coverage, and does not change the sample with the history dropdown. It does not use or republish any ICE or Moody's proprietary OAS or yield figures. It is neither a substitution for those series nor a production health or watch signal. No new scheduled source, registry, health gates, dependency, or export change is made in this slice. Future monthly automation requires a separately qualified strict XLS/XLSX parser, supply-chain/dependency review, source governance, freshness and missingness tests, and normal CI.

To audit, retain the two publisher workbooks separately outside the repository; then use the research-only script with an isolated environment containing xlrd and openpyxl (not added to deployment dependencies):

```sh
python scripts/audit_hqm_tnc_spread.py /path/to/hqmeom_24_28.xls /path/to/tnceom_23_27.xlsx
```

The script pins exact bytes and title/unit/year/month/row schema, requires matched complete months and outputs integer latest rates and spreads for comparison against the frozen JS exhibit. Source updates require requalification and a separately reviewed patch.

## Verification and source restrictions

- FRED source notes for [ICE US Corporate OAS](https://fred.stlouisfed.org/series/BAMLC0A0CM) and [ICE US High Yield OAS](https://fred.stlouisfed.org/series/BAMLH0A0HYM2) explicitly restrict reproduction and third-party distribution absent prior written permission; three-year FRED lookback starting April 2026. Both series are already publication-held in Mosaic Income under the existing rights correction; no redistribution authorization has been verified, and this exhibit neither restores their publication nor substitutes for them.
- Federal Reserve Board [GZ spread/EBP research data](https://www.federalreserve.gov/econres/notes/feds-notes/updating-the-recession-risk-and-the-excess-bond-premium-20161006.html) is separately published monthly, subject to revisions, possible delays and method changes; commercial bond characteristics provider changed in September 2026. Its exact [linked CSV](https://www.federalreserve.gov/econres/notes/feds-notes/ebp_csv.csv) returned HTTP 406 on first direct request, then 403 with standard Accept header at Dec 16 19:44:44 CST. No verified bytes; no implementation/alternate substitute or inference that the publisher was offline.
- `node --test tests/hqm-tnc-spread.test.mjs` tests full benchmark results, exact provenance, fixed period, invalid rows/missingness, midpoint ties; browser fixture tests dates, scope, all values, focusable scroll, history dropdown invariance and mobile fit, including expanded methodology.
