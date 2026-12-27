# Global issuer annual cash-flow research — Phase 4 foundation

This Phase 4 foundation began as a cached-file research prototype and now has a generation-addressed **backend integrated in the stacked development worktree**, subject to full review, CI and production deployment gates. It is not represented here as a deployed Mosaic Income feature. It uses a fixed, illustrative set of five foreign private issuers with SEC 20-F filings, not an international equity benchmark. No Eulerpool data or other unlicensed market-data provider is used.

## Reproduce the separate cached source audit

Python standard library only:

```sh
python engine/global_company.py --source-dir /tmp --as-of 2026-12-27 --out sample-ledger.json
python -m pytest -q tests/test_global_company.py
python scripts/verify_global_company_sample.py --sample sample-ledger.json --source-dir /tmp
```

The cache files are named `mosaic-sec-{ticker}.json`. They were observed on disk December 26, 2026, approximately 7:02 p.m. Central (December 27, 01:02 UTC). The UTC calendar date is used for fiscal-period age and filing cutoffs. The SHA-256 hash authenticates the exact locally cached response bytes and does not by itself prove that the latest filing was checked or that cache metadata is a retrieval timestamp. Do not treat this as point-in-time history or a verified live feed.

## Verified historical cached sample

Amounts here are **billions of each issuer's own reporting currency**. Do not compare nominal amounts across different currencies.

| Ticker | Reporting currency | Taxonomy | Latest observed fiscal end | Filed | Operating CF | Tagged cash capital outlay | FCF proxy | Period status / history |
|---|---|---|---|---|---:|---:|---:|---|
| ASML | EUR | US GAAP | 2025-12-31 | 2026-02-25 | 12.6585 | 1.5736 PPE | 11.0849 | 361 days; 9/11 FCF periods |
| NVO | DKK | IFRS | 2025-12-31 | 2026-02-04 | 119.102 | 60.140 PPE | 58.962 | 361 days; 7/7 FCF periods of 11 target |
| SAP | EUR | IFRS | 2025-12-31 | 2026-02-26 | 9.156 | 0.739 broad | 8.417 | 361 days; 11/11 |
| TM | JPY | IFRS | 2025-03-31 | 2025-06-18 | 3,696.934 | Unavailable | Unavailable | 636 days; 0/6, older than 460-day age window |
| TSM | TWD | IFRS | 2024-12-31 | 2025-04-17 | 1,826.1771 | 956.0065 PPE | 870.1706 | 726 days; 10/10, older than 460-day age window |

The 460-day test is a conservative **fiscal-period age** check, not proof of latest-filing coverage. ASML/NVO/SAP's 2025 fiscal ends are within that age window; nevertheless the most recent available 20-F has not been independently checked. TSM is clearly stale under this test. Toyota's FCF is unavailable because the currently configured IFRS taxonomy lacks aligned, qualifying PPE/broad capex facts in the cached response. The parser does not use the old US GAAP tags or subtract a separate intangible-only fact.

The sample JSON preserves each annual start/end, filing date, accession, form, tag, currency, values, source URL, and raw response digest.

## Accounting controls

- Only fixed issuer, CIK, reporting currency and taxonomy mappings. No translated USD or ADR conversion. Even two EUR issuers may have accounting/measurement differences.
- Only duration facts with 350–380 calendar days inclusive, 20-F/20-F/A forms, filed no earlier than period end and no later than UTC cutoff.
- CFO and capital-outlay facts must have the exact same period, accession, filing date and form. Select the latest qualifying observed filing, including relevant amended presentations; no mixing dates or fallback to older amounts where a newer presentation is incomplete.
- Different source records that claim the same observation but disagree on value are unknown, not zero; ambiguous competing latest filing accessions or overlapping annual spans fail closed.
- CFO uses the full company operating cash-flow tag, not a continuing-operations-only variant.
- Cash capital outlay is positive outflow using only the issuer's recognized tag. US GAAP PPE `PaymentsToAcquirePropertyPlantAndEquipment` and IFRS PPE `PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities` stay distinct from broad aggregate outlay tags.
- If the broad aggregate exists in the same filing, prefer it without adding or substituting the narrower amount. A conflicting broad amount is missing. No separate intangible outlay is added to PPE; a broader published aggregate can include it and other noncurrent assets.
- IFRS versus US GAAP may classify interest and dividends differently within cash flow. CFO less tagged capital outlay is an illustrative historical FCF proxy, not standardized FCFE or FCFF. It omits net financing, other reinvestment, acquisition adjustments, and lease treatment unless already embedded in the issuer's tagged total.
- Negative FCF is meaningful. Missing CFO or cash capex produces null FCF; no zero filling. History retains up to 11 annual fiscal observations and explicit scope warnings.
- No price, share count, split, security identifier, ADR ratio, currency conversion, yield, multiple, recommended investment, or fair value is asserted.

## Integrated release backend (stacked development only)

- The scheduled export builds a separate `global-company-research.json`, with `global_company_research_schema: 1` on the catalog and manifest, and a byte-identical generation-addressed companion. The same manifest's SHA-256 integrity and companion inventory gates apply.
- Live acquisition reuses the established SEC host and contact User-Agent. It makes at most five serial requests, with at least 250 ms pacing between completed attempts, timeout at most 8 seconds per request and a dedicated 40-second cooperative overall budget; it does not retry failed requests or switch hosts. The outer deploy timeout remains an independent guard.
- If the US company retrieval already tripped SEC 403/429, the repeated failure pause, or its overall budget, global retrieval is explicitly skipped instead of reopening the host and consuming deployment time. The global source also stops immediately on 403/429, its own budget, or two consecutive source failures. Each failed/unattempted source row has an explicit reason and no verified retrieval timestamp, digest, or data.
- A live successful source row preserves a UTC retrieval timestamp and raw response SHA-256. The generation's UTC calendar day is the cutoff for filing facts and recorded annual-period age. Actual retrieval does not prove that the most recently filed 20-F was independently checked. Offline export performs no requests and records all five unavailable.
- Health validates the exact release generation, UTC timing, mode, fixed currency/taxonomy and issuer mapping, accession and full fiscal duration, capex scope, arithmetic, and explicit warning contract. It distinguishes usable numeric FCF observations, missing sources, incomplete latest periods, past-age-window periods and partial history. Age is independently recomputed at monitoring time. Missing/incomplete/stale data produces a separate warning rather than a false zero or a claim of a current filing.
- Fiscal-period scope changes, missing periods and gaps are independently surfaced. No cross-currency ranking of nominal FCF is justified. IFRS and US GAAP have materially different cash-flow classifications, and even the two EUR issuers are not automatically comparable.

## Still required before production

1. Independently confirm source coverage of the latest 20-F against issuer statements and the selected reporting currency/taxonomy; keep age warnings wherever that evidence is unavailable.
2. Verify the integrated stacked changes with full CI, actual phone/desktop browser inspection, security gates and the normal production deploy/verification workflow.
3. A licensed, dated price/FX/security source and ADR/share-class mapping remain prerequisites for any automatic share-level international valuation or comparative market-price metric. The historical FCF proxy is not FCFE and is not a fair-value estimate.

## Bounded standalone live source verification

A single local verification run on December 26, 2026, at 7:10:59 p.m. Central
(December 27, 01:10:59 UTC) fetched all five configured Company Facts responses,
validated the release schema, and completed in **26.33 seconds** within the 40-second
budget. The most recent observed fiscal end, filing date and FCF proxy exactly matched
the earlier cached sample; no source error, request retry or access-limit response occurred in this run.
This is source verification on a local working copy, not verification of production deployment.

| Issuer | Reporting currency | Taxonomy | Latest observed period | Filed | FCF proxy (billions of reporting currency) | Fiscal period age |
|---|---|---|---|---|---:|---:|
| ASML | EUR | US GAAP | 2025-12-31 | 2026-02-25 | 11.0849 | 361 days |
| NVO | DKK | IFRS | 2025-12-31 | 2026-02-04 | 58.962 | 361 days |
| SAP | EUR | IFRS | 2025-12-31 | 2026-02-26 | 8.417 | 361 days |
| TM | JPY | IFRS | 2025-03-31 | 2025-06-18 | Unavailable | 636 days |
| TSM | TWD | IFRS | 2024-12-31 | 2025-04-17 | 870.1706 | 726 days |

The observed availability is **4/5 numeric FCF proxies**, but only three of those four
numeric observations are within the 460-day fiscal-period window. Toyota (TM) remains
incomplete and stale; TSM remains stale even after a fresh retrieval. ASML, NVO, TM and
TSM have partial or definition-incomparable histories (see independent health details).
None of the observed periods is certified as the latest available issuer filing.

## Quality and sector follow-up (independent valuation review)

Do not automatically normalize the historical cash-flow proxy or use market caps from an unlicensed source. In order:

1. Report same-accession annual basic versus diluted weighted-average share denominator uplift, and stock-based compensation/revenue, as descriptive accounting measures, not realized share issuance. Fiscal-end share changes need split and share-class reconciliation.
2. Verify issuer-specific debt tags, current versus noncurrent scope, commercial paper, finance leases and nonoverlapping aggregate/component totals before reporting signed net debt / positive annual FCF. Missing components are not zero.
3. With a documented reported or normalized tax-rate proxy, reconcile same-filing beginning and ending positive invested capital, consolidated equity including noncontrolling interests, debt and cash before producing a ROIC proxy. Withhold when the ratio is ambiguous; no WACC or return forecast inferred.
4. Independently validate quarter/YTD annual-restatement stitching for TTM metrics. Banks, insurers, REITs and other nonindustrial businesses need dedicated accounting models; the present international pilot is selected, not representative. Toyota's financing subsidiaries require particular care.
5. Licensed, dated quotes, security identifiers, share-class/ADR conversion and FX data are separate prerequisites. Neither a personal subscription nor accessible vendor web pages establish public display or redistribution rights.

An independent finance review stress-tested the common valuation engine across extreme but permitted growth/discount combinations and checked the five international payloads and currency mappings. This is not a professional certification or proof of future investment results.
