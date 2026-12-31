# Global currency movement heatmap (visualization Release 4)

Global Macro Watch adds a two-horizon, twelve-currency matrix using the already-released ECB-derived cross-rate histories. It introduces no source acquisition, API key, release payload change, new dependency or new license claim.

## Meaning and safeguards

- Each cell is a signed percent change in the published USD-normalized reference-rate series. For a non-USD row, the quote is units of named currency per USD. The USD row is EUR per USD. These are reference rates, not tradable quotes, market returns, crisis probabilities, recommendations or forecasts. Common dollar moves can affect multiple rows.
- The two columns use the same signed symmetric color scale, with zero neutral and blank cells unavailable. The exact number, quote, comparison/observation dates, status and ECB series link are also in an accessible data table and CSV.
- The target is 30 or 90 calendar days before the actual last observation. The comparison must be the most recent observation on or before that target, no more than five days earlier. This is the existing Macro Watch rule. Dates can differ by row/horizon and are shown explicitly.
- The matrix verifies the existing release generation and expiry, scheduled mode, ECB source identity, retrieval success, freshness budget and expected ECB fixing calendar. It verifies the named signal matches the source's last observation, and recomputes the percent change from the exact two observations in the already-published cross-rate series. Invalid, duplicate, unordered, future or missing data, wrong quote direction, mismatched dates or inconsistent amounts withhold the affected row or cell; no interpolation or substitution is performed. Existing Macro Watch rankings and signals are unchanged.
- Source: European Central Bank, daily euro reference rates, EXR/D.{currency}.EUR.SP00.A. The existing source registry records source URLs, cadence and reuse attribution; publisher terms continue to apply. USD normalization already occurs in engine/macro_watch.py.

## Test coverage

- Node tests use isolated synthetic fixtures to check signs, true zero, coverage, source identity, dates, invalid amounts, missing cells, expired/offline/future/mismatched releases and exact horizon reconciliation.
- Desktop and mobile browser tests assert the actual Plotly trace and signed values, missing cells, dates, CSV, fixed-history behavior and page width. Test data are never deployed. Existing live source and release health gates are unchanged.
