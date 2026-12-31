# Portfolio and retirement visualizations (Release 5)

## Source, scope and privacy

These exhibits use only the annual portfolio history already published by Mosaic Income (Aswath Damodaran, NYU Stern), the source manifest and existing browser-local calculations in `model.js` and `income.js`. No new network feed, individual account holdings, external planner, advice engine or source redistribution is introduced. The data manifest supplies the exact first and last calendar year, source vintage and source notes URL. The current released workbook covers 1928–2025 (updated 2026-01-01). Annual stock returns include dividends (backfilled large-cap indexes before 1957), modeled 10-year Treasury returns include coupon and repricing rather than fund performance, bills approximate cash earnings, and CPI-U measures annual inflation. Annual observations do not describe intrayear losses/recovery.

Household inputs and all chart calculations stay in the browser. CSVs are downloaded only at the user's request, as with existing exhibits. They contain the visible model outputs and relevant basis, dates and source metadata, not a server transmission. Modeled results are educational historical scenarios, not individualized recommendations.

## Target allocation and stress windows

The allocation stacked bar shows entered target percentages and starting dollar allocations for the selected portfolio/comparison allocation. It is not actual holdings, a trade list, a new rebalancing recommendation or a portfolio lookup. The annual rebalancing policy and existing historical growth/recovery charts are retained.

The seven existing stress windows independently reset each portfolio to the same entered starting value and simulate precisely the calendar-year return window (no new windows or selection heuristics). Use the existing nominal / inflation-adjusted toggle for both dollar and percentage bars. Signed dollar change is year-end less starting value; compounded return is that change divided by starting value. These are not annualized, do not model withdrawals, fees or taxes, and are not forecasts. The table and CSV include exact inclusive dates and opening/closing values; annual changes can differ from an intrayear market event.

## Retirement replay fans

The balance and spending charts aggregate the selected spending rule across **every** complete historical start available for the chosen plan duration; each point uses current household parameters, the remapped plan calendar and starting-year purchasing power. The sample size is `last source year - first source year - plan duration + 2`. The selected historical path must exactly match its included historical cohort. Missing/duplicate starts, invalid years, unmatched selected paths or invalid numerical outputs withhold the chart.

For at least ten historical starts, each horizon independently sorts the sample and uses linear interpolation at index `(n - 1) × p` for percentiles 10, 25, 50, 75 and 90. Below ten starts only the full observed range and median are displayed; one start has no distribution. One-year plans use a vertical span for each band. A percentile sequence is not a coherent single retirement path. Historical cohorts overlap and share returns, so percentages describe the observed historical sample, not independent experiments, estimated probabilities, Monte Carlo output or future confidence intervals. The selected replay is visually distinct.

## Household spending flow

The Sankey aggregates the selected existing replay's `incomeUsed` and `realPaid` into actual `spending`, then separates funded essentials (the lesser of spending and essentials) from remaining funded spending. The model prioritizes essentials and pools benefits and withdrawals; it does not assign source dollars to specific bills. Each yearly and cumulative source/use sum must reconcile within floating-point tolerance, and the sum must match the replay's lifetime spending. Unfunded essentials are shown outside the flow and available in the table; a missing payment cannot fund an expense. No invented taxes, saved excess benefits, unmodeled retirement inflows or nominal lifetime sums are implied. If no spending was funded, the reconciled table states that rather than drawing a flow.

## Validation

`tests/portfolio-visuals.test.mjs` tests target weights, nominal/real signed compounding, deterministic quantiles and small samples, exact cohort inclusion, invalid/duplicate/absent data, cash-flow conservation and all four spending rules against the retained annual source snapshot. `tests/browser/portfolio-visuals.spec.mjs` is configured for desktop and mobile Chromium by the existing Playwright suite; it checks controls, the actual Plotly trace data, accessible HTML tables and CSVs, one-year range behavior, spending conservation and viewport containment. No gate or calculation engine was changed. Production verification must also inspect the three affected routes and their same-release data.
