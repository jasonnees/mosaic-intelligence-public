# Mosaic Income engineering progress

Priority order: reliability, data quality, then macro breadth and depth.
Public-source expansion does not authorize account or infrastructure permission changes.

## Completed changes
- PR37: one bounded retry for transient Macro Watch request failures; separate source availability warnings.
- PR38: source retrieval recency and contradictory error checks.
- PR39: seven complete calendar dates for shipping/climate averages; matching trailing climate baseline windows.
- PR40: bounded FX denominator gaps and published comparison dates.

Code/preview checks, production payload checks, rendered production checks and scheduled monitoring are separate evidence scopes. A merged PR or passing preview does not establish production recovery.

## Current work
- Partial currency comparisons cannot clear a watch; valid triggered horizons still flag it.
- Negative shipping transit counts are excluded; zero remains valid.

## Next reliability and quality increments
1. Validate watch/history/source consistency independently of source status metadata.
2. Publish shipping seasonal baseline years/sample counts; make insufficient seasonal coverage explicit.
3. Show comparison coverage and preliminary climate status in the UI.
4. Build a publisher/source registry including dataset identifier, units, attribution, rights evidence, observation cadence, publication cadence/lag, revisions and known breaks.

## Expansion research
BIS central-bank policy rates are a candidate next domain, not sovereign bond yields. Verify exact API series, current observations, publication lag, instrument conventions and reuse terms before shipping. Do not equate free API access with redistribution permission. Do not copy ECB daily FX freshness budgets to a weekly publisher.

## Overnight operating boundary
Autonomous engineering authorized through December 13, 2026 at 06:00 America/Chicago. Push and merge only after appropriate local and GitHub test/security/desktop-mobile validation. No manual workflow dispatch, infrastructure scripts, credential/permission changes or changes to other watches. Use the 06:00 run for a final evidence-based summary.
