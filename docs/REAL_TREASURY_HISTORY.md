# Historical 10-year TIPS real-yield regimes

This extends the existing **Interest rates → Historical Treasury yield context**
panel instead of creating a redundant panel or adding a source. It uses the existing
catalog feeds [DGS10](https://fred.stlouisfed.org/series/DGS10) and
[DFII10](https://fred.stlouisfed.org/series/DFII10), produced by the Federal Reserve Board
and distributed by FRED. Both are daily annualized constant-maturity yields in
percent, not seasonally adjusted. The [H.15 methodology](https://www.federalreserve.gov/releases/H15/)
describes how Treasury derives constant-maturity yields from the market yield curves.
DFII10 is the inflation-indexed yield, not the result of subtracting consumer price
inflation from a nominal yield, or a realized inflation-adjusted investment return.
Liquidity and term premiums matter. No additional source data are republished.

## Method

Both existing histories must have the official FRED series identity and exact source
URL, percentage-level daily metadata, fresh latest observations on the same date,
matching catalog generation, and an unexpired release inside the existing 36-hour
window. The latest dated values must match the catalog observations; trailing
explicitly missing values, data beyond the current/release date, malformed dates,
unexpected sub-basis-point precision, or mismatched metadata withhold the comparison.
The ten-calendar-day freshness budget is the existing operational threshold, not a
publisher release deadline.

For each month from January 2003, strictly before the latest observation month,
select the last shared actual observation in both series, at most seven calendar
days before month-end. A missing month withholds the whole benchmark; there is no
imputation, date substitution, or selectively incomplete sample. Existing medians
and midpoint percentile calculations remain unchanged. The new sign counts classify
the real yield among those exact matched monthly observations: negative (<0%),
zero (=0%), or positive (>0%). Counts divided by matched sample size are shares of
selected monthly observations, not continuous duration or future probabilities.
The history dropdown affects other history charts but does not rebase these statistics.

For additional context, compare the latest real yield with the real yield on the
same calendar date one year earlier, only if both nominal and real yields were
reported on that exact earlier date. A weekend, missing value, or invalid leap-day
anniversary has no nearest-date substitution. A missing exact anniversary withholds
only that annual change, not an otherwise complete benchmark. Changes use integer
basis points (100 bps = one percentage point).

## Source cross-check — December 16, 2026 (CST)

This dated verification describes production *data bytes*, not a deployed version of
this additional view. On December 16 at 7:44 p.m. CST, the approved official FRED
[graph CSV](https://fred.stlouisfed.org/graph/fredgraph.csv?id=DFII10,DGS10&cosd=2003-01-01&coed=2026-12-16)
returned HTTP 200, application/csv, no redirect, 311,631 bytes, SHA-256
`b30341412185f9f81a71656a97707099edc9cbb17fdcff37ac17039692f7e374`.
The source included DGS10 observations back to 1962 despite the requested start;
the comparison is deliberately limited to the common January 2003 onward interval.
All 5,992 nonmissing dates and decimal values for each feed in that interval matched
the observed date/value pairs of the generation-addressed published files:

- Release generation `2026-12-17T01:35:19.632709+00:00` (December 16, 7:35 p.m. CST),
  manifest SHA-256 `bd85008410e5354f8ffc0b70232529e36b651f1bd30523ddc17ff7a3f06d5f18`.
- DFII10 SHA-256 `7cce8f96b258c34141c818733ca2c34f407b11edbd4320b1c32fec5ef06f5e4e`.
- DGS10 SHA-256 `a9d8e85acea4cf09f3585481df3f1b8d21806d2d1208aa3255fa1f9376d25c13`.
- Catalog SHA-256 `85f5910e0b87b9abba17b34e8fbbcc982a5381909ae02481175fcb838d7588f9`.

The current matched observation was December 15 (4.84% nominal, 2.77% real).
The 287 prior matched month-end observations from January 31, 2003 through November
30, 2026 had 47 negative (16.4%), 1 zero (0.3%) and 239 positive (83.3%) real yields,
with a 1.08% historical median real yield. Both prior-year series had an observed
December 15, 2025 value; DFII10 was 1.93%, making the latest change **+84 bps**.
The sample and current values will change with verified observations, never frozen
as a current answer. No claim about the rest of production health is made here.

## Regression tests

`node --test tests/treasury-history.test.mjs` verifies exact sign counts and annual
change (including negative, zero and positive rates, and missing exact matches),
pair coverage, freshness and release validity, source metadata, no sub-basis-point
precision, and retained historical data. Browser coverage in
`tests/browser/treasury-history.spec.mjs` uses generation-addressed synthetic histories
for desktop/mobile, default and changed history selections, missing months and a
mixed-generation retry. Fixture observations are not production evidence.
