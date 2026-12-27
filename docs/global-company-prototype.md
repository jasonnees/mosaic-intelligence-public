# Global issuer annual cash-flow ledger — isolated Mosaic Income prototype

This is Phase 4 research foundation, **not an integrated or deployed Mosaic Income feature**. No public output, API key, Eulerpool calls, new network request, or repository write was made. It uses five already cached public SEC Company Facts responses for foreign private issuers with 20-F reports.

## Reproduce

Python standard library only:

```sh
python engine/global_company.py --source-dir /tmp --as-of 2026-12-27 --out sample-ledger.json
python -m pytest -q tests/test_global_company.py
python scripts/verify_global_company_sample.py --sample sample-ledger.json --source-dir /tmp
```

The cache files are named `mosaic-sec-{ticker}.json`. They were observed on disk December 26, 2026, approximately 7:02 p.m. Central (December 27, 01:02 UTC). The UTC calendar date is used for fiscal-period age and filing cutoffs. The SHA-256 hash authenticates the exact locally cached response bytes and does not by itself prove that the latest filing was checked or that cache metadata is a retrieval timestamp. Do not treat this as point-in-time history or a verified live feed.

## Verified sample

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

## Release path (follow-up only)

1. Independently verify source latest 20-F availability; confirm each issuer's reporting currency, reporting standards, and selected capital-outlay tag against its cash-flow statement.
2. Treat separate global release data as optional and fail closed independently of US/company sources. Apply source request throttling and SEC fair-access requirements if live ingestion is later added.
3. Bind payload to existing generation-addressed release; add health assessment, browser-side schema validation, explicit source/freshness warnings, and issuer-specific currency labels.
4. Avoid cross-currency nominal FCF ranking. A licensed, dated price/FX/security source and ADR/share-class mapping are separate prerequisites to defensible per-share valuation, yields or cross-currency comparisons.
5. Add separate IFRS/US GAAP and international accounting tests; test actual browser rendering on phone/desktop, full CI, security and production release gates before merge. This prototype is intentionally not integrated with the active US company PR.
