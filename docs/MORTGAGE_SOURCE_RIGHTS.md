# Freddie Mac PMMS publication hold (2026-12-17)

The [15-year](https://fred.stlouisfed.org/series/MORTGAGE15US) and
[30-year](https://fred.stlouisfed.org/series/MORTGAGE30US) conventional fixed-rate
Primary Mortgage Market Survey (PMMS) series remain metadata-only rows in the
77-series inventory. FRED source notes identify copyrighted Freddie Mac data
reprinted with permission (rather than a general unrestricted public-domain grant).
The exact [Freddie Mac content-use policy](https://www.freddiemac.com/terms/linking)
provides limited website-publication/syndication terms for automatically updated
PMMS content. The [Freddie Mac terms](https://www.freddiemac.com/terms) also
restrict copying, automation and republication of direct website content absent
permission; those restrictions alone do not establish a prohibition on FRED retrieval.
The [PMMS source page](https://www.freddiemac.com/pmms) calls for proper attribution
and no alteration. Full-history/CSV onward redistribution authorization under the
limited grant, syndication compliance, or separate owner authorization for this
site's bulk uses have not been verified. This is a conservative scope decision,
not an assertion that all PMMS website displays are prohibited or a legal finding.

The hold prevents additional retrieval, numeric publication, charts/history CSV,
computation and watch judgments for both IDs, including from a cached old catalog.
The housing overview retains explicit incomplete coverage (three held housing
series including Case-Shiller) and uses independent housing construction context,
not a replacement mortgage quote. Household mortgage-reset calculations remain
illustrative user inputs; separately sourced FHFA, CFPB, SOFR and housing series
are unchanged. No substitute 15-/30-year mortgage-rate observation is inferred.

With the prior ten publication holds, twelve of 77 core series are held. The
unchanged minimum remains **65 of 77**, now exactly the maximum available. A
single unrelated live-feed failure will stop a fresh scheduled deployment until
qualification recovers. Do not relax this gate or count a hold as a successful
feed. If production must be corrected independently of source availability,
validate the release workflow with the coordinator rather than publishing an
unverified substitute or bypassing the health monitor.

Apply the existing deterministic `python scripts/sanitize_credit_rights.py`
only to the retained local checked-in canonical bundle before review, not a
served immutable release. It recomputes manifest digests and qualified feed
count, with new exports using metadata-only rows and empty histories. The
correction does not erase historical Git objects, prior public releases or
external/client caches. Do not copy removed observations into a patch,
fixture, screenshot or checkpoint. Do not lift a hold without verified
authorization, independent review and exact CI/deployment verification.
