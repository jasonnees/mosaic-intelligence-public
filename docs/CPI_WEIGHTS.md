# CPI contribution coverage

Each row in engine/macro_components.py uses U.S. city average CPI-U relative importance in December, in percent. Use the basket in effect the following January. Consulted December 27, 2026.

For 2004–2019 the source is the [BLS January release archive](https://www.bls.gov/bls/news-release/cpi.htm). Read the preceding December relative importance column for CPI-U, including the special indexes for groups absent from the summary table. For 2020–2025 use [BLS Table 1](https://www.bls.gov/cpi/tables/relative-importance/) with the newer spending weights when multiple tables exist. Exclude CPI-W and chained CPI.

The eight columns follow the series order in CPI_GROUPS. They cover food and beverages, housing, apparel, transportation, medical care, recreation, education and communication, and other goods and services. Published shares are rounded. Preserve their values and show the difference from headline CPI separately.

December 2004 weights support monthly effects from January 2005 and 12-month effects from December 2005, subject to available indexes. A 12-month change crossing December uses each year's weights on its own segment. Missing endpoints or December pivots withhold the affected estimate. The optional October 2025 interpolation remains separately labeled. Add another verified row when the next basket is released. Do not extend the last basket forward.

| December | BLS source |
| --- | --- |
| 2004 | [January 2005 CPI release](https://www.bls.gov/news.release/history/cpi_02232005.txt) |
| 2005 | [January 2006 CPI release](https://www.bls.gov/news.release/history/cpi_02222006.txt) |
| 2006 | [January 2007 CPI release](https://www.bls.gov/news.release/history/cpi_02212007.txt) |
| 2007 | [January 2008 CPI release](https://www.bls.gov/news.release/archives/cpi_02202008.htm) |
| 2008 | [January 2009 CPI release](https://www.bls.gov/news.release/archives/cpi_02202009.htm) |
| 2009 | [January 2010 CPI release](https://www.bls.gov/news.release/archives/cpi_02192010.htm) |
| 2010 | [January 2011 CPI release](https://www.bls.gov/news.release/archives/cpi_02172011.htm) |
| 2011 | [January 2012 CPI release](https://www.bls.gov/news.release/archives/cpi_02172012.htm) |
| 2012 | [January 2013 CPI release](https://www.bls.gov/news.release/archives/cpi_02212013.htm) |
| 2013 | [January 2014 CPI release](https://www.bls.gov/news.release/archives/cpi_02202014.htm) |
| 2014 | [January 2015 CPI release](https://www.bls.gov/news.release/archives/cpi_02262015.htm) |
| 2015 | [January 2016 CPI release](https://www.bls.gov/news.release/archives/cpi_02192016.htm) |
| 2016 | [January 2017 CPI release](https://www.bls.gov/news.release/archives/cpi_02152017.htm) |
| 2017 | [January 2018 CPI release](https://www.bls.gov/news.release/archives/cpi_02142018.htm) |
| 2018 | [January 2019 CPI release](https://www.bls.gov/news.release/archives/cpi_02132019.htm) |
| 2019 | [January 2020 CPI release](https://www.bls.gov/news.release/archives/cpi_02132020.htm) |
| 2020 | [December 2020 relative importance](https://www.bls.gov/cpi/tables/relative-importance/2020.htm) |
| 2021 | [December 2021 relative importance](https://www.bls.gov/cpi/tables/relative-importance/2021.htm) |
| 2022 | [December 2022 relative importance](https://www.bls.gov/cpi/tables/relative-importance/2022.htm) |
| 2023 | [December 2023 relative importance](https://www.bls.gov/cpi/tables/relative-importance/2023.htm) |
| 2024 | [December 2024 relative importance](https://www.bls.gov/cpi/tables/relative-importance/2024.htm) |
| 2025 | [December 2025 relative importance](https://www.bls.gov/cpi/tables/relative-importance/2025.htm) |
