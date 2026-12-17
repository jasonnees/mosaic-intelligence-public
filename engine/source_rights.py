"""Explicit publication holds; free access alone is not redistribution permission."""
from dataclasses import asdict
from pathlib import Path

# Publisher-specific series notes and rights labels reviewed 2026-12-16.
# ICE spreads; S&P 500 and DJIA explicitly require written permission;
# Case-Shiller carries pre-approval and S&P DJI's general content rules;
# Nasdaq Composite carries FRED's third-party pre-approval label.
# No public redistribution authorization is documented in this repository.
# Keep the inventory visible but do not retrieve or transform these sources.
WITHHELD_IDS = frozenset({'BAMLC0A0CM', 'BAMLH0A0HYM2',
                          'SP500', 'DJIA', 'NASDAQCOM', 'CSUSHPINSA'})
# Keep this metadata standard-library-only for the scheduled health runner.
HELD_GUIDES = {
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


def withheld_observation():
    return dict(value=None, observed_at=None, age_days=None, status='rights-withheld',
                watch='Unavailable', detail=WITHHELD_REASON, known_limitation=None)


def withheld_row(sid, generated):
    """Allow only reviewed metadata, never reuse a potentially populated row."""
    if sid not in WITHHELD_IDS:
        raise ValueError('Series has no publication hold')
    from risk_catalog import BY_ID
    item = BY_ID[sid]
    return {**asdict(item), 'unit': item.unit, 'source_url': item.source_url,
            'max_age_days': item.max_age_days, 'observation': withheld_observation(),
            'direction': dict(label='Not evaluated', change=None, prior_date=None,
                              current_date=None, explanation=WITHHELD_REASON),
            'guide': dict(zip(('rising', 'falling', 'caution'), HELD_GUIDES[sid])), 'warning': WITHHELD_REASON,
            'timing': {'method': 'publication rights withheld'},
            'provenance': 'Publication withheld', 'retrieved': None, 'live_ok': False,
            'error': WITHHELD_REASON, 'warnings': [], 'rule': None, 'rule_source': None,
            'estimate': None,
            'rights_policy': {'status': 'withheld', 'checked_at': generated,
                              'source_url': item.source_url, 'reason': WITHHELD_REASON}}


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
