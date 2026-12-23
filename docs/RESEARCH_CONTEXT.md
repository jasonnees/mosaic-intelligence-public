# Household financial stress, sovereign debt and capture vintages

Built against main 4a73553, 2026-12-15. This is context, not a calibrated warning or lending forecast. The source panels have independent freshness and never satisfy existing macro domain quorums or the 77-indicator live-feed minimum.

## 1. Household financial stress (issue #89)
- FHFA [NMDB national aggregate statistics](https://www.fhfa.gov/data/nmdb), national/census-area quarterly ZIPs, national USA / All Mortgages rows only. Publisher [technical dictionary](https://www.fhfa.gov/document/d/nmdb/nmdb-aggregate-statistics-data-dictionary-technical-notes-2026q1.pdf) distinguishes VALUE1 (loan counts) and VALUE2 (unpaid principal balances for active mortgages; origination loan amount for new mortgages). Suppressed or missing components stay null. Count-weighted ARM share sums the two disjoint ARM age cohorts, not fixed terms. Coupon below 4% sums origination rate bands; it is not the current adjusted rate. Rounded published inputs can produce small rounding differences.
- Verified source files on Dec 15: outstanding through 2026Q2, 4.3% outstanding ARM loan share and 7.8% balance share; under-4% origination coupon share 49.1%; 51,426 thousand loans. New originations through 2025Q4, 7.3% ARM share, 42.2% refinance share. These older originations are late under the operational 210-day quarter-end budget; the expected release date is not inferred from the publisher's general update date.
- CFPB [mortgage performance trends, national row](https://www.consumerfinance.gov/data-research/mortgage-performance-trends/download-the-data/). Latest publisher link for each delinquency band, nationally representative sample of closed-end, first-lien residential mortgages. No geographic averaging. On Dec 15 the published file ends March 2026: 1.8% 30–89-day delinquency and 1.1% 90+; both late under the 180-day reference-period budget. No source release timestamp is invented; file retrieval timestamp/digest and reference dates are distinct.
- Follow-up source recheck on Dec 15, 2026: FHFA's dataset listing reports the September 30, 2026 release still covering new originations only through 2025Q4; CFPB's November 2026 release still ends March 2026. The warning reflects reference-period age, not an ingestion outage. Do not extend the budgets or substitute another series. The separately published FHFA [quarterly performance archive](https://www.fhfa.gov/document/d/nmdb/nmdb-mortgage-performance-statistics-national-census-areas-quarterly.zip) was downloaded successfully on recheck (SHA-256 `2083c4e1b5273fd2f471d2e58057b17b82b86ef3ac7ed13c58925b4453ec4e89`): national all-mortgage P3089DL = 1.7%, P90DL = 1.0%, June 30, 2026. Both have 98 quarterly points from 2002Q1. These count-weighted, quarter-end measures use FHFA's stale-account rule and are displayed separately from CFPB monthly rates; no splicing or inference of resets. The original warning persists until newer observations arrive.
- No observed schedule of future resets, actual already-adjusting share, HELOC exposure or reset-event forecast from these aggregates. The ARM age cohort is not a reset cohort. The illustrative browser-only calculator uses remaining balance and term, current and initial rate, user-entered index, margin, periodic cap (applies to the chosen first or later reset), lifetime increase cap and floor. It excludes taxes, insurance, payment caps, fees, interest-only/negative amortization. Inputs never leave the browser.
- Existing official and third-party FRED catalog readings are displayed without duplicate feed ids. New context source data are public aggregate statistics, not personal data. FHFA/CFPB source attribution is required.

## 2. Research captures, not invented point-in-time history
Each successful refresh produces a separate content-addressed JSON artifact `public-research-vintage` before publishing. The capture validates the source snapshot's file digests and shared release generation; the actual capture-completion timestamp defines the earliest eligibility for as-of use, conservatively later than retrieval. It records failure status rather than substituting older data. It does **not** establish an official first-release vintage, original publication date, or a successfully deployed snapshot. It captures eight selected reuse-qualified official level series plus the two research context files; third-party index data and JST are excluded. Capture stores complete as-retrieved selected histories. No provider charges, new secrets or production storage changes.

Artifacts request 90-day retention (GitHub policy may cap retention); no indefinite remote archive is promised. Download artifacts into a local retained directory for longer history. Deduplicate immutable captures by their content filenames; verify digest before import. The command accepts a local directory; it never writes to another repository. Example:
```sh
python scripts/capture_vintage.py capture --data-dir web/data --archive-dir research-vintage
python scripts/capture_vintage.py as-of --archive-dir research-vintage --cutoff 2026-12-15T23:59:59Z
python scripts/capture_vintage.py compare research-vintage/OLDER_HASH.json research-vintage/NEWER_HASH.json
```
The as-of query returns null if no capture existed by the cutoff; it never uses later revisions. Comparisons distinguish revised values, new/removed observations, changed missingness and unavailable/uncaptured sources. Do not run capture on offline fixtures. Durable beyond-90-day automation needs a separately authorized retention strategy; no paid storage is assumed.

## 3. International government debt
[BIS WS_TC 2.0](https://data.bis.org/topics/TOTAL_CREDIT), quarterly Q.<country>.G.A.N.770.A. Selected eight economies: US, JP, GB, DE, FR, CA, CN, AU. Credit from all sectors to general government, nominal value, break-adjusted, % of GDP; consolidated gross core debt. Not US federal Debt to the Penny, not central government alone, not market values, not net debt, not total liabilities. BIS country-specific proxies differ; see [methodology](https://www.bis.org/pages/statistics/credit-government-documentation.pdf) and [reuse terms](https://data.bis.org/help/legal). Citation: Bank for International Settlements (BIS), Credit to the non-financial sector, WS_TC 2.0. No affiliation or endorsement implied. On Dec 15 the actual CSV returned all eight through 2026Q2 (e.g. JP 191.7% GDP, US 115.4%). No country-specific maturity or refinancing schedule is claimed. Missing, non-public or non-normal status observations remain null.


**BIS API version correction (December 16, 2026).** The BIS [developer terms](https://data.bis.org/help/legal) require the most up-to-date available API version; [current v2 SDMX REST documentation](https://stats.bis.org/api-doc/v2/) defines a revised endpoint. The approved exact transport is now
`https://stats.bis.org/api/v2/data/dataflow/BIS/WS_TC/2.0/Q.US+JP+GB+DE+FR+CA+CN+AU.G.A.N.770.A?format=csv`.
One bounded HTTPS GET at 20:36:29.754307 CST on December 16 returned HTTP 200, `text/csv`, 212,208 bytes, SHA-256 `af96a97e45554833b8aead570bb93b4b75f1e9fc17455a2873d78af51c7a404e`. The 1,306 unique rows retain exactly the eight existing countries, Q/G/A/N/770/A dimensions, unit multiplier zero, normal A/F observations and latest 2026 Q2 (US 115.4%, JP 191.7%, matching the previously qualified latest values); all histories parsed and validated by the unchanged context engine. The v2 qualification is not a later production release, and earlier full-response bytes were not re-requested for comparison. The dataflow version remains WS_TC 2.0. The API v1 URL is no longer approved; no fallback or redirect. No parser, schema, source classification, dataflow selector, historical scope, coverage policy, 210-day freshness budget, or release health/monitor change. No raw download added to the repository.

On December 23, 2026 the exact BIS request returned HTTP 503. Only for 502, 503 or 504 without a redirect or Retry-After header the exporter now tries the [official BIS compact bulk file](https://data.bis.org/static/bulk/WS_TC_sdmx-compact-2.1.zip). Its SHA-256 at qualification was `6d20ef9f29c7e1b1f296d769edfdad4ecf66645d03caf6ddb759bad02853f76d`. All 1,306 quarterly dates and values matched the independently parsed flat CSV for the eight above series. The archive uses the same WS_TC 2.0 definitions, units, A/F flags and age limit. Redirects, malformed data, access restrictions and rate limits never trigger a switch. The page labels the bulk transport. When neither source supplies observations, a separate fixed June 2026 reference from that file remains visible. It cannot qualify a country as current.

Freshness uses operational 210-day budgets for FHFA/BIS quarterly and 180 days for CFPB monthly published quarterly; these are not promises of official publication dates. The exporter records download hashes and retrieval timestamps, independent of observation date; release checker validates structure/dates/status, warns about noncurrent context, and reports unavailable sources. Existing release gates and macro quorums stay unchanged. Global site health/CI still must be verified on GitHub prior to production.

## Source qualification and tests
Direct downloads verified Dec 15, 2026: FHFA outstanding/new archives, dictionary, both CFPB national data downloads, BIS CSV; an initial FHFA performance archive request returned HTTP 503; the follow-up verified bytes and includes that source with independent fail-closed freshness and schema checks. Release context inventory marker 2 requires the two additional metrics; marker 1 remains readable for existing releases. Synthetic parser tests cover scope, duplicates, malformed schema, future periods, suppressed cells, partial countries, gaps and distinction between count/balance weighting. Browser fixtures are intentionally synthetic and exercise dates, warnings, history dropdown, payment calculator, and mobile width. No live production numbers are fabricated. No raw loan-level records or workbook files are published.

## 4. CPI breadth — common-period observed group coverage

The CPI panel includes an unweighted breadth series across the eight BLS major
CPI-U expenditure groups (food and beverages, housing, apparel, transportation,
medical care, recreation, education and communication, and other goods and
services). [BLS CPI FAQ](https://www.bls.gov/cpi/questions-and-answers.htm),
consulted 2026-12-15; definitions also appear in the [CPI overview](https://www.bls.gov/cpi/overview.htm).
The existing BLS via FRED index inventory is reused; no download, API key or
storage is added. Compare positive, finite original indexes at the selected
calendar month and exactly one or twelve months before; all eight groups must
have both values. A group is rising if its current index exceeds its base,
unchanged if equal, otherwise falling. Missing calendar periods, invalid values,
and incomplete comparisons never give breadth counts. Report available group
count and leave rising/unchanged/falling blank in the download. No interpolated
index is allowed, including the October 2025 gap. No partial denominator,
basket weight, aggregation of overlapping subgroups, seasonal adjustment,
official diffusion index, or predictive interpretation is implied. Dates are
reference periods, not release dates; history uses the latest retrieved
vintage and may change after source revisions.

Source-evidence recheck on 2026-12-15: checked-in macro snapshot dated
2026-11-29T21:13:17.399884+00:00, retrieval 2026-11-29T21:14:31+00:00,
SHA-256 `b511d1859b982fd5820e47600bb21ac06d3dd3f5f07b2de157e9668c14d80f53`
matches `web/data/manifest.json`. Source label BLS CPI-U via FRED, unadjusted
monthly indexes; no recorded CPI errors. The exact calculation finds 8 of 8
rising for September 2026 year-over-year, October 2026 year-over-year is
unavailable because the October 2025 base is missing, and October 2026
one-month change is 7 rising, 0 unchanged, 1 falling. This verifies the
historical fixture, not current production. A production HTTP request in this
workspace returned 403, so new production coverage remains unverified.
No existing freshness thresholds or checks are changed.

## December 22 FHFA release check

On December 23 UTC, the national [FHFA release](https://www.fhfa.gov/data/nmdb) and [CFPB downloads](https://www.consumerfinance.gov/data-research/mortgage-performance-trends/download-the-data/) agreed with these final reference periods. FHFA percentages use all mortgages in the indicated loan or unpaid balance denominator. The national series can be revised. The late quarterly origination and monthly CFPB observations remain dated history. Neither source supplies an actual schedule of first resets.

| National measure | Through | Percent | Retrieved UTC | Archive SHA-256 |
|---|---|---:|---|---|
| [Outstanding ARM share](https://www.fhfa.gov/document/d/nmdb/nmdb-outstanding-mortgage-statistics-national-census-areas-quarterly.zip) | 2026-09-30 | 4.2 | 2026-12-23T01:24:07.477124+00:00 | caa6ea145b664a1f16791686691845f8c2086013b2363a513556cbe2b61e8871 |
| [Outstanding ARM balance share](https://www.fhfa.gov/document/d/nmdb/nmdb-outstanding-mortgage-statistics-national-census-areas-quarterly.zip) | 2026-09-30 | 8.0 | 2026-12-23T01:24:07.477124+00:00 | caa6ea145b664a1f16791686691845f8c2086013b2363a513556cbe2b61e8871 |
| [ARM share of new originations](https://www.fhfa.gov/document/d/nmdb/nmdb-new-mortgage-statistics-national-census-areas-quarterly.zip) | 2026-03-31 | 3.8 | 2026-12-23T01:24:11.131440+00:00 | 675060e753c2921fa1bf826ae362f1fa1ab0b94467516edfb7cb6819bc196652 |
| [FHFA mortgages 30–89 days past due](https://www.fhfa.gov/document/d/nmdb/nmdb-mortgage-performance-statistics-national-census-areas-quarterly.zip) | 2026-09-30 | 2.0 | 2026-12-23T01:24:11.576728+00:00 | ebd49dbb2587c45f88f30dd13ad97091cb75eb03660d632f6d2e1cbb53bed358 |
| [FHFA mortgages 90+ days past due](https://www.fhfa.gov/document/d/nmdb/nmdb-mortgage-performance-statistics-national-census-areas-quarterly.zip) | 2026-09-30 | 1.0 | 2026-12-23T01:24:11.576728+00:00 | ebd49dbb2587c45f88f30dd13ad97091cb75eb03660d632f6d2e1cbb53bed358 |
| [Mortgages 30–89 days delinquent](https://files.consumerfinance.gov/data/mortgage-performance/downloads/StateMortgagesPercent-30-89DaysLate-thru-2026-03.csv) | 2026-03-31 | 1.8 | 2026-12-23T01:24:12.682988+00:00 | 3b5b966953250f80d174d84d6a7776b1a1012d562d1930caf17df5f3a75f84c7 |
| [Mortgages 90+ days delinquent](https://files.consumerfinance.gov/data/mortgage-performance/downloads/StateMortgagesPercent-90-plusDaysLate-thru-2026-03.csv) | 2026-03-31 | 1.1 | 2026-12-23T01:24:13.343948+00:00 | 6a7316c45c225540b1546d83dea1c9d1d52b0e036c38653a5c93a983acea5dbb |
