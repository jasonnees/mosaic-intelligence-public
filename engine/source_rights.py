"""Explicit publication holds; free access alone is not redistribution permission."""
from dataclasses import asdict
from pathlib import Path

# Publisher-specific series notes and rights labels reviewed 2026-12-16.
# ICE spreads; S&P 500 and DJIA explicitly require written permission;
# Case-Shiller carries pre-approval and S&P DJI's general content rules;
# Nasdaq Composite carries FRED's third-party pre-approval label.
# No public redistribution authorization is documented in this repository.
# Keep the inventory visible but do not retrieve or transform these sources.
# EIA source documentation reviewed 2026-12-17 identifies licensed private-
# provider spot prices; the FRED public-domain label does not resolve downstream
# publication rights. Hold those exact three series pending verified permission.
ENERGY_HELD_EVIDENCE = {
    'DCOILWTICO': 'https://www.eia.gov/analysis/handbook/pdf/STEO_Crude_Oil_Price.pdf',
    'DCOILBRENTEU': 'https://www.eia.gov/analysis/handbook/pdf/STEO_Crude_Oil_Price.pdf',
    'DHHNGSP': 'https://www.eia.gov/dnav/ng/TblDefs/ng_pri_fut_tbldef2.asp',
}
# Cboe's copyright and reprint permission appear in FRED's exact series notes;
# Cboe's direct content policy requires an executed license. FRED's license
# terms and downstream permission for this site are not documented.
VIX_HELD_EVIDENCE = {'VIXCLS': 'https://www.cboe.com/use-of-content'}
# Freddie Mac offers a limited website-publication license; unrestricted bulk
# history/CSV redistribution and syndication compliance are not established.
PMMS_HELD_EVIDENCE = {sid: 'https://www.freddiemac.com/terms/linking'
                      for sid in ('MORTGAGE15US', 'MORTGAGE30US')}
WITHHELD_IDS = frozenset({'BAMLC0A0CM', 'BAMLH0A0HYM2',
                          'SP500', 'DJIA', 'NASDAQCOM', 'CSUSHPINSA',
                          *ENERGY_HELD_EVIDENCE, *VIX_HELD_EVIDENCE, *PMMS_HELD_EVIDENCE})
# Keep this metadata standard-library-only for the scheduled health runner.
HELD_GUIDES = {
    'MORTGAGE30US': ('Thirty-year mortgage financing became more expensive', 'Thirty-year mortgage financing became less expensive',
                     'A survey average is not a loan quote; borrower credit, points and down payment affect the offered rate.'),
    'MORTGAGE15US': ('Fifteen-year mortgage financing became more expensive', 'Fifteen-year mortgage financing became less expensive',
                     'A shorter maturity often raises monthly payments despite a lower rate; the series is a survey average.'),
    'VIXCLS': ('Options imply more near-term volatility', 'Options imply less near-term volatility',
               'VIX is non-directional; the configured app watch threshold of 30 is not a Cboe crisis boundary and is not evaluated while publication is withheld.'),
    'DCOILWTICO': ('WTI crude became more expensive', 'WTI crude became less expensive',
                   'Oil can move on demand or supply; a lower price can reflect economic weakness rather than benign inflation.'),
    'DCOILBRENTEU': ('Brent crude became more expensive', 'Brent crude became less expensive',
                     'Brent is a global crude benchmark; taxes, refining and distribution separate it from retail fuel costs.'),
    'DHHNGSP': ('US wholesale natural gas became more expensive', 'US wholesale natural gas became less expensive',
                'Henry Hub is not a household utility tariff; weather and storage cause large seasonal moves.'),
    'SP500': ('Large-cap price growth strengthened', 'Large-cap price growth weakened',
              'Price return excludes dividends; a rising index does not establish fair valuation.'),
    'NASDAQCOM': ('Nasdaq price growth strengthened', 'Nasdaq price growth weakened',
                  'Index concentration can dominate the move; price return excludes dividends.'),
    'DJIA': ('Dow price growth strengthened', 'Dow price growth weakened',
             'A price-weighted 30-stock index is not the whole equity market; dividends are excluded.'),
    'CSUSHPINSA': ('National home-price growth strengthened', 'National home-price growth weakened',
                  'This unadjusted repeat-sales index normally arrives two months after its reference month, on the last Tuesday. Freshness allows seven extra calendar days for delivery; national changes differ from local prices.'),
    'BAMLC0A0CM': ('Investment-grade corporate spreads widened',
                  'Investment-grade corporate spreads narrowed',
                  'Spreads are percentage points over the benchmark curve, not corporate yields or default probabilities.'),
    'BAMLH0A0HYM2': ('High-yield corporate spreads widened',
                    'High-yield corporate spreads narrowed',
                    'High yield is sensitive to credit composition; widening signals repricing, not a quantified default forecast.'),
}
WITHHELD_REASON = (
    'Publication withheld: prior written permission or source-specific approval for public redistribution is required. '
    'No permission has been verified; no observation, historical value or substitute signal is shown. '
    'Consult the linked source notes.'
)


ENERGY_WITHHELD_REASON = (
    'Publication withheld: upstream EIA source notes identify licensed private-provider spot prices, '
    "despite FRED's public-domain label. Downstream redistribution permission has not been verified; "
    'no observation, historical value or substitute signal is shown. Consult the linked source notes.'
)


VIX_WITHHELD_REASON = (
    'Publication withheld: FRED cites copyrighted Cboe data reprinted with permission, and Cboe publishes source-specific licensing terms. '
    'Downstream redistribution permission has not been verified; no observation, historical value or substitute signal is shown. '
    'The VIX watch is not evaluated. Consult the linked source notes.'
)


PMMS_WITHHELD_REASON = (
    'Publication withheld: FRED cites copyrighted Freddie Mac PMMS data reprinted with permission. '
    'Freddie Mac offers limited website publication terms; permission for full-history redistribution and CSV downloads, and compliance with those syndication terms, have not been verified. '
    'No observation, historical value or substitute signal is shown. Consult the linked source notes.'
)


def withheld_reason(sid):
    if sid not in WITHHELD_IDS:
        raise ValueError('Series has no publication hold')
    if sid in ENERGY_HELD_EVIDENCE:
        return ENERGY_WITHHELD_REASON
    if sid in VIX_HELD_EVIDENCE:
        return VIX_WITHHELD_REASON
    if sid in PMMS_HELD_EVIDENCE:
        return PMMS_WITHHELD_REASON
    return WITHHELD_REASON


def withheld_observation(sid):
    return dict(value=None, observed_at=None, age_days=None, status='rights-withheld',
                watch='Unavailable', detail=withheld_reason(sid), known_limitation=None)


def withheld_row(sid, generated):
    """Allow only reviewed metadata, never reuse a potentially populated row."""
    if sid not in WITHHELD_IDS:
        raise ValueError('Series has no publication hold')
    from risk_catalog import BY_ID
    item = BY_ID[sid]
    reason = withheld_reason(sid)
    policy = {'status': 'withheld', 'checked_at': generated,
              'source_url': item.source_url, 'reason': reason}
    if sid in ENERGY_HELD_EVIDENCE:
        policy['upstream_source_url'] = ENERGY_HELD_EVIDENCE[sid]
    elif sid in VIX_HELD_EVIDENCE:
        policy['upstream_source_url'] = VIX_HELD_EVIDENCE[sid]
    elif sid in PMMS_HELD_EVIDENCE:
        policy['upstream_source_url'] = PMMS_HELD_EVIDENCE[sid]
    return {**asdict(item), 'unit': item.unit, 'source_url': item.source_url,
            'max_age_days': item.max_age_days, 'observation': withheld_observation(sid),
            'direction': dict(label='Not evaluated', change=None, prior_date=None,
                              current_date=None, explanation=reason),
            'guide': dict(zip(('rising', 'falling', 'caution'), HELD_GUIDES[sid])), 'warning': reason,
            'timing': {'method': 'publication rights withheld'},
            'provenance': 'Publication withheld', 'retrieved': None, 'live_ok': False,
            'error': reason, 'warnings': [], 'rule': None, 'rule_source': None,
            'estimate': None,
            'rights_policy': policy}


def withheld_series(sid, generated):
    if sid not in WITHHELD_IDS:
        raise ValueError('Series has no publication hold')
    return {'series_id': sid, 'generated': generated, 'points': []}


def unmanifested_held_histories(root, files):
    """Detect stale same-name JSON copies accidentally left in a local web data tree.

    The manifest content gate independently validates canonical and advertised
    addressed paths. No raw payload is read, recorded or returned by this scan.
    """
    root = Path(root)
    names = {sid + '.json' for sid in WITHHELD_IDS}
    return sorted(path.relative_to(root).as_posix() for path in root.rglob('*.json')
                  if path.name in names and path.relative_to(root).as_posix() not in files)
