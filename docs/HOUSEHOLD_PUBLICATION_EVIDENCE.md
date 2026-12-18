# Household publisher release evidence

Observation period, archive retrieval and the period advertised by the publisher are separate facts. Neither a webpage's generic update date nor its HTTP response metadata establishes when a particular dataset was published.

After each refresh, the exporter checks the publisher page as follows:

* [FHFA National Mortgage Database](https://www.fhfa.gov/data/nmdb): match the exact national/census-area quarterly ZIP link to its table's “Release Date” cell and its quarterly coverage heading. Use day precision.
* [CFPB mortgage performance downloads](https://www.consumerfinance.gov/data-research/mortgage-performance-trends/download-the-data/): match the selected state CSV link to the table with the corresponding publication footnote. Preserve month precision; do not invent a day within the month.
* BIS release publications are not inferred; this feature does not assess them.

The downloaded archive's SHA-256 and retrieval time remain in existing context fields. The additive `release_evidence` object records the separate page digest, retrieval time, labelled publication (day or month precision), publisher-listed reference-period end, and comparison status. The legacy nullable `publication_date` is not populated from a listing; it would imply a stronger claim about the downloaded artifact itself.

| Comparison | Interpretation |
|---|---|
| matched | Downloaded archive's final reference period matches publisher listing at capture. The last usable observation can still be old or suppressed. |
| mismatch | Listing and archive reference periods differ. Requires review; does not establish which party is stale. |
| unverified_archive | Listing verified but archive unavailable or rejected. |
| unknown | Listing could not be independently verified, including missing/changed markup and offline preview. |

A matched listing never clears a warning caused by an old observation, a suppressed latest period, an unavailable archive, or an expired snapshot. Existing 180/210-day freshness budgets and core gates are unchanged. Confirmed listing/file discrepancies produce a context freshness warning with an alert, not a new hard deployment gate. Unknown listing status is diagnostic metadata; it never claims an outage or publisher delay. Browser headline summaries withhold current ARM exposure if the relevant listing and file disagree.

## Source verification, December 15, 2026 (CST)

The following publisher pages were actually retrieved and parsed. These are dated evidence, not hard-coded parser inputs or future publication schedules.

| Publisher | File category | Publisher label | Coverage |
|---|---|---|---|
| FHFA | New originations, quarterly | 2026-09-30 | 2025-12-31 |
| FHFA | Outstanding, quarterly | 2026-09-30 | 2026-06-30 |
| CFPB | 30–89 and 90+ day delinquency, monthly | 2026-11 | 2026-03-31 |

Initial retrieved publisher page digests: FHFA `e98d33e50ebeb93402cac29ca4d99d11fc05ee0e8d0950412b9b2f41db178b3e`; CFPB `90d90a1f8c1ae70cc4965309670db54e63af3b52ea9869a2b4da43737775da6f`. Webpage content can change without a data revision. The feature stores hashes and extracted metadata, not the publisher page HTML.

Do not interpret matching coverage as proof no newer release exists or as evidence of the original release vintage. It means the observed final archive period matches a publisher-listed period at the recorded page retrieval time.

## Historical readings in the interface

Rechecked December 18, 2026. FHFA new originations still ended in December 2025. Its separate outstanding loan release cannot extend the origination series. Both CFPB delinquency downloads ended in March 2026. The publisher gives only a month for the November publication.

Household and Data health group these four readings by publisher, observation date and publication date when they exceed their 210-day FHFA or 180-day CFPB window. Grouping requires an unexpired release, recent source checks, a recognized publisher listing with a digest, matching coverage and a finite value for the listed final period. The age status remains late in diagnostics. Missing data, a suppressed final value, a mismatch or an unverified listing still gets a separate warning. No missing months or quarters are filled.
