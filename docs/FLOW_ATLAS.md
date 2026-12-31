# Flow atlas

The Flow atlas (`?view=flows`) reuses the existing release-addressed Macro Watch payload through the normal view loader. The three original exhibits use existing feeds. The federal budget adds an optional Treasury source to the same release payload. The overview and Global Macro Watch link to the view.

| Exhibit | Underlying source | Treatment |
| --- | --- | --- |
| Cross-border capital flows | Treasury TIC monthly history | Signed private/official net flows and reported total; values in USD billions. Explicit rounding reconciliation (up to $2M); larger inconsistencies withhold the chart. |
| Trade | BEA via FRED BOPTEXP and BOPTIMP | Two independent gross directions for the same month; no bilateral-country inference or financing link. Trade balance is calculated separately. |
| Foreign Treasury holdings | Treasury TIC Table 5 | Stock composition, not money movements; five largest reported jurisdictions, remaining listed jurisdictions, and published All Other. Official subtotal is not added. Band amounts retain source rounding. |

All diagrams require a nonexpired catalog and common generation. The original three exhibits require a matching signal and current source status within the observation age budget. Missing, stale, invalid, inconsistent, or asynchronous inputs withhold the affected exhibit rather than displaying zeros or silently using an older period. Cross-exhibit reference periods can differ. Values are not forecasts and may be revised. Source links, observation dates, accessible tables and attributed CSV exports accompany the graphics.

Uses the existing self-hosted Plotly bundle. The responsive chart container scrolls on narrow screens rather than squeezing labels. Keyboard users can focus the diagram container or expand its data table. The shared chart theme improves label contrast and hover formatting without changing scales, transforms, or series.

## Federal budget

The exporter checks the [Monthly Treasury Statement](https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/) for its latest completed month. It requests Tables 9 and 3 for the same month from the [Treasury Fiscal Data API](https://fiscaldata.treasury.gov/api-documentation/). Both time frames show actual dollars, independently converted to integer cents. Table 9 groups receipt sources and net outlays by function. Only detail rows count. Their signed sums must match both tables and the signed Table 3 balance exactly. Estimates and prior-year results are excluded.

The diagram shows the largest positive categories individually, groups smaller positive amounts, and places negative entries on the opposite side. The gap is the reported deficit or surplus. The figure neither traces financing nor maps individual taxes to programs. Expand the table to see every signed amount or change the period to see federal fiscal year-to-date figures beginning in October.

The statement is monthly. A conservative 55-day display limit from month-end allows for publication lag. This is a Mosaic cutoff, not a Treasury publication guarantee. Missing, stale, partial or unreconciled statements withhold only this diagram. The export records source hashes. Release health checks the snapshot structure and totals again. These optional observations do not increase the live indicator count.
