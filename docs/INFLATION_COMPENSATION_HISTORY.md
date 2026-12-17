# Market inflation compensation relative to history

The Inflation risk page compares three existing public FRED daily series, already in the Mosaic catalog:

- [T5YIE](https://fred.stlouisfed.org/series/T5YIE): five-year average annual inflation compensation.
- [T10YIE](https://fred.stlouisfed.org/series/T10YIE): ten-year average annual inflation compensation.
- [T5YIFR](https://fred.stlouisfed.org/series/T5YIFR): average annual inflation compensation for the five-year period beginning five years ahead.

These rates reflect market pricing of nominal and inflation-protected Treasury securities. Inflation-risk and liquidity premiums are included; they are not realized CPI, a pure inflation forecast, an investment return or a recommended trade. No new source or data export is required.

## Method and data requirements

All three published percentage-level histories must match the current catalog generation, the approved FRED source/series URLs, daily frequency, percentage units and level transformation. The catalog must be unexpired and within its existing release validity window (at most 36 hours). Each latest observation must be fresh within the ten-day age budget, match its actual last dated history value and share its date with the other two readings. Unexpected trailing missing rows, duplicate or nonchronological dates, weekends, impossible or future dates, nonnumeric or out-of-range values, or mismatched provenance invalidate the comparison.

The fixed benchmark starts in January 2003. For every month strictly before the latest matched observation month, select the last date with actual observations in **all three series**, no more than seven calendar days before that month ends. No month is skipped, no null is substituted and no values are interpolated or carried forward. The latest observation month is deliberately excluded even when the date is the final business day of that month; a new matched observation month extends the sample. Changing the history dropdown does not change this benchmark.

The historical median and midpoint percentile are calculated separately for each series on those identical dates. The percentile (0–100) is 100 times (observations below the latest reading + half the observations tied) divided by the sample count. It ranks a rate against its own historical sample, not a forecast, expected future return or probability. The display includes exact first/last benchmark observation dates and the number of matched monthly observations.

Any incomplete or unverified comparison shows a warning first, without publishing any partial medians or percentile ranks. Existing inflation indicators remain separate. Data loading uses the existing generation-addressed loader and retry policy; no changes to CI, publication or monitoring are needed.

## Regression coverage

- `node --test tests/inflation-compensation-history.test.mjs`: synthetic edge cases plus the retained, dated historical series; expired snapshots must withhold ranks.
- `LOCAL_PREVIEW=true pnpm exec playwright test tests/browser/inflation-compensation-history.spec.mjs`: desktop and mobile synthetic release-addressed fixtures; percentage units, ranks, source links, keyboard-accessible comparison, fixed history selector, warning-first missingness and full-view mixed-generation retry. Fixture values are not production data.
