# Historical research and retirement tools

The research sample ends in 2025. The tables are fixed historical studies. They cannot satisfy a live feed requirement. All market calculations use the site's existing [annual NYU Stern sample](https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/histretSP.html) with distributions reinvested. Displaying these results confers no rights to republish third-party index feeds.

## Reproduce the tables

The sample was retrieved December 23, 2026 UTC. Download the four URLs in [the builder](../scripts/build_research_sample.py) into a temporary directory using the exact series IDs for filenames. Run `python scripts/build_research_sample.py DIRECTORY YYYY-MM-DD` with the actual UTC retrieval date. Compare the input hashes in [the generated module](../web/js/research-sample.js), review revisions and rerun the calculation and browser tests before publishing a new vintage.

* World Bank, World Development Indicators, [population ages 65 and above](https://data.worldbank.org/indicator/SP.POP.65UP.TO.ZS) and [GDP growth](https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG), including UN population estimates and national accounts. Adapted under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Mosaic Income selected G7 countries plus South Korea, retained 1970–2025, rounded to five decimals and calculated group averages and correlations. The API reported December 16, 2026 for the WDI release.
* U.S. Office of Management and Budget and Federal Reserve Bank of St. Louis via FRED, [total federal public debt / GDP](https://fred.stlouisfed.org/series/GFDEGDQ188S) and [federal interest outlays / GDP](https://fred.stlouisfed.org/series/FYOIGDA188S). Both carry the public domain citation request. Q4 debt and annual fiscal interest are matched by year label. Fiscal and calendar periods differ. December CPI inflation comes from the annual portfolio sample. The final year has no subsequent outcome.

## Interpretation

* Lookalikes use complete cases and compare only earlier instances of the same quarter. Scales are fixed in [studies.js](../web/js/studies.js) before ranking. Omitting a dimension keeps the sample fixed. No forward outcome enters a score. Returns start the following January and stop at the last complete calendar year of the reference period or earlier if annual history ends. The factors use revised data and reference dates. It is impossible to infer exactly what information was public at a past quarter end from these files.
* Regimes classify years using real GDP growth and a 3% inflation cutoff, then average inflation-adjusted annual asset returns. Fiscal and diversification results use Pearson correlations. Rolling windows overlap. These descriptive studies do not identify causation.
* The [Federal Reserve DFA](https://www.federalreserve.gov/releases/z1/dataviz/dfa/) series retains the four validated generation groups from the same file as the original Boomer chart. Changes in shares cannot distinguish gifts and inheritances from relative saving or repricing. The international panel has 10 five-year comparisons per country. Subtract country and period means and add the grand mean to both variables before correlating residuals. The reversed timing check pairs subsequent aging with prior growth. The existing Boomer specification and predictive benchmark are unchanged.
* The [Retirement Income Stress Lab](../web/js/income.js) uses beginning-of-year withdrawals. See the [original withdrawal tests](../tests/roadmap.test.mjs) and [household cases](../tests/income.test.mjs).
* Personal scenarios and pinned indicator IDs stay in the current browser profile. Site storage can be read by other users of that profile. No scenario input goes into a navigation URL. The watchlist applies existing freshness and publication restrictions.

## Household spending in retirement

The retirement start and plan end are inclusive. A new example starts next calendar year and runs for 30 years. The historical market period is chosen separately. For example, a 2035–2064 plan using 1966–1995 markets applies 1966 returns to 2035 and 1995 returns to 2064. Enter the balance and budget at retirement. The lab does not project the intervening working years or forecast future returns.

Saved scenarios retain the historical `start` and duration in `years`. The additional `planStart` field defaults to the original start for older scenarios. Annual paths report the household calendar in `year` and the source year in `marketYear`. Historical comparisons and rankings still identify actual market periods. If a longer plan no longer fits the selected markets, choose another complete historical period. A replay never loops or invents returns.

The initial annual budget combines essentials and flexible spending. For a new example and for older saved plans, 90% of the initial amount is assigned to essentials. This illustrative split leaves the existing total unchanged. Both parts can be edited. Each historical start uses the same initial purchasing power, balance, duration and payment delays. Comparing starts isolates market timing and the selected inflation path. It does not simulate extra contributions from continuing to work.

Each rule sets the budget before benefits. The percentage rule and guardrail thresholds use the initial total budget divided by the entire starting portfolio. After the chosen delay in whole retirement years, Social Security and pension estimates offset the budget before drawing from the portfolio. Indexed amounts follow cumulative inflation from the retirement date, including the delay. Fixed amounts are nominal. Benefits above a reduced budget can restore spending to the original real target. Remaining surplus is excluded. The model does not calculate benefit eligibility, taxes or fees.

The opening reserve equals the first net portfolio request times reserve years. It earns the Treasury bill proxy, pays first and is never replenished. Remaining investments rebalance annually. Returns and inflation apply after payments. A depleted portfolio can still receive benefits.

Yearly paths export nominal opening balance, requested and paid withdrawals, Social Security, pension payments, closing balance and cash. Real fields use starting-year dollars. `realPaid` is the portfolio withdrawal, `incomeUsed` is benefit income spent and `spending` is their sum. `gap` is the positive difference between essential costs and spending, or zero. The largest monthly shortfall is the largest annual essential gap divided by twelve. Runs of consecutive years below essentials and below the full budget are counted separately. Overlapping windows are historical observations and cannot estimate future probabilities.

### Explaining spending cuts

The yearly export splits the gap below the full inflation-adjusted budget (`cut`) into two parts. First, `ruleCut` measures how far planned spending with available benefits would fall below the budget if all requested withdrawals were paid. Second, `unfundedCut` measures the remaining gap due to insufficient assets. A missed increase above the original budget is excluded. Separately, `gap` counts only unpaid essentials. Adding it to the two components would count those dollars twice. The lab groups consecutive annual cuts into stretches and highlights the largest cumulative loss. Recovering the full budget ends a stretch.

### Comparing plans

Save a retirement scenario in this browser, then change any input or open a second one and choose the saved plan to compare. The saved values remain fixed while the current plan changes. The two selected replays may have different dates. For equal durations, the export also pairs every complete period by calendar start and end, regardless of how the two runs rank. Each plan is tested against its own essential budget. For different durations the lab omits matched counts. The print view includes only the current results and optional selected comparison. Printed copies and downloads contain household figures.

## Source operations

The scheduled exporter requests all 12 [ECB reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) in one SDMX series key. A single transport failure can affect the complete panel. At most three attempts are allowed for transient failures. Redirects, invalid row identity, date or unit, authorization failures and rate limits have no fallback. A missing peer leaves its own pair empty. Missing USD removes all dependent crosses. The observation calendar, receipt checks, same-day intersection and freshness rules are unchanged. The existing deployment and [health workflow](../.github/workflows/health.yml) monitor the result.

For outstanding access questions see [the publisher-specific rights plan](DATA_AVAILABILITY.md). No permission flag was changed.

## Comparing visits and replaying matches

The Overview compares fresh, published observations with the previous visit in this browser. Same-date changes are labelled as revisions. A reversal requires opposite nonzero directions and a newer observation date. Missing baselines, older dates, changed units or transformations and publication holds cannot produce a change. SOFR and DFF stay in their existing attributed views. The history comparison uses at least 12 strictly earlier observations from the selected chart. An extreme is higher or lower than at least 90% of that sample. These are descriptive comparisons. Saved household balances remain hidden until the 2022 example is requested.

The Historical Lookalikes allocation table replays complete windows beginning in January after each match. It uses the highlighted mix, balance and real or nominal basis. The reference quarter and available yearly data bound each window. The original single-year replay remains available separately.

## Retirement experiments

The [experiments](../web/js/experiments.js) reuse the retirement engine. The spending grid tries the current budget, essentials alone where positive and twenty annual increments above essentials. The default increment is 0.25% of the opening portfolio rounded to whole dollars, with a one-dollar minimum. The highest qualifying tested amount is specific to this grid, budget, reserve, withdrawal rule and range of overlapping starts. There is no claim of a global optimum or future safety.

* Work for one, three or five more years when at least one retirement year remains. The final year stays fixed. Apply the investment mix before adding each year-end contribution in real dollars. No pre-retirement withdrawal or benefit saving is assumed. Benefit dates stay fixed. Deflate fixed benefits to the new start and initialize the separate reserve at retirement.
* Compare a different Social Security delay and amount supplied by the user. No statutory claiming factors are inferred.
* Reverse the first five annual asset return vectors, or the whole period if shorter. Keep inflation dates fixed. The opening ranking uses real cumulative investment returns before withdrawals and reserves.
* Raise inflation on essentials by the supplied number of percentage points. Each year multiply real essential costs by one plus the extra rate divided by one plus baseline inflation. Hold payments fixed and allocate them to essentials first.
* Test complete 20-, 30-, 40- and 50-year durations. If the selected retirement is too recent, only complete historical counts appear for that duration.

The household budget uses take-home pay. Housing includes loan principal and interest only once when linked. The expense shock changes other essentials. The monthly gap assumes all flexible spending is cut first. Coverage divides savings by the gap, without investment returns. The optional transfer multiplies stressed monthly expenses by twelve and preserves the other retirement inputs.
