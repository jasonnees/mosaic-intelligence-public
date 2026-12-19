# Real broad dollar historical context

This independent research context does not change the 77 core-indicator coverage,
existing Macro Watch source registry or its domain quorums, or any watch rule.
It reads one public official series through the scheduled export, with no new
third-party service or browser-side publisher request.

- Source: Board of Governors of the Federal Reserve System (US), **Real Broad
  Dollar Index [RTWEXBGS]**, retrieved from FRED, Federal Reserve Bank of St.
  Louis. [Series and citation](https://fred.stlouisfed.org/series/RTWEXBGS).
- Data: [exact public CSV](https://fred.stlouisfed.org/graph/fredgraph.csv?id=RTWEXBGS).
  Monthly levels, not seasonally adjusted, January 2006 = 100.
- Meaning: [H.10 nominal/real index definitions](https://www.federalreserve.gov/releases/H10/summary/default.htm).
  Broad trade-weighted average of the foreign exchange value of the dollar
  against major U.S. trading partner currencies, adjusted using consumer price
  indexes; index weights and observations may be revised.
  [Trade weights](https://www.federalreserve.gov/releases/H10/weights/).
  FRED series metadata identifies the series as Public Domain: Citation
  Requested. Cite the publisher and distributor; the ranking, median, and
  percentage changes are Mosaic's own calculations.
- Scope: historical relative purchasing-power-adjusted dollar strength, not
  bilateral live FX, PPP fair value, total return or a return forecast. Comparing
  an index to its past level does not establish whether the dollar is overvalued.
  Values are as published in the latest retrieved vintage, not point-in-time
  vintages. No spliced historical series before January 2006.
- Benchmark: every monthly observation from January 2006 through the month
  before the latest returned reference month. Median and percentile require
  an unbroken history and latest nonmissing level. Percentile = (count below
  latest + half the count equal to latest) / prior-month count × 100. Twelve-month
  change is 100 × (latest / exact same-month prior-year value − 1).
  Do not interpolate; omitted or explicitly missing months remain null. Missing
  months suppress the median and percentile; an absent exact twelve-month
  base or latest value suppresses the twelve-month comparison. The chart follows
  the History dropdown; the benchmark does not.
- Publication and freshness: dates are reference-month starts, not actual
  publication dates. Monthly changes and revisions can occur after the month;
  use a deliberately identified **70 calendar-day** age budget from the start
  of the latest nonmissing observation, not a claim about an official release
  calendar. If trailing observations are null, show the latest returned month
  and last numeric observation date separately. Late observations remain
  dated, and stale or expired snapshots suppress current comparative metrics.
  This is an age/coverage judgment only; the publisher can publish new data
  while a snapshot is still within its age budget.
- Scheduled exports with the existing server-side FRED key use the
  [observations API](https://fred.stlouisfed.org/docs/api/fred/series_observations.html).
  They request untransformed RTWEXBGS observations since January 2006 for
  a single vintage, the Chicago calendar date of release generation. The
  [API terms](https://fred.stlouisfed.org/docs/api/terms_of_use.html) leave
  the underlying series restrictions in effect. The source metadata uses
  `api_url` without query parameters. No key or request URL enters the snapshot.
  Without a key the original `csv_url` applies. Neither path retries a refusal
  or switches sources after an error.
- Each API response must fit a complete page of at most 1,200 observations
  and 256 KiB. Both paths enforce exact URL, MIME, date, finite value, order
  and size checks. Redirects are refused. The JSON
  companion records publisher/distributor, exact source and retrieval stamp,
  raw-byte SHA-256, date coverage, and explicit errors. Both catalog and
  manifest advertise schema 1; canonical and immutable generation-addressed
  siblings must exist and match the manifest. Existing core feed minimum,
  manifest limit, release consistency and security gates remain unchanged.
  Independent health separately validates source identity, schema, chronology,
  coverage and age, alerting on late/partial/unavailable context. Legacy bundles
  lacking both the marker and companion remain valid; no unilateral marker or
  hidden companion is allowed.

## Initial dated source verification (2026-12-16 CST)

Independent direct request to the exact CSV endpoint at 19:44:55 CST
(2026-12-17 01:44:55 UTC) returned HTTP 200, application/csv, no redirects,
4,939 bytes; SHA-256
`fe1821e5cad931e615f98adcf46e362b5c42f732f74f1ca1a1ff874e0c15ecc2`.
Publisher HTTP Date stated 2026-12-17 01:44:55 GMT. The source metadata table
states monthly data from January 2006 through November 2026, updated December
1, 2026; next release date unavailable in the retrieved metadata. All 251
monthly observations are numeric and contiguous. Direct actual byte-derived
calculation: November 2026 = 117.4099, exact November 2025 = 115.4969, YoY
+1.6563215%; 250 prior months, median 103.1023, midrank percentile 96.4.
The verified CSV is not committed, and these numbers are evidence for this
retrieval, not hard-coded production values. Production publication and actual
GitHub checks remain separately required.
