# Equity volatility publication hold (2026-12-17)

[VIXCLS](https://fred.stlouisfed.org/series/VIXCLS), the daily Cboe equity volatility
index, remains in the inventory as metadata only. The exact FRED source notes
attribute copyright to Cboe and identify redistribution with Cboe's permission;
FRED tags the series Citation Required. Cboe's direct [content policy](https://www.cboe.com/use-of-content)
describes prior approval and executed licensing for reuse of its content, and
[Cboe's historical data page](https://www.cboe.com/tradable-products/vix/vix-historical-data)
is the upstream index source. Free access or a citation label does not establish
that FRED's permission covers Mosaic Income. The repository has no verified
owner authorization for downstream redistribution. This is a conservative
publication policy pending clarification, not a determination of liability or
of terms in an unreviewed FRED–Cboe agreement.

No new retrieval, values, chart, history, direction, estimate, or watch result is
published. The configured descriptive threshold of 30 is retained as methodology,
not evaluated while the hold is active — the watch is **unknown**, not triggered
or cleared. Metadata identifies the original daily index-level series; there is
no inferred substitute signal, and no other-domain series stands in for the
fully withheld four-series equity domain. The Overview explicitly reports
incomplete coverage and unavailable observations. Independently sourced teaching
market-return/portfolio archives and other domain indicators are separate datasets;
this hold does not infer rights or substitute them for VIX.

Together with the earlier [credit](CREDIT_SOURCE_RIGHTS.md),
[equity/home-price](MARKET_SOURCE_RIGHTS.md), and [spot price](ENERGY_SOURCE_RIGHTS.md)
holds, ten of 77 series were initially held. The subsequent [PMMS review](MORTGAGE_SOURCE_RIGHTS.md) adds two more, leaving at most 65 live feeds under the unchanged
65-of-77 quorum. The same exporter, browser, deterministic sanitizer and exact
health checks enforce all twelve holds. Do not lift the VIX hold without independently
verified source-owner permission, full CI and actual deployment verification.
The correction does not erase historical Git objects, old released artifacts or
client/external caches; do not include removed data in patches or test fixtures.
