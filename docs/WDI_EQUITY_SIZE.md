# Listed equity market capitalization relative to GDP

**Publisher/terms:** World Bank World Development Indicators, [CM.MKT.LCAP.GD.ZS](https://databank.worldbank.org/metadataglossary/world-development-indicators/series/CM.MKT.LCAP.GD.ZS), original source World Federation of Exchanges. Series metadata explicitly identifies the [CC BY 4.0 license](https://datacatalog.worldbank.org/public-licenses#cc-by). Reuse is subject to the [World Bank dataset terms](https://www.worldbank.org/ext/en/legal/terms-conditions/datasets); attribution to World Bank WDI and WFE is retained. No WFE raw commercial quote or earnings series is republished.

**Meaning:** End-of-year market capitalization of listed domestic companies as a percentage of annual GDP. Common and preferred shares, nonvoting shares and foreign companies listed exclusively on the exchange may be included; investment funds, unit trusts and holding-only listed companies are excluded. GDP and capitalization differ in geographic/economic coverage. This measures market size relative to output, not trailing/forward P/E, earnings or dividend yield, security-specific valuations, calibrated fair value or future returns. WDI replaced its former S&P source series in December 2015 with WFE data; definitions and methodology differ. Cross-country reporting and accounting standards may differ. Historical revisions are possible.

**Coverage and source audit:** Direct exact [WDI JSON API](https://api.worldbank.org/v2/country/USA;WLD;JPN;DEU;GBR;CHN;IND/indicator/CM.MKT.LCAP.GD.ZS?format=json&per_page=500) verified December 16, 2026, 13:10 CST: HTTP 200 without redirects, 115,740 bytes, SHA-256 `049d4442d99431d4de7a9c7570c9c5201b14b43171b5da1333c7121b3023c8c3` and source ID 2, total 462 rows (66 annual rows for each market, 1960–2025), one page. Collection update 2026-12-16 is not an indicator publication/observation date. US and World are 51 populated years 1975–2025; Germany and Japan also 51. India has 26 years 2000–2025; China 23 years 2003–2025. UK has 42 populated years 1975–2022 with 2015–2020 missing, plus 2023–2025 null. Latest 2025 US 224.04464850161%, World 148.419036693964%, Japan 171.595579915317%, Germany 56.6305343835138%, China 79.540605039043%, India 270.137662520812%. United Kingdom 2022 96.9514573899966%. These are audit observations, not hardcoded fallback values.

**Missingness and freshness:** Comparison uses the latest completed calendar year and explicit null for missing observations. The displayed last-observed year/value is separate and may materially lag the common year; no carry-forward or interpolation. Annual collection update does not establish individual indicator freshness or a publication date. Invalid, unknown or expired catalog timing is flagged explicitly; dated annual observations remain historical only. Health checks separately verify source identity, complete single-page evidence through the latest completed year (explicit null rows required), common-year grid/values, exact-generation manifest and alias hashes. Source retrieval failures and unusually old/nonexistent observations are actionable. Only the documented UK last observation of 2022 against common year 2025 (with all three subsequent UK rows null) receives a non-alerting known-gap warning; loss of older UK observations or a later common year with persistent missingness alerts. Ordinary annual reporting lag is a warning, not evidence of a new outage. Truncated API timelines are rejected rather than padded with artificial nulls. No baseline feed or health gate is changed. Source returns one page with a 500-row limit; if it becomes multipage, the parser fails closed and requires reviewed pagination adaptation.

**Transport recovery:** The same exact endpoint has at most two attempts, with an
8-second connection timeout on both and read-inactivity timeouts of 20 then 45
seconds, separated by the existing two-second wait. These are Requests socket
timeouts, not an end-to-end wall-clock guarantee. Only transient transport or
HTTP failures can use the retry. Redirects, TLS/proxy errors, unexpected MIME,
source/schema failures and invalid values still fail closed without another
request. Exhaustion publishes the existing unavailable state, never old values
or an alternate source. Logs expose fixed timeout/transport categories only.

On December 17, deployment 50152655200 logged two transient transport failures
approximately 20 seconds apart. The precise transport exception was not retained.
An independent check at 21:10:07 UTC subsequently returned the same qualified
115,740-byte response and SHA-256 recorded above; all 51 common annual periods
parsed successfully and the known UK nulls remained. This proves the source was
available to that observer at that time, not that the published snapshot had
already recovered or that the publisher caused the earlier transport failures.
