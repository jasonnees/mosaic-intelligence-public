# Boomer Cycle — experiment v1 (December 21, 2026)

## Question and evidence standard

Istari Capital's [The Boomer Bubble](https://istari.capital/_astro/the-boomer-bubble.Dd7I_I20.pdf)
argues that a large cohort's accumulation, asset ownership and political support
for asset prices sustained a long regime, and that the unwinding could alter
markets. Mosaic tests measurable implications, not a fixed periodic clock,
political characterizations, specific crash date, or investment recommendation.

This specification is locked for subsequent updates; it is **retrospective** for
observations already available, not a genuine preregistered out-of-sample test.
No composite signal, forecast, causal claim or allocation recommendation.

## Implemented diagnostics

1. Ownership concentration: Federal Reserve Board Distributional Financial
   Accounts (DFA), generation shares quarterly from 1989 Q3. Plot Boomer
   (1946–1964) net worth, directly held corporate equities and mutual fund
   shares, real estate share. Report latest observation/retrieval, peak and
   change from peak and four quarters ago, all in percentage points. Shares are
   balance-sheet estimates, not sales, and can fall while dollar wealth rises.
   Persistent non-decline weakens a simple handoff mechanism. Levels and actual
   transactions / transfers are needed to assess liquidation.
2. Regime contrast: the proposed compact dates from 1987 through 2020; compare
   with the postwar pre-compact period 1946–1986 and 2021 through latest complete
   calendar-year portfolio data. No optimized break date. Using Mosaic's
   existing Damodaran annual dataset, compute geometric annual real stock and
   Treasury total returns and inflation. Real return = (1 + nominal)/(1 + CPI)
   minus 1. Report differences in percentage points and empirical percentile
   with every historical contiguous 34-year + equal-length transition window
   ending by 2020, including prewar history. Overlapping windows are not
   independent, and percentile is descriptive, not a significance test. Five
   post-2020 observations as of v1; rising real stock returns weaken a simple
   deterioration claim; falling real bond total returns are consistent with a
   rising-rate regime but are not themselves yields or causal evidence.
3. Incremental stock-return prediction: annual Q4 Boomer net worth share
   change in percentage points between t−3 and t−2 predicts year t real
   large-cap stock total return. Fit an intercept and slope by OLS to earlier
   target years only, refitting each year; baseline is the mean on exactly the
   same training rows. Hold evaluation start 2015, minimum 15 training years
   and 10 consecutive evaluation years through the last portfolio year. Show
   both RMSE values and most recent fitted slope. Flat predictor or incomplete
   coverage withholds results. No tuning, no target leakage, no real-time claim:
   DFA is a latest-revised dataset and includes estimates interpolated from SCF.
   A lower error is exploratory evidence only, failure to improve is evidence
   against the simple specification. Freeze the model before a prospective
   test, archive vintages and publish unsuccessful attempts.

## Next tests (not implemented)

- Fed SCF cohort panels (same-age cohorts), DFA dollar levels and revaluation
  decomposition, BEA saving and consumption, inheritance and pension/RMD
  data. Net worth share is not a measure of net portfolio sales.
- Census cohort population, labor force participation, housing listings,
  household formation and mortgage lock-in, with supply controls.
- Inflation, yields and real rates with monetary/fiscal policy, expected
  inflation, valuation and productivity controls; compare with aging peers
  (e.g. Japan, Germany) using harmonized country-year measures, lagged
  demographic variables, country and calendar effects, and time-clustered
  uncertainty. Age, cohort and time are linearly related; identification
  requires explicit assumptions. No demographic variable can determine a date
  of a market crash. Distinguish policy reaction to shocks from cohort influence.
- Estimate uncertainty with block resampling appropriate to slow-moving
  predictors, test sensitivity excluding crisis years, compare against
  valuation-based forecasts, use true archived vintages and freeze a future
  holdout. Log and adjust for multiple comparisons. Poterba (1998),
  [Population Age Structure and Asset Returns](https://www.nber.org/papers/w6774),
  found no robust return relationship; the slow decumulation of wealthy
  households and international capital flows are competing explanations.

## Sources and publication

- Board of Governors of the Federal Reserve System,
  [DFA overview](https://www.federalreserve.gov/releases/z1/dataviz/dfa/),
  [generation shares CSV](https://www.federalreserve.gov/releases/z1/dataviz/download/dfa-generation-shares.csv).
  The Board’s documented full-download ZIP is a fallback for the same exact generation-share CSV. Source publication cadence quarterly; the Board allocates Financial Accounts
  totals using SCF distribution estimates. Interpolated/forecast and revised
  quarterly values are not transactions. Generation is that of household
  reference person. Fed DFA's Millennial group includes those born 1981 or
  later. Net worth can be negative for other generations; checks verify all
  four groups and rounded shares total 100%. Only selected Boomer shares and
  retrieval date / source digest are exported; no microdata. Source failure
  explicitly withholds direct test, never fails unrelated risk indicators.
- Aswath Damodaran, NYU Stern,
  [Historical Returns](https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/histretSP.html).
  Existing Mosaic Portfolio Stress Lab archive, 1928–2025, source updated Jan
  2026; S&P 500 including dividends (pre-1957 large-cap index), modeled coupon
  and repricing return on 10-year Treasury, December/December CPI-U. The
  existing exporter verifies the CSV digest. This module does not redistribute
  any additional raw market-price data.
- Istari Capital paper is linked and summarized, not republished.
  Source review December 21, 2026.

The DFA snapshot is an independently revised historical research endpoint in
the release manifest. The data-health monitor verifies its manifest digest
without treating its availability as a live-risk quorum. An unavailable feed
does not prevent portfolio-only historical diagnostics. The page displays
warnings before results, latest observation, and explicit missing-data state.
