# U.S. Treasury nominal and real yield curves

Source and interpretation (qualified December 15, 2026):

- U.S. Department of the Treasury, official [daily par yields / par real yields](https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics). Treasury-produced curve rates, not third-party quote data; government-published figures are attributed and free, and Treasury provides [CSV archives explicitly for data import](https://home.treasury.gov/interest-rates-data-csv-archive/). No account, credentials, paid service, or redistribution of the underlying indicative price inputs is involved.
- [Methodology](https://home.treasury.gov/policy-issues/treasury-borrowing/interest-rate-statistics/treasury-yield-curve-methodology): par curve modeled by Treasury from indicative closing bid prices; typically published by 6 p.m. ET on trading days, may be delayed. These are annualized bond-equivalent percentage yields at fixed maturities, not individual securities’ yields, investment returns, APYs, zero-coupon spot rates, or trade signals. Nominal CMTs are floored at zero by Treasury; real TIPS par yields may be negative.
- New context only: 14 nominal maturities (1 month to 30 years) and 5 real maturities (5 to 30 years), current and preceding calendar-year official CSV. Don't substitute these data for the existing isolated FRED series/watch rules. Compare only maturity yields from the same actual row. The two curves have independently stated dates, no subtraction presented as projected inflation. Past-tenor comparison is the previous date at/before the 30-day target within 7 days; no forward-fill, interpolated date, or invented row.
- Operational freshness budget: 7 calendar days, inclusive, to accommodate holidays and weekends. This is not a promised publication time or calendar-specific release test. An expired published snapshot, missing latest row, failed current-year request, or incomplete latest row cannot be labeled current; prior-year history failure is separate. In January, a verifiably header-only new annual file (if Treasury publishes it) can coexist with a recently observed previous-year row. Current-year request failures never make old readings current. Prior-year retrieval is independent and a missing file does not suppress a valid newer curve.
- Manifest marker `treasury_curve_schema: 1` independently requires `treasury-curve.json` in manifest and catalog; historical releases without marker remain readable. Every file is digest-checked and each row independently validated; missing, invalid, future dates, duplicated observations and nonfinite values fail closed or remain explicitly unavailable. Context status does not modify core 77-feed requirements, prior research context thresholds, or rules.

## Source verification

Actual direct HTTPS downloads below, checked Dec 15, 2026. These are dated observations from source bytes, not fixture values, and may be revised:

| Annual file | SHA-256 | Latest observed facts |
| --- | --- | --- |
| [2026 nominal CSV](https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/2026/all?type=daily_treasury_yield_curve&field_tdr_date_value=2026&page&_format=csv) | `d69d0e462a5e7754cacc3be2222af14090a8e1e9cdf893835f49238fd4acf48e` | Dec 15: 3m 4.39%, 2y 4.67%, 10y 4.84%, 30y 5.24% |
| [2026 real CSV](https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/2026/all?type=daily_treasury_real_yield_curve&field_tdr_date_value=2026&page&_format=csv) | `42ccbf0eb5feed39dc262012129bfa66b1bfd7f77b5b947a225f1c3d49c41a36` | Dec 15: 5y 2.63%, 10y 2.77%, 30y 3.16% |
| [2025 nominal CSV](https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/2025/all?type=daily_treasury_yield_curve&field_tdr_date_value=2025&page&_format=csv) | `cf2fa3da7f160384b63d2ead698532b1d76cd9f789ce4911e2304db85b14e6d5` | Jan 2 1.5-month yield is absent; preserve null because benchmark began Feb 18 |
| [2025 real CSV](https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/2025/all?type=daily_treasury_real_yield_curve&field_tdr_date_value=2025&page&_format=csv) | `d3d3131c41e1f93f4661d227ce7079049d51888b395aaff863b6ad8e08838b64` | Dec 31 2025 10y 1.93% |

Source observation timestamps differ from download timestamps. Treasury's rate page may carry a publisher date, but the CSV itself does not establish publication time; no exact publication timestamp is inferred from file retrieval.

### Long-end historical yield-gap context

The nominal 30-year minus 5-year Treasury constant-maturity yield gap uses only
the Federal Reserve Board's daily H.15 series [DGS30](https://fred.stlouisfed.org/series/DGS30)
and [DGS5](https://fred.stlouisfed.org/series/DGS5), via FRED (public domain,
citation requested; units percent per annum, not seasonally adjusted). These
are synthetic constant-maturity yields on nominal Treasury securities, not
investment total returns. The difference is a curve slope, not a modeled term
premium or fair value.

The fixed comparison starts March 2006, the first full calendar month after
DGS30 was reintroduced February 9, 2006. FRED's DGS30 metadata documents cessation February 18, 2002 through
February 8, 2006, but its public CSV and the existing Mosaic series both
include observations in that interval. Their interpretation is unresolved;
published values are retained in the indicator's historical chart and
download, and all pre-March 2006 observations are excluded from this comparison.
No observation is interpolated across a gap.
Use the last date where both published yields are present within seven
calendar days of each prior month end, excluding the latest observation month.
Rank the current gap by the share of prior gaps below it plus half the share
tied (midrank). Report the prior median and actual sample count/date bounds.
Basis points are derived from reported one-basis-point-precision yields.
Current readings must be fresh, exact matches to the catalog, same date and
generation; missing or malformed rows, any missing benchmark month, or stale
or mismatched releases withhold the comparison.
