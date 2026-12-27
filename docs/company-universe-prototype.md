# SEC bulk research-universe extraction prototype

**Development-only workstream — not deployed and not part of the live Mosaic release.**
This offline prototype accepts a locally staged SEC Company Facts ZIP and an operator-reviewed issuer
list. It reuses Mosaic's annual filing parser and demonstrates scaling beyond serial issuer requests.
The tests use synthetic ZIPs (including a 500-issuer exercise), not a production SEC bulk archive.
No bulk download, Eulerpool request, external credential, GitHub write, market quote, or index-membership
claim is made by this prototype.

## Inputs and execution

Provide a locally staged official SEC archive from the SEC's
[EDGAR APIs documentation](https://www.sec.gov/search-filings/edgar-application-programming-interfaces),
which describes its nightly bulk data archive. The current expected source path is
[companyfacts.zip](https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip).
An operator must independently verify the source, actual archive snapshot date and access conditions before staging.
This extractor has no downloader or network calls.

The reviewed list has one row per **consolidated issuer**, not per share class, and an explicit source date
and public provenance URL. The issuer list is supplied by the operator and not independently verified for
membership in any third-party index. A ticker/CIK market mapping must be reviewed before inclusion.
Do not represent the example, its size, or an unverified list as the S&P 500. The sample below is fictitious
and illustrates input format only.

```json
{
  "schema": 1,
  "as_of": "2026-12-26",
  "provenance": {
    "name": "Operator-reviewed illustrative issuer list",
    "url": "https://example.com/research/universe"
  },
  "companies": [
    {"ticker": "AAA", "cik": 100},
    {"ticker": "BBB", "cik": 200}
  ]
}
```

Run in the shared workspace with Mosaic's Python engine checkout:

```bash
python engine/bulk_universe.py \
  --archive /approved/local/cache/companyfacts.zip \
  --archive-as-of YYYY-MM-DD \
  --universe /approved/local/reviewed-universe.json \
  --output /approved/local/staging/company-fundamentals.json
```

`--engine-dir` overrides the default repository engine path. The archive date is **operator-declared**,
not an independently authenticated ZIP timestamp or proof of publication time; filing facts after that day
are excluded. Company Facts may contain revised comparisons. This is not a vintage-safe backtest dataset.

Only exact root ZIP members named `CIK##########.json` are selected, and the issuer's response must match
the CIK. Missing or unverified members remain rows with null data and explicit errors; no previous issuer,
zero, convenience substitution or vendor datum fills a gap. The output includes the source archive and reviewed
list SHA-256, the exact per-issuer raw JSON digest, filing dates, accessions, tag-defined metrics and coverage.
A zero-coverage CLI run will not replace prior staged output. Integrity, traversal, size and time failures
abort the candidate before replacement. It never extracts path components to the local filesystem.

### Deliberate bounds

| Guard | Prototype constraint |
| --- | ---: |
| Reviewed universe bytes | 256 KiB |
| Reviewed issuers | 550 |
| Compressed source archive size | 4 GiB |
| ZIP central directory size | 64 MiB |
| ZIP member count | 75,000 |
| Selected uncompressed member | 25,000,000 bytes |
| Combined selected uncompressed member bytes | 3 GiB |
| Selected compression ratio | 500× |
| Offline extraction/hash run time target | 180 seconds |

ZIP64 metadata is bounded and validated before ZIP materialization; member paths, duplicate case-insensitive
names, links/special files and encrypted entries are rejected. Selected members must use supported storage
or DEFLATE compression and pass CRC/byte-count checks. The source file's identity is checked again after
extraction. The run deadline is cooperative (checked between blocks and member parses), not an OS preemption
guarantee; enforce a separate runner-level timeout as the outer guard. The 4 GiB archive / 3 GiB expanded-input
limits are engineering ceilings, not observed SEC archive sizes. Raise them only after reviewing an actual
archive manifest, resource usage and operating constraints.

## Recommended production integration and refresh plan

1. **Review the universe free of marketing assumptions.** Validate an authorized membership source and
   its as-of date, issuer identity, share-class/ADR mapping, excluded sectors, delistings and corporate actions.
   SEC submissions metadata can support current ticker-to-CIK validation, but cannot establish index
   membership. Do not scrape or redistribute a licensed list. Maintain a versioned reviewed mapping and a
   human-readable reason for changes. Avoid identifying a partial or issuer-deduplicated list as a benchmark.
2. **Separate source acquisition from the existing 20-minute public release workflow.** A dedicated scheduled
   job on a private runner can inspect the official source headers, enforce a hard download byte limit,
   use a registered organizational/contact User-Agent, and download at most one official archive to a temporary
   file when it changes. Respect SEC rate/access limits; stop after a 403 or 429 rather than rotating hosts
   or bypassing restrictions. Annual fundamentals support a modest refresh cadence (e.g., daily or less,
   factoring in filing season); nightly archive publication does not require every release to redownload.
   Start with a 10-minute acquisition budget in the separate job and measure actual runtime and byte size;
   any overrun preserves the prior approved cache.
3. **Retain compressed archives outside the public repository/site.** Cache validated archives under their
   actual content SHA-256, store official retrieval timestamp, ETag/Last-Modified if supplied, and declared
   source snapshot date. Use a lock and immutable cache path during extraction. Keep at most two accepted
   archives initially; apply the runner/storage quota and never delete the only verified copy during a failed
   refresh. Do not commit or deploy the full ZIP. A cache metadata pointer changes atomically after preflight
   and source validation.
4. **Run the bounded extractor independently.** Initially cap the research list at the prototype's 550 rows.
   Profile selected bytes, time, maximum resident memory and per-issuer coverage on a real, approved SEC
   archive. Allow approximately 180 seconds offline processing plus a separate 60-second watchdog margin
   only after measurement. Then tune workload/sharding or run asynchronously; do not silently relax limits to
   squeeze into the main deploy. Generate only annual fundamentals and tag evidence, not raw vendor data.
   The prototype's single staged JSON must be converted to the reviewed production release schema (including
   the actual dynamic universe contract, schema/version, validated shards if needed, and manifest digests).
5. **Add release and data-health acceptance gates.** Agree explicit coverage/freshness criteria before
   publishing; require exact mapping, source/hash/period validation, no stale-as-current presentation, and
   meaningful “missing / partial history / definition changed” statuses. Prefer separate issuer or sector
   shards if the payload harms browser startup. Maintain last verified release with its original dates rather
   than publishing old data as newly retrieved. Never block unrelated Macro Watch exports because an optional
   research source is unavailable; never quietly lower the accepted data-quality threshold.
6. **Add comparability before enlarging the screener.** Industrial free cash flow here is operating cash
   flow less issuer-reported cash capital expenditures. Tag scope can differ (PP&E vs productive assets
   including purchased software or intangible assets); suppress historical/relative comparisons across scope
   breaks, mismatched fiscal periods, currencies or insufficient data. Keep negative observations explicit.
   Diluted shares are reported-period denominators, not necessarily split-adjusted across filing vintages.
   Banks, insurers, REITs, foreign-currency issuers and acquisition-heavy businesses need separately reviewed
   accounting/valuation adapters. A TTM series requires an independently tested fiscal-quarter/YTD and
   annual-restatement join. Do not derive point-in-time performance from the current Company Facts archive.
7. **Keep prices and licenses separate.** Use manually entered market caps/shares while automatic quote
   rights are unresolved. Public-facing Eulerpool use, processing and static data/JSON access require written
   permission suited to the actual distribution architecture, not merely a personal research account; see
   [Eulerpool's licensing terms](https://eulerpool.com/financial-data-api/licensing). No bulk extractor is a
   workaround for those rights.

The prototype must not be merged unchanged: integrate the verified universe contract, data health, actual
archive timing/size measurements, source evidence and independent browser/CI checks before production.
A 500-row synthetic test demonstrates the algorithm, not real-world data coverage, licensed index
membership, actual archive performance or deploy readiness.

## Tests

```bash
python -m pytest -q tests/test_bulk_universe.py
```

No test uses the network. Security tests exercise malicious paths, duplicate identity and archive members,
bad CRC, archive metadata and decompression budgets, ZIP64, timeouts, malformed source facts and atomic
output preservation. One 500-issuer synthetic test checks bounded scalable iteration.
