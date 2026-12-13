# Mosaic Cycles & Waves: Preregistered Research Plan

**Version:** 0.1  
**Plan date:** 2026-12-13  
**Status:** Locked before JST workbook retrieval or cycle scans  
**Dataset:** Jordà–Schularick–Taylor Macrohistory Database, Release 6  
**Intended page:** “Cycles & waves (experimental)” at Mosaic Income  
**Purpose:** Research recurring financial conditions with variable duration and test whether those conditions add useful historical information.

## Scope and licence

This is exploratory, noncommercial research on a personal website. The JST workbook will be downloaded at build time into temporary storage. It will not be checked into the public repository or served to visitors. The page may publish only derived, aggregated statistics after the exact source version has been hash-pinned. All JST-derived analysis and statistics will be attributed and shared under CC BY-NC-SA 4.0. The database consultation date and SHA-256 will be published with the results. No JST-based reading will feed Macro Watch, and this project will not report a current state.

The source authors describe Release 6 as 48 annual variables for 18 advanced economies since 1870. These are source-level coverage claims, not an assertion that every country-variable pair spans the same years. The loaded workbook must determine the actual endpoints, missingness, sample sizes, and analyzable variable set.

## Questions and hypotheses

1. **Calibration.** Can the published Schularick–Taylor credit-growth crisis result be reproduced on its original sample, outcome definition, and specification?
2. **Variable-duration states.** Do the predeclared financial composites form recurring country-year states whose durations vary?
3. **Global wave.** Does the share of countries in each state show meaningful synchronization after accounting for shared time shocks?
4. **Incremental value.** Do states add out-of-sample information about systemic-crisis risk and forward real returns beyond credit growth alone and the unconditional baseline?
5. **Fixed periodicity.** Do any spectral peaks in predeclared analysis bands exceed red-noise expectations after correcting for all searched periods?
6. **Irregular waves.** Do wavelets and turning-point dating show financial activity that changes in duration and amplitude over time?
7. **Crisis timing.** Do crisis dates cluster by state or phase, and does crisis hazard change with elapsed time since the last crisis?

These questions are hypotheses, not expected findings. Results may be supported, not supported, or untestable. Null and failed calibration results will remain on the page.

## Locked sample and holdout

- **Unit:** country-year, using the database's documented country, date, variable, and crisis definitions.
- **Coverage audit:** before modeling, enumerate the actual first and last year and non-missing count for every country-variable pair. Publish aggregate coverage only. Exclude a country-variable series from modeling when it has fewer than 20 non-missing annual observations; report every exclusion and reason.
- **Development sample:** years through 1974.
- **Locked evaluation sample:** 1975 through the latest verified source year. No re-tuning after viewing evaluation results.
- **Calibration sample:** exactly the countries and years in the published Schularick–Taylor specification, as far as the Release 6 data permit. Any inability to match the original definitions or sample makes calibration “not reproduced,” not an invitation to substitute a convenient variant.
- **Country dependence:** countries are not treated as independent replications. All uncertainty estimates preserve shared time shocks as well as country clusters.

## Six predeclared composites

The 48 analytical fields are inventoried and assigned to one of six predictors or the crisis outcome. Country/year identifiers, the obsolete crisis coding, the trilemma instrument, and five interpolation flags are support fields, not analytical fields. A predictor may enter only one composite. The systemic financial-crisis dummy is the outcome and is never a predictor.

| Composite | Variables assigned from the JST overview |
| --- | --- |
| Credit and leverage | Total non-financial private-sector loans; mortgage loans; household loans; business loans; corporate debt |
| Asset valuation and returns | House-price index; equity, housing, government-bond, and bill returns and their component yields; risky, safe, and overall-wealth returns |
| Real activity | Nominal GDP; real GDP per capita (PPP and index); real consumption per capita; investment-to-GDP ratio; population; unemployment; wages |
| External balance and exchange regime | Current account; imports; exports; USD exchange rate; peg, strict peg, peg type, and peg base |
| Fiscal and monetary stance | Government revenue and expenditure; public debt-to-GDP; consumer prices; narrow and broad money where documented as monetary aggregates; short- and long-term interest rates |
| Bank balance-sheet fragility | Capital ratio; loan-to-deposit ratio; noncore funding ratio |
| Crisis outcome (not a predictor) | Systemic financial-crisis dummy |

Before constructing composites, map the workbook's exact variable labels to this table using the R6 documentation. Publish the mapping and any omitted fields. If a documented series does not fit the stated definitions, do not silently remap it after seeing results; record the decision in the trial log before analysis.

## Transformations and missing data

1. Use the author's units and documented definitions. Nominal levels are not compared across currencies; use within-country changes or ratios where required by the published definition.
2. Use annual growth for level series where a growth measure is needed. Do not calculate growth across gaps or across documented series breaks.
3. Normalize each component within country using mean and standard deviation estimated from the training observations available at that point. Report a median/MAD sensitivity. Never use full-sample normalization for a historical state.
4. Average the available standardized components within each composite-year when at least half of its eligible component series are observed. Otherwise mark the composite missing. Report coverage beside every result; do not interpolate across unobserved spans.
5. The crisis indicator is kept separate as the event outcome. No crisis-year or future variable may leak into the predictor construction.

## Models, tests, and scoring

### Calibration

Recreate the published credit-growth specification, including sample, crisis outcome, horizon, and model form. Report the original paper's benchmark metrics beside the reproduction and list data-definition deviations. Do not proceed to confirmatory claims if a material discrepancy cannot be resolved from the published source.

### Variable-duration states

Estimate state models only on the development sample. Use a hidden semi-Markov model with explicit durations and six predeclared composite inputs. Select the number of states by BIC on the development sample only, comparing 2–5 states. Log all attempted specifications. State interpretation is descriptive and occurs after estimation.

Historical one-sided readings are computed only from information available up to that year; no centered/two-sided filter or full-sample state assignment may be used in an evaluation claim. In the locked evaluation, fit/update using expanding history and score the next observation or predeclared forward horizon. Mark years without sufficient input coverage unavailable.

### Periodicity and irregular waves

- Analyze annual growth rates and one-sided filtered composite series, not the two-sided Hodrick–Prescott filter as the primary detector.
- Evaluate spectra in the predeclared short (2–8 year) and medium (8–32 year) bands. Slow trends are descriptive only. Do not nominate a preferred period before testing.
- Compare peaks with simulated AR(1) red-noise series using parameters estimated on the development sample. Correct significance for the full number of period bins searched.
- Use wavelets as a secondary test for frequency content that changes over time. Report boundary effects and minimum usable span.
- Date credit and house-price turning points using documented rules fixed before evaluation. Report duration and amplitude distributions, not one “cycle length.”

### Crisis phase and hazard

Fold coded crisis years onto state/phase only after the state model is locked. Compare phase concentration with a uniform-phase null and compare inter-crisis gaps with a memoryless process. Report country and time dependence. These are descriptive tests; phase association alone is not predictive evidence.

### Out-of-sample value

- **Primary outcomes:** systemic-crisis occurrence and forward real returns on equity, housing, government bonds, and bills at 1-, 5-, and 10-year horizons when data coverage permits.
- **Comparators:** unconditional historical outcome rate/return and a credit-growth-only model.
- **Candidate model:** the same credit baseline plus lagged phase/state and composite information. Keep predictors lagged and identically available to both models.
- **Evaluation:** expanding-window estimates; report AUC, Brier score, calibration, return ranges, and drawdowns. No single metric will be used alone to claim usefulness.
- **Uncertainty:** two-way resampling by country and contiguous 5-year time blocks. Because the panel is small and heavily exposed to common shocks, report wide intervals and the number of independent blocks.

## Robustness and research log

Run the primary specification and the following predeclared sensitivities: exclude the World War I and World War II years as defined in the source documentation; split the historical description at 1945; exclude the United States; and leave one country out. Use median/MAD scaling as a separate sensitivity. Record every attempted model, parameter set, inclusion rule, code revision, and result, including failed and null trials. Do not replace an unfavorable primary result with a sensitivity result.

## Decision rules

- **Supported:** direction and minimum performance criteria were specified before evaluation, calibration passed, the evaluation estimate is better than both comparators, and uncertainty intervals rule out no improvement for the primary metric. Report all metrics and limitations.
- **Not supported:** a valid test ran, but its preregistered criterion was not met.
- **Untestable:** source coverage, event count, or model identification is insufficient to estimate the test reliably.
- **Pending:** a required data or compute step has not run. Pending is not a result and must not be labeled supported or not supported.

Numerical minimum-effect thresholds for out-of-sample performance will be fixed after the calibration implementation is reviewed and before opening the locked evaluation sample. If the benchmark cannot be reproduced, no threshold selection or cycle scan will be used to make a positive claim.

## Known limits

Annual data cannot validate day- or month-level turning-point claims. The countries share global shocks, so 18 countries do not provide 18 independent histories. The sample covers advanced economies and excludes major emerging markets. JST has no direct sentiment series; credit booms and compressed risk premia are financial proxies, not observed psychology. Any use of current data would need separate sources, licenses, and a separately validated splice.

## Source and required attribution

The source is the [JST Macrohistory Database](https://www.macrohistory.net/database/), Release 6. Consulted December 13, 2026. The authors request explicit consultation dates because the statistics are revised.

Required database citation: Òscar Jordà, Moritz Schularick, and Alan M. Taylor (2017), “Macrofinancial History and the New Business Cycle Facts,” *NBER Macroeconomics Annual 2016*, volume 31.

For returns: Òscar Jordà, Katharina Knoll, Dmitry Kuvshinov, Moritz Schularick, and Alan M. Taylor (2019), “The Rate of Return on Everything, 1870–2015,” *Quarterly Journal of Economics*, 134(3), 1225–1298.

For bank balance-sheet ratios: Òscar Jordà, Björn Richter, Moritz Schularick, and Alan M. Taylor (2021), “Bank Capital Redux: Solvency, Liquidity, and Crisis,” *Review of Economic Studies*, 88(1), 260–286.

The source's detailed license and notices are at https://creativecommons.org/licenses/by-nc-sa/4.0/ and https://www.macrohistory.net/database/licence-terms/.


## Source-schema audit note

On December 13, 2026, the locked Release 6 workbook was downloaded to temporary CI storage and inspected after this plan was written. It contains 2,718 country-year rows for 18 countries from 1870 through 2020, with no duplicate country-year keys. The workbook includes auxiliary fields in addition to the 48 analytical variables listed by the authors. The audit excludes identifiers, the prior-release crisis dummy, the JST trilemma instrument, and interpolation flags from the 48-variable analytic count. This is a schema reconciliation only; no outcomes, cycles, or model results were examined. SHA-256: `c1bb91fe56ea50d4f27af5c0fc897d481e89ae38ce41eaecab62134c9354981d`.
