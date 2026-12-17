# NY Fed reference-rate source notices — 2026-12-17

The [New York Fed Terms of Use](https://www.newyorkfed.org/privacy/termsofuse),
under Reference Rates, explicitly allow use and distribution of its reference
rates subject to required presentation notices and the other terms. This is a
source-specific attribution correction, not a publication-rights hold or an
assessment of legal liability. No new source retrieval, source observation,
substitute estimate, watch rule, core inventory, 65-feed minimum, or change in
the ten existing publication holds is part of this correction.

- [SOFR](https://fred.stlouisfed.org/series/SOFR) identifies the Federal Reserve
  Bank of New York as its source. The [publisher's SOFR definition](https://www.newyorkfed.org/markets/reference-rates/sofr)
  and Terms of Use qualify the public rate output; the Terms identify DTCC
  Solutions LLC's licensed underlying inputs. Permission to use the published
  rate is not permission to obtain or redistribute those underlying inputs.
- [DFF](https://fred.stlouisfed.org/series/DFF) identifies the **Federal Reserve
  Board's H.15 release via FRED**, not a direct NY Fed download. H.15
  [footnote 1](https://www.federalreserve.gov/releases/h15/) identifies the
  change on March 1, 2016 to the effective federal funds rate (EFFR) based on
  the volume-weighted median of FR 2420 transactions; the [New York Fed's
  EFFR definition](https://www.newyorkfed.org/markets/reference-rates/effr)
  specifies the same methodology. Apply the reference-rate notice
  conservatively to DFF, including mixed-period historical displays, while
  preserving the Board/H.15/FRED source and historic method. DFF is a daily,
  seven-day FRED series; the NY Fed's direct EFFR is published for the prior
  business day. H.15's pre-break measure was the volume-weighted mean of
  brokered trades, not the later FR 2420 median. This does not
  characterize every historical DFF observation as a directly retrieved NY Fed
  reference-rate value.

For both rates, use the publisher's reference-rate notice template, completed
with the name of the applicable rate, Mosaic Income, and the endorsement
alternative in the template. Exact notice text is maintained in the dedicated
reference-rate source metadata and fixed client module. The visible product
notice and presentation-adjacent notices remain outside collapsible details.
Source terms, rate definitions, and source lineage accompany applicable
catalog, indicator, history and evidence downloads. The browser adds the reviewed
metadata even for a cached pre-notice release. Standalone plot-image exports
are disabled only for these two rates because they would detach the mandatory
notice from the chart; normal chart viewing and attributed history/evidence
CSV remain available. Other chart controls and downloads are unchanged.

Existing immutable historical archives, already-issued vintages, earlier
deployments, Git objects, and external caches are not rewritten or represented
as erased. The current public release receives metadata without changing its
retained observation values, provenance, generation, and scope. Future
publications and vintage outputs carry the relevant notice. Verification
includes exact source metadata, relevant presentation and CSV paths, no
changes to held data, and the normal release/CI gates.

For a code-only checkpoint replay on the checked-in **legacy** snapshot,
apply the patch and run `python scripts/add_nyfed_reference_notices.py`.
It verifies the existing manifest, annotates only the four applicable
canonical JSON files, updates their digests, and preserves unrelated bytes.
It deliberately refuses an already release-addressed generation: the normal
exporter constructs new notice-bearing canonical and addressed payloads for
a new generation instead. The source archive manifest receives a metadata-only
DFF annotation; compressed historical file bytes and their digests stay intact.

The separate NY Fed terms for a product or service named or described using
a reference-rate acronym do not change Mosaic Income's generic product name
or product description. The rate names here identify source series, not a
claimed affiliation or a rate-branded service.
