# US equity case figures

On December 18, 2026, the [Kenneth R. French Data Library](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html) permitted academic-style charts, figures and summary statistics. It prohibited distributing the data, including within software, and reserved the right to withdraw permission. Recheck those terms before refreshing the figures.

Each case has two static PNGs and two summaries, one per time window. The public site contains no daily return observations, downloadable market history, point-level tooltips or vector paths for this series. Economic evidence downloads are separate. The catalog and history file must still pass the market history publication checks.

## Calculation

Use the [daily Fama/French three factors](https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/Data_Library/f-f_factors.html). Add RF to Mkt-RF in percentage points, then divide by 100. This estimates the value-weighted US stock market total return. The source rounds daily inputs and can revise history.

Use trading dates inside each inclusive case window in `engine/market_history_catalog.py`. The pre-stress view also excludes all dates on or after the stress start. Set the first close in each view to 100 and compound each subsequent daily return. Calculate drawdown relative to the highest close so far in that view. Report the first date of the deepest drawdown and the total return over the displayed dates. Shading marks the stress interval. The statistics cover the whole chart, including any lead-in and aftermath. All figures use revised history, including the pre-stress view.

## Offline build

The October 2026 archive contains 26,360 sessions from July 1, 1926 through October 30, 2026. SHA-256 is `22ddbe90cb8a14084074524f6c5c2b7d64f79ae31c7575143cefc0e68e0199fa`. The daily ZIP at the library changes over time. Store the original outside all public, build and repository directories. Never put it in CI or a deployment artifact.

Using a separate Python 3.11 environment with matplotlib 3.11.2 and Pillow 13.0.0, run the following from the repository root.

```sh
python scripts/render_market_figures.py /private/path/to/daily.zip
```

The generator rejects other file hashes. A new vintage requires a fresh review of source terms, dates, schema, digest, session count and chart labels. Keep only the PNGs referenced by the generated module. Run `python -m pytest tests/test_market_figures.py` in the project environment. Verify both windows for every case against an independent calculation and inspect the rendered charts before release.
