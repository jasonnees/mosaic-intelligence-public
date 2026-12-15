# Jordà–Schularick–Taylor Macrohistory page

The dedicated `JST Macrohistory` page is a source guide and research framework. It links to the official Macrofinance & Macrohistory Lab database and Release 6 documentation; it does not mirror the dataset files.

## Coverage and use

The publisher describes Release 6 as 48 annual variables for 18 advanced economies, with long-run coverage reaching back to 1870. Series coverage varies by country and year. The page lists the publisher's variable groups, cites its required research papers, identifies the non-commercial CC BY-NC-SA 4.0 terms, and records the consultation date.

Use this source as historical context for testing relationships among private credit, public debt, crisis dates, output, banks, and asset returns. Do not treat annual historical evidence as a real-time warning feed, a direct observation of mass psychology, or a fixed-cycle forecast. Revisions, varying country coverage, and historical interpolation should be considered when designing a test. Pre-register outcomes and test a claimed periodicity against appropriate baselines before drawing conclusions.

The database page remains separate from the automated Macro Watch feeds. The Macro Watch continues to publish current observations and source-level freshness status; the JST page links users to the publisher for data downloads.

## Required citations

For the database generally:

> Òscar Jordà, Moritz Schularick, and Alan M. Taylor. 2017. “Macrofinancial History and the New Business Cycle Facts.” *NBER Macroeconomics Annual 2016*, volume 31, edited by Martin Eichenbaum and Jonathan A. Parker. Chicago: University of Chicago Press. https://doi.org/10.1086/690241

For rates-of-return data:

> Òscar Jordà, Katharina Knoll, Dmitry Kuvshinov, Moritz Schularick, and Alan M. Taylor. 2019. “The Rate of Return on Everything, 1870–2015.” *Quarterly Journal of Economics*, 134(3), 1225–1298. https://doi.org/10.1093/qje/qjz012

For bank balance-sheet ratios:

> Òscar Jordà, Björn Richter, Moritz Schularick, and Alan M. Taylor. 2021. “Bank capital redux: solvency, liquidity, and crisis.” *Review of Economic Studies*, 88(1), 260–286. https://doi.org/10.1093/restud/rdaa040

Consult the official page before reuse. The publisher requires non-commercial use, attribution, and sharing adaptations under the same license. Users should record the date consulted because data can be revised.

## Source links

- Database and download page: <https://www.macrohistory.net/database/>
- Release 6 documentation: <https://www.macrohistory.net/app/download/9834516169/JST_documentationR6.pdf?t=1676279836>
- License: <https://creativecommons.org/licenses/by-nc-sa/4.0/>

Database and documentation consulted December 13, 2026; rechecked December 15, 2026. The pinned source audit on December 15 matched the workbook hash and confirmed 2,718 country-year rows for 18 economies, 1870–2020, 48 analytical variables, and no duplicate country-year keys. These are coverage diagnostics, not results of the seven empirical tests.

The deployed guide is available at `?view=jst`. The separate `?view=cycles` research page follows the [preregistered plan](CYCLES_WAVES_PREREGISTRATION.md). The [source lock](JST_SOURCE_LOCK.json) pins the approved workbook hash; build-time aggregate coverage metadata is not evidence that any cycle hypothesis has been tested. If the coverage audit is unavailable, incomplete, or does not match the lock, the research page withholds verified sample metrics. The historical research pages do not participate in live Macro Watch source quorums.
