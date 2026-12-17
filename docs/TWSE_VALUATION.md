# Taiwan-listed stock valuation (daily after-hours context)

## Scope and reuse

This independent, descriptive context publishes a fixed selection from the Taiwan Stock Exchange (TWSE): Taiwan Semiconductor Manufacturing (2330), Hon Hai Precision Industry (2317), and MediaTek (2454). These local listings are not ADRs, a representative market sample, an index P/E, or a forecast. The view is not part of the 77 core indicators or their publication quorum.

The [government dataset 11764](https://data.gov.tw/en/datasets/11764), published 2017-05-23 by the Securities and Futures Bureau, Financial Supervisory Commission, Executive Yuan, R.O.C., explicitly designates this after-hours dataset free under the [Open Government Data License v1.0](https://data.gov.tw/en/license). Required agency/dataset/license attribution is included with the release payload and visible on the page. Only use the expressly identified [official open CSV](https://www.twse.com.tw/rwd/zh/afterTrading/BWIBBU_d?response=open_data); this qualification does not extend to every other TWSE product. No API credentials or paid subscription are required.

[Exchange methodology](https://www.twse.com.tw/en/trading/historical/bwibbu.html): the P/E denominator uses the most recent four reported financial quarters, and the exchange omits P/E for nonpositive EPS. P/B uses latest reported quarter book value per share. Dividend yield includes cash and stock dividends per share relative to closing price (not solely cash yield). Dividend year and financial statement year/quarter are separate reference periods. Incomplete financial statements can result in missing or estimated ratios; each blank field remains unavailable and the specific reason is not inferred. When a closing price is unavailable, TWSE methodology specifies a rule-determined substitute price under Article 58-3, paragraph 2, item 2 of its Operating Rules. The CSV does not establish whether a reported price was substituted, so it is not evidence of an executed closing trade.

## Qualification evidence — 2026-12-15 Central time

Direct HTTP 200 from the explicitly licensed CSV twice, 79,125 UTF-8 bytes, SHA-256 `b70bdeb552d961a4a5ac83079117033f9904b8f0ecc18c0509e3ed16301e028e`. Entire file had 1,086 unique-security rows and nine columns, all dated 2026-12-15. Reported closing prices (which can be rule-determined substitutes) are TWD per local share; yields are percent; multiples are times. Parallel exchange [OpenAPI](https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL) provided the same three ratios for the selected listings; it was also HTTP 200 with 116,917 bytes, SHA-256 `244a7457728db940a4aec740d62806e0a70d5f0f3b4ec372ac15ffce8995555d`. Only the CSV is used in production. Its selected observations were:

| TWSE code | Reported close TWD/share | P/E | P/B | Yield % | Dividend year | Financial report |
|---|---:|---:|---:|---:|---:|---|
| 2330 | 2000.00 | 20.36 | 7.41 | 1.10 | 2025 | 2026Q3 |
| 2317 | 206.00 | 12.46 | 1.46 | 3.48 | 2025 | 2026Q3 |
| 2454 | 3355.00 | 53.96 | 11.51 | 1.59 | 2025 | 2026Q3 |

ROC dividend year `114` converts to Gregorian 2025; trading date and report quarter are already Gregorian. The exchange snapshot contains actual blank P/E and dividend-yield fields; they are not converted into zero or extrapolated. Values above are a dated source spot-check, not a frozen claim of current values. The live exporter must fetch fresh source bytes and records their digest.

Requalification against the exact CSV at 2026-12-15 21:25:17 Central (2026-12-16 03:25:17 UTC; 11:25:17 Taipei) returned HTTP 200, `text/csv;charset=utf-8`, 79,125 bytes, the identical SHA-256, the exact nine-column schema, all 1,086 unique securities on 2026-12-15, and identical selected values. The parser and independent payload validation passed. The trading date was one Taipei calendar day earlier than retrieval; no claim is made about the next or latest expected trading session. No raw response bytes were committed.

Requalification on 2026-12-16 12:46:54 CST returned HTTP 200, no redirect, 79,184 bytes, SHA-256 `68153295d1e5dcea119053723835f5ad0e38fac2fd110ab548f5664d36e9ac86`, all 1,086 rows dated 2026-12-16 with nine columns. The source reported P/E 20.56, 12.83 and 56.46 respectively for 2330, 2317 and 2454. No raw response bytes were committed.

## Freshness and integrity

- Fixed HTTPS source with bounded CSV content, exact approved URL, HTTP 200 and no redirects; exact nine-column inventory; one trading date; unique security codes; verify selected names, dates, units and periods, reject malformed values. Missing selected rows and blank values are explicit.
- The observation date uses the Taiwan trading calendar date (UTC+08:00), not retrieval time. The release has an exact retrieval timestamp and a digest. Original publication time, intraday price, issuer filing acceptance time, and latest expected trading session are not established by this source.
- A dedicated 14-calendar-day age budget tolerates extended holidays. Without a verified TWSE session calendar, within-window is not a claim that the latest expected trading session occurred; display the source date prominently. Report stale observations and unavailable/partial coverage separately, retain the immutable release age check, and do not treat a legitimate missing ratio as zero. The long age budget is conservative, not an intraday service-level target. Calendar qualification and historical listing coverage are follow-up work.
- Catalog and manifest must agree on the schema marker and required file inventory, including a byte-identical generation-addressed companion; the health check validates the hash, release timestamp, source metadata, source status and cross-field consistency independently of core feeds. Existing historical-series vintage comparison does not capture this single-day snapshot; an explicitly session-aware archive is follow-up work (otherwise moving to a new trading day could be misreported as deleting the old one).

## Bounded source retrieval and incident diagnostics (2026-12-16)

Issue #130 observed an unavailable TWSE export (no verified trading date or selected listings). A separately logged direct approved-source GET at 19:39:55 CST returned a valid 2026-12-16 session with 1,086 unique rows, including all three selected listings. That is publisher evidence at that instant, not evidence of the cause of the prior failure or recovery of the production release.

The scheduled exporter now retries the exact approved GET at most once for a temporary connection/read interruption or HTTP 429, 500, 502, 503 or 504. Each request retains the 25-second network timeout. Backoff is one second without a server request; a supplied Retry-After is honored up to five seconds (integer seconds or a valid HTTP date); a longer, ambiguous or invalid interval defers the attempt rather than ignoring publisher guidance. Redirect, URL, permanent HTTP, TLS verification, content type, oversize and validation/schema failures do not retry. When Content-Length is provided, the download must match it; a short read is a temporary interruption, not a valid partial snapshot. Every response must independently satisfy the same source and data checks; no stale observations are substituted.

The existing error field and independent health diagnostics retain only fixed, public-safe reasons (legacy generic reasons remain interpretable); never print server bodies, URIs from failed redirects or raw exception messages. Exhausted retries leave all three readings, digest, retrieval timestamp and trading date unavailable. No change is made to the age budget, generation matching, core feed quorum or alert conditions. A successful future public release and its native health evidence are required to establish production recovery.
