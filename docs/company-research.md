# Company Research — Cash flow and valuation

## Scope and four-phase roadmap

This is a research tool for Mosaic Income, not a recommendation, index replication,
or live-price service. The company selector and comparison universe are a fixed
illustrative set of 25 U.S. nonfinancial issuers, not a representative sample.

| Phase | First release | Further work / release gates |
| --- | --- | --- |
| 1. Financial data | SEC Company Facts annual 10-K facts, 25 companies, up to 11 fiscal years, source and filing provenance | Independently reconcile all companies; quarterly/TTM stitching, lease, stock compensation, debt and standardization require separate accounting validation |
| 2. Valuation | Explicit normalized FCFE DCF, reverse DCF, sensitivity and macro scenario, entered historical and peer reference multiples | Verified licensed/reusable quotes, corporate actions, industry-specific models and point-in-time research |
| 3. Screening | Compare selected 25 companies by annual cash flow, margins and growth, filter by illustrative sector | Validate an independently sourced universe; expand in bounded batches. Do not label a universe 'S&P 500' without licensed/documented constituents and the relevant as-of date |
| 4. International and stress | Sector-aware research guidance, user-entered scenario shocks, dated macro context | International filing currencies and taxonomies must be separate and validated before publication; no assumption of cross-country/ADR per-share comparability |

The framework avoids provider lock-in. No Eulerpool values, API calls or keys are
included in the public application. The existing private Eulerpool experiment is
not a source for these outputs.

## Source contract and definitions

* [SEC Company Facts API](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
  and [EDGAR fair access](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data).
  Only consolidated standard facts in USD (or shares for weighted-average diluted
  share count) with full fiscal-year 10-K/10-K/A periods are consumed. Each annual
  record ties cash and optional financial facts to a single filing accession and
  exact start/end dates, retaining later-filed comparative observations and
  explicitly withholding unavailable or conflicting facts. Historical figures
  may be revised or restated and are not a historical point-in-time backtest.
* Free cash flow proxy = reported operating cash flow minus tagged issuer cash
  capital expenditure. Broad productive-asset purchases may include software
  or intangible capital assets; otherwise use cash PP&E purchases. Never add a
  broad aggregate to its components. Show the exact tag and avoid comparisons
  across a changed capex definition. This is not standardized distributable FCFE,
  enterprise free cash flow, or the issuer's proprietary adjusted FCF.
* Positive net income and revenue denominators are required where applicable.
  Negative FCF remains negative; nonpositive FCF does not produce a P/FCF multiple.
  FCF per weighted-average diluted share is retrospective, potentially split
  restated, and not a current outstanding-share denominator. No inferred annual
  growth across missing or noncomparable fiscal periods.
* Market capitalization, historical values, peer caps, current shares and
  normalized FCFE are entered explicitly by the user; no latest market quote or
  fair value is implied. Values are not persisted or transmitted.
* Nominal DCF discounts assumed equity cash flows at a nominal cost of equity,
  with 10 explicit years and a Gordon-growth terminal value. Cost of equity must
  exceed terminal growth. Terminal contribution is displayed; debt must not be
  subtracted a second time from an FCFE valuation. Reverse DCF solves the model's
  implied first-stage growth rate, not analyst expectations. Sensitivity and
  macro shocks are illustrative and not calibrated probabilities.
* Financial institutions and REITs need different frameworks, so this initial
  universe excludes them. Finance subsidiaries, acquisitions, intangible capex,
  leases, working-capital cycles, SBC and share dilution warrant separate analysis.
* Annual period age is checked separately from retrieval/snapshot age; a missing
  or late row is not zero or an all-clear. A successful retrieval does not prove
  the issuer's latest filing has been incorporated.

SEC requests are bounded, sequential, and honor access-denial/rate-limit
responses. The [SEC fair-access guidance](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)
and [Webmaster FAQ](https://www.sec.gov/about/webmaster-frequently-asked-questions)
instruct automated downloaders to declare their User-Agent and give an
organization plus administrative-contact email example (reviewed December 31,
2026). This conservative implementation requires the existing private GitHub
Actions setting `SEC_EDGAR_USER_AGENT` to contain a real organization name
and monitored administrative-contact email supplied by the owner. It validates
syntax, rejects placeholder domains and control characters, and intentionally
does not fall back to the methodology URL or attempt unconfigured requests.
It cannot independently establish ownership or deliverability of a contact.
No identity or source request is emitted when the setting is absent or
inadequate; all 25 issuer rows explicitly record source not requested. The
client refuses redirects before an identifying header can be forwarded.
The public API requires no authentication/API key. Never print the contact
identity, credentials, or raw source payloads in public logs.
The released file is `company-research.json` (manifest digest, catalog schema
marker and immutable release-addressed counterpart). Health checks independently
validate the schema, issuer universe, arithmetic and annual age/coverage. The
SEC source can be unavailable without impairing other unrelated releases.

## Eulerpool licensing / public quote gate

[Published licensing](https://eulerpool.com/financial-data-api/licensing) and
[pricing](https://eulerpool.com/financial-data-api/pricing), consulted December 26,
2026, distinguish internal project use from in-product public display and
redistribution. The public static JSON endpoint is not simply private internal
use. Confirm public display, downloadable/static data, caching, and derived
analytic rights in writing for this free personal website before implementing
a public Eulerpool-backed feed. No subscription or purchase was authorized.
Private evaluation can be performed independently with the user's authorized
account and agreed terms; do not commit credentials or unlicensed data.

## Next-source probes (not published)

On December 26, 2026 the SEC Company Facts endpoint returned data for foreign
registrants TSM (CIK 1046179, IFRS, TWD), ASML (937966, US GAAP, EUR), SAP
(1000184, IFRS, EUR), NVO (353278, IFRS, DKK) and Toyota (1094517, IFRS, JPY).
20-F availability and cash capex definitions differed: ASML and NVO had FY2025
CFO and cash PP&E values; SAP used a broader aggregate investing asset purchase
tag; TSM showed FY2024 comparative annual records and Toyota FY ended March 2025
without a directly equivalent standard cash PPE purchase tag. These probes
demonstrate why a global source requires issuer-specific declared reporting
currency, explicit taxonomy/scope, freshness and no accidental USD conversion
or ADR/share inference. No international FCF values are published by this branch.

For scale, SEC's [EDGAR financial statement data sets](https://www.sec.gov/data-research/sec-markets-data/financial-statement-data-sets)
are a candidate to evaluate against Company Facts. Index constituent rights,
coverage, filing alignment, source size, rate limits and operating cost are
separate requirements. Do not expand the twice-daily build to hundreds of
unbounded full-issuer JSON requests.

## Validation

Run the locked full Python and JS suites, parity fixture check, security check,
and desktop/mobile browser tests before merging. Live retrieval is an independent
source smoke test, never a substitute for automated fixtures or actual
production verification. On main, the existing deployment pipeline checks both
canonical and generation-addressed release payloads. Verify the deployed
`?view=companies` and data-health panel after the live CI run.

### December 26, 2026 development evidence (not production)

The first live pilot acquired all 25 issuer responses; 20 had FCF using the
narrow capex tag. A separate filing review identified the standard broader
productive-assets tag in the five missing issuers (AMZN, HD, NVDA, PEP, QCOM).
The revised parser independently acquired and validated 23/25 complete latest
annual FCF observations with no late fiscal endpoints among the 23; the
120-second pilot budget was reached before WMT and TXN was unavailable in that
run. No prior retrieval was silently carried forward. The browser independently
accepted the same revised snapshot. The source budget is bounded rather than
allowing an unlimited number of retries. Missingness may change on each refresh.

Examples of independently reconciled annual filing data, not market prices or
recommendations: AAPL (year ended 2026-09-26) $136.056B FCF; MSFT (2026-06-30)
$66.987B; AMZN (2025-12-31) $7.695B, broad productive-assets tag; NVDA
(2026-01-25) $96.676B, broad tag. Negative FCF remains visible: INTC
(2025-12-27) −$4.949B and ORCL (2026-05-31) −$23.686B.

Focused Company Research preview tests passed 12/12 in desktop/mobile using
an isolated Chromium 158 executable (the locked Playwright CDN download was
not accessible in the local executor). CI must still pass with its pinned
browser version; the local preview test is not production browser evidence.

## Visualization release 3: accounting bridges

The company view now includes two independently withheld Sankeys from the latest
verified annual fiscal period only. Revenue and net income are reported SEC
facts; their difference (net reduction) is explicitly calculated, **not** a
reported expense line. It combines every intervening cost, expense, tax,
nonoperating item and other adjustment. The separate operating cash flow minus
tagged cash capex = FCF proxy diagram uses the existing same-filing identity.
No cost-of-revenue, operating income, tax, financing or investing component is
invented when it is not present. Negative terms run in reverse as accounting
offsets or uses; neither an income loss nor an FCF deficit is a source of cash.
Both identities reconcile in safe integer cents before magnitudes are converted
to USD billions for Plotly, with original signed USD, fiscal dates, exact tag,
filing accession and filing-source URL available as tables and local CSVs. Zero
terms are retained in tables; no zero-width bands are rendered.

No new feed, request, credential or vendor data is added. The diagrams require
the existing verified SEC Company Facts schema/generation/address, an unexpired
live/scheduled release no more than 36 hours old, an annual fiscal end within
460 days, both reported terms and exact reconciliation. They do not substitute
an older period; other historical functionality remains unchanged. Source
qualification: SEC's [August 2021 open-data announcement](https://www.sec.gov/newsroom/press-releases/2021-159)
explicitly describes these free APIs for developers and third-party services,
and the [API documentation](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
confirms no authentication or key is required (consulted December 31, 2026).
Only numeric filing facts and provenance are presented; raw filings, logos,
third-party charts, narrative and licensed market data are not redistributed.
The parent SEC annual ledger must pass its source/schema/freshness checks and
current-main CI before any publication; this is not a new company data provider.


### Release availability gate

A valid schema and an unavailable issuer row do not establish an acquired
source fact. Company and Data Health views count only issuers with at least
one currently verified, nonzero, exactly reconciled diagram; the 0 / 25
state explicitly indicates when the administrative contact is not configured.
Release health separately reports the number of issuers with complete latest
annual FCF inside the age window. Missing current source observations retain
the existing warning/alert (the optional SEC source must not break unrelated
site releases). A passing integrity check or successful general deployment
cannot by itself establish that Release 3 was delivered. Before counting
Release 3 as shipped, verify the real production payload's source accession,
units, age and data values and at least one actual eligible rendered diagram.
Do not configure the operator identity without the owner's authorized contact;
do not bypass SEC denial or rate-limit responses.
