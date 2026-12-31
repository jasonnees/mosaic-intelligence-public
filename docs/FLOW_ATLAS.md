# Flow atlas — visualization release 1

The Flow atlas (`?view=flows`) reuses the existing release-addressed Macro Watch payload through the normal view loader. No new request to a data provider, dependency, API credential, threshold, or health-gate change is needed. The overview and Global Macro Watch link to the view.

| Exhibit | Underlying source | Treatment |
| --- | --- | --- |
| Cross-border capital flows | Treasury TIC monthly history | Signed private/official net flows and reported total; values in USD billions. Explicit rounding reconciliation (up to $2M); larger inconsistencies withhold the chart. |
| Trade | BEA via FRED BOPTEXP and BOPTIMP | Two independent gross directions for the same month; no bilateral-country inference or financing link. Trade balance is calculated separately. |
| Foreign Treasury holdings | Treasury TIC Table 5 | Stock composition, not money movements; five largest reported jurisdictions, remaining listed jurisdictions, and published All Other. Official subtotal is not added. Band amounts retain source rounding. |

All diagrams require current source status, matching signal and latest observation, expected source age budget, nonexpired catalog and common generation. Missing, stale, invalid, inconsistent, or asynchronous inputs withhold the affected exhibit rather than displaying zeros or silently using an older period. Cross-exhibit reference periods can differ. Values are not forecasts and may be revised. Source links, observation dates, accessible tables and attributed CSV exports accompany the graphics.

Uses the existing self-hosted Plotly bundle. The responsive chart container scrolls on narrow screens rather than squeezing labels. Keyboard users can focus the diagram container or expand its data table. The shared chart theme improves label contrast and hover formatting without changing scales, transforms, or series.

Future phases (not included): qualify fiscal receipts/outlays and SEC company cash-flow data before publishing new Sankey series; add source-validated historical selectors and numeric comparison charts. No synthetic demonstration data is shown in production.
