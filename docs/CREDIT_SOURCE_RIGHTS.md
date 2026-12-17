# Credit source publication hold (2026-12-16)

The two ICE option-adjusted spread series remain explicitly listed in the
77-series core catalog, but public values and histories are withheld:

- [BAMLC0A0CM — investment grade](https://fred.stlouisfed.org/series/BAMLC0A0CM)
- [BAMLH0A0HYM2 — high yield](https://fred.stlouisfed.org/series/BAMLH0A0HYM2)

Consulted Dec 16, 2026: the FRED series notes identify ICE ownership and
require ICE's prior written permission for reproduction and public distribution.
No such permission has been verified for Mosaic Income. Free public access and
noncommercial use are not substitutes for a license. The series also have a
three-year publisher history limit from April 2026. Do not use these series for
new historical exhibits, derived statistics, or substitutions.

The publication hold prevents even an archive/API retrieval; both catalog rows
contain reviewed metadata, no observation, no publisher retrieval timestamp
and no watch/direction assessment. The policy check time is the release
generation, not a source retrieval or date of a renewed license review.
Canonical and addressed histories contain only series identity, generation and
empty points. The browser also withholds these series if it encounters a prior
catalog during update propagation, with no history download or substitute.
Source links remain available. Other credit conditions are distinct measures.

See the later [equity and housing source review](MARKET_SOURCE_RIGHTS.md), which extends the same publication policy to four additional series.

The core inventory remains 77, with the same minimum of 65 successful live
feeds; the held series are **not** counted as successful. Missing observations
and alerting remain visible. Health additionally fails for any nonapproved
metadata or nonempty held series payload, including any raw/history field, in
canonical or addressed paths. Other checks and thresholds are unchanged.
This hold intentionally leaves a coverage warning until separately authorized
replacement or documented redistribution rights are established.

For deterministic correction of the checked-in historical static bundle, run
`python scripts/sanitize_credit_rights.py` on its existing verified manifest in
the isolated worktree. This preserves the generation and unaffected content,
recomputes changed digests and live-feed count, and can be replayed without
copying removed values into a patch checkpoint. Normal scheduled releases use
the staged exporter to produce empty paths and current metadata.

This is forward remediation only. Data already served, cached externally, or
present in previous Git history are not proven removed. Do not rewrite Git
history, purge caches, change infrastructure or erase historical artifacts as
part of this change. Current manifests and new publication must be independently
verified before claiming the active release is corrected; history/caches may
require separate owner-authorized handling. The research-vintage capture
allowlist does not contain either series. Do not change this hold without
documented permission and new independent review.
