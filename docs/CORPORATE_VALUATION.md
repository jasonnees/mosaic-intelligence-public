# Domestic corporate valuation and leverage (Federal Reserve Z.1)

**Purpose:** Give a public, independently sourced valuation context without implying a licensed stock-index P/E, forward earnings multiple, market-wide public equity valuation, expected return, or a buy/sell signal.

## Qualification, checked December 15, 2026

- Publisher: Board of Governors of the Federal Reserve System, [Financial Accounts of the United States, table S11.1.b](https://www.federalreserve.gov/releases/Z1/current/html/S11_1_b.htm) (formerly B.103), [December 10, 2026 Q3 release](https://www.federalreserve.gov/releases/z1/release-dates.htm). The table footnote specifies that debt is debt securities plus loans and that equity is **total** equity (corporate equities and foreign direct investment equity).
- The sector contains domestic nonfinancial corporations including publicly and privately held corporations; it excludes financial corporations and foreign subsidiaries' operations. The source reclassifies equity REITs into nonfinancial corporations from its December 2023 release. [Board definitions / coverage](https://www.federalreserve.gov/releases/Z1/current/html/table_desc_balance_sheets.htm).
- FRED distributes each quarterly, non-seasonally-adjusted, end-of-period series. Each series page was checked as tagged “Public Domain: Citation Requested”; attribute the source and retrieval date. [FRED terms](https://fred.stlouisfed.org/legal/). The graph CSV required no credentials at the initial check.
- Source CSV directly retrieved on December 15, 2026 with HTTP 200, 16,685 bytes, SHA-256 `a05c80ee1d2844312307be47b420f0f71a0e7b1b94186a3aa7fb8f6fb3c45184`. [Download from FRED](https://fred.stlouisfed.org/graph/fredgraph.csv?id=NCBCEPNW,NCBCMDPNWMV,NCBCMDPMVCE). Direct Board HTML download returned HTTP 403 in the execution environment; the official release table was read via web retrieval and the CSV verified independently. All three latest FRED values round to the Board table's 238.0%, 38.2%, 16.1%.

| FRED series | Board memo item | End of Q3 2026, verified source value |
|---|---|---:|
| [NCBCEPNW](https://fred.stlouisfed.org/series/NCBCEPNW) | Equity/net worth, line 48 | 238.0463333224% |
| [NCBCMDPNWMV](https://fred.stlouisfed.org/series/NCBCMDPNWMV) | Debt/net worth, line 50 | 38.2374867965% |
| [NCBCMDPMVCE](https://fred.stlouisfed.org/series/NCBCMDPMVCE) | Debt/equity, line 49 | 16.0630438045% |

Net worth is asset value less non-equity liabilities, with real estate valued at market value and other nonfinancial assets at current/replacement cost. The equity/net worth measure is not the price/book ratio of listed stocks. Debt equity ratios use a different denominator and are not plotted on the same comparative axis. These ratios describe an aggregate balance sheet; they cannot identify stock valuation relative to profits, security-specific leverage, or the direction of future returns.

## Scheduled retrieval

With the existing server-side FRED key configured, the exporter requests each ratio through the official [series observations API](https://fred.stlouisfed.org/docs/api/fred/series_observations.html). The [API terms](https://fred.stlouisfed.org/docs/api/terms_of_use.html) preserve the underlying series restrictions. Only the three public-domain series above are eligible for this valuation panel. The original graph CSV path remains available to runs without a key. The exporter chooses the transport before the first request and never tries an alternate path after a refusal or failed download.

All three API requests use the same [real-time period](https://fred.stlouisfed.org/docs/api/fred/realtime_period.html), the release generation day in Chicago. Each requests untransformed observations from January 1945 through that day. The exporter checks that each response fits one page, every row has that vintage and the quarter grids agree. A date alone cannot prove that requests were simultaneous. The existing ratio check remains mandatory and a single rejected input withholds the entire panel.

For API downloads each metric carries the SHA-256 of its original response body in `response_sha256`. The common `source_sha256` hashes an ASCII inventory of the three series in table order, each recorded as the series ID, one space, the lowercase response digest and one LF. The shared retrieval time records completion of the verified bundle. Legacy CSV snapshots retain their single raw-file digest and download URL.

## Integrity and operational behavior

- CSV fetch is bounded to 1 MiB and uses fixed HTTPS URL. The parser requires the exact series inventory, valid unique quarter-start labels and finite nonnegative percentage values (legitimate balances can exceed 100%). The date normalization maps the FRED quarter-start observation date to the publisher's quarter-end reference date. Future completed-period dates are rejected.
- The retrieved snapshot contained 324 quarter rows from 1945Q4 through 2026Q3, of which 306 contain all three readings. The importer preserves every missing cell and fills absent quarter grid positions with null, never zero or forward-filled data. It enforces the accounting ratio identity debt/net worth = (market equity/net worth × debt/market equity)/100 whenever all three observations exist; maximum observed residual was less than 1.3e-10 percentage points.
- Latest nonmissing observation must be within the existing quarterly 210-day operational age budget and the latest period's own value must be present. This is not a promise of a publisher release date. A refreshed snapshot with a failed read, mismatched schema, invalid values, or unknown date is explicitly unavailable; neither old observations nor estimated data are promoted. Publication date is null because the observation data do not establish original release timing. The site also applies its existing 36-hour snapshot expiry.
- The new independent catalog/manifest marker requires a digest-bound corporate-valuation.json file, adds schema, shared source provenance, source-failure, and freshness checks, and includes its data in the existing content-addressed capture workflow. Existing core feed count, watch rules and thresholds remain unchanged; this context does not satisfy existing feed quorums. Historical releases without the marker are still valid.
- Browser tests cover current, late, unavailable and mismatched-release states, history selection, desktop/mobile viewport width and no unsupported claims. These use synthetic fixtures, not the latest official readings. CI is the release gate; local results do not replace actual GitHub job conclusions.

Follow-on work: source-qualify an official earnings, cash flow and profitability dataset; investigate licensing for public-stock index multiples and company-specific aggregated SEC metrics separately. Do not compare a market-cap stock with quarterly profit flow until universes, units, accounting basis, annualization and release dates are reconciled.
