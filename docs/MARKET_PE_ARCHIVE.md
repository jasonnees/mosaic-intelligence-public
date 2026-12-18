# Historical market price-to-earnings ratios

The Corporate valuation page contains one fixed edition of [各國證券市場本益比比較t36](https://data.gov.tw/dataset/103937), published by the Securities and Futures Bureau, Financial Supervisory Commission, Executive Yuan, R.O.C. (2026). The public may reuse the data subject to the [Open Government Data License, version 1.0](https://data.gov.tw/license) ([English terms and attribution](https://data.gov.tw/en/license)). Mosaic translates labels, swaps rows and columns and formats ratios to two decimals. The reported values and source field order are unchanged.

## Evidence and limits

* The [T36 CSV](https://stat.fsc.gov.tw/api/v1/public/datasets/103937/export) retrieved on December 18, 2026 UTC contained three reference months (年月), February through April 2026. Every row had the same June 22, 2026 announcement date (公告日期). The retrieval date and portal metadata timestamps do not date the observations.
* The reviewed file was 325 bytes, UTF-8 with a byte order mark and LF endings. SHA-256 was `4072279f758a2dc46481272e4705379415cf513ff7701a60ed268710ec41e583`. The module embeds these bytes and checks them before parsing. The provider can replace the download, so any different digest requires separate review.
* As a check on the Taiwan column only, the same agency's [上市股票每股市值、本益比、週轉率之比較t24](https://data.gov.tw/dataset/104039) (2026, same license) reported matching P/E ratios for March and April. This [T24 file](https://stat.fsc.gov.tw/api/v1/public/datasets/104039/export) retrieved December 18 UTC was 270 bytes with SHA-256 `46d6701db8c510f962c10715d6957be0b09d43f9ea49d5247de45563b5dc3e8a`. Its May observation cannot extend T36, and it does not cover February. Both tables come from one publisher.
* T36 gives market labels. It does not document a consistent earnings horizon, treatment of losses, weighting, index membership or exact observation day. The exhibit therefore omits rankings, implied returns and index mappings. It does not change the indicator catalog, feed quorum or any source hold.

Run `node --test tests/market-pe-archive.test.mjs` to verify the original digest, announcement, months, all 30 published ratios and rejection of altered inputs offline.
