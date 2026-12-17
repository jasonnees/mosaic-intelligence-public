# Equity and housing source publication holds (2026-12-16)

The four FRED series below remain listed as metadata in the 77-series inventory.
No owner permission for public redistribution was found in the repository.
The decision is a conservative publication policy, not a legal determination.

| Series | Evidence reviewed | Decision |
|---|---|---|
| [SP500](https://fred.stlouisfed.org/series/SP500) | S&P Dow Jones Indices' source notes explicitly prohibit reproduction without written permission; FRED tags it Pre-Approval Required. | Withhold |
| [DJIA](https://fred.stlouisfed.org/series/DJIA) | S&P Dow Jones Indices' source notes explicitly prohibit reproduction without written permission; FRED tags it Pre-Approval Required. | Withhold |
| [NASDAQCOM](https://fred.stlouisfed.org/series/NASDAQCOM) | Copyright Nasdaq OMX Group; FRED tags it Pre-Approval Required. | Withhold pending documented approval; tag-based precaution |
| [CSUSHPINSA](https://fred.stlouisfed.org/series/CSUSHPINSA) | S&P Dow Jones Indices' source notes describe FRED's permission, not Mosaic's; FRED tags it Pre-Approval Required. | Withhold pending documented approval; tag-based precaution |

Reviewed December 16, 2026. See also [FRED's copyright guidance](https://fred.stlouisfed.org/legal/),
[FRED's terms](https://fred.stlouisfed.org/legal/terms/), and [S&P DJI disclaimer](https://www.spglobal.com/spdji/en/disclaimers/).
Personal access and noncommercial educational exceptions are not evidence
of authorization for this public site's bulk redistribution. Citation-required
series, including VIX and Freddie Mac mortgage rates, carry a different FRED
label from these Pre-Approval Required records. A separately documented
[Cboe source review](VOLATILITY_SOURCE_RIGHTS.md) on December 17 now also holds VIX;
a further [Freddie Mac PMMS review](MORTGAGE_SOURCE_RIGHTS.md) on December 17 now also holds both mortgage-rate series pending verified full-history/CSV redistribution rights.
Ongoing direct-source rights and attribution review is needed.

The policy builds on the [ICE credit publication holds](CREDIT_SOURCE_RIGHTS.md),
bringing the total explicitly held to six as of December 16, 2026.
The subsequent [EIA spot-price holds](ENERGY_SOURCE_RIGHTS.md) and [VIX hold](VOLATILITY_SOURCE_RIGHTS.md)
on December 17 brought the total to ten; the two subsequent [PMMS holds](MORTGAGE_SOURCE_RIGHTS.md) bring it to twelve. The unchanged quorum is 65 of 77; at most 65 can now qualify, with no remaining margin for failure. A hold is not a successful feed, current signal, zero,
or inferred substitute. All four source histories, including any former raw
S&P 500 levels, and derived changes are omitted from new public releases.
The Overview shows the withheld equity coverage separately from other domains: all
four equity series, including VIX, are now unavailable and the VIX watch is unknown. Detail and CSV exports never provide a held
observation, chart, watch judgment, or computed value.

To correct the retained static bundle, replay the preexisting deterministic
sanitizer from the candidate repository (no source retrieval):

```sh
python scripts/sanitize_credit_rights.py
```

The sanitizer validates the existing manifest/digests before replacing affected
catalog rows and canonical/addressed series payloads with metadata only.
It preserves the generation and unaffected bytes, recalculating digests and
live-feed count. Independent health validation rejects injected numeric/raw
payloads even if their hashes are recomputed. Local health and the sanitizer
reject unmanifested same-name held JSON files rather than silently accepting
or altering a possible stale copy. The staged exporter applies
this same policy to new releases. The browser additionally prevents retrieval
and display if a cached catalog still contains the old values.

Five prior Overview screenshots that contained SP500 readings are omitted
from the current checkout; historical review findings remain documented.
Historical Git commits, already published releases, and external/client
caches have **not** been erased. Verify the actual active release separately,
and obtain owner authorization before any historical artifact handling.
Do not copy removed publisher values into checkpoint patches or test fixtures.
Other independent source datasets (e.g., research return histories) have
separate source and rights considerations; no authorization is inferred.
Do not lift a hold without verified source permission and independent review.
