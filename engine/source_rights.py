"""Explicit publication holds; free access alone is not redistribution permission."""
from dataclasses import asdict

# ICE FRED series notes, verified 2026-12-16: prior written permission
# required for reproduction and public redistribution. No permission documented
# in this repository. Keep catalog coverage visible; do not retrieve these data.
WITHHELD_IDS = frozenset({'BAMLC0A0CM', 'BAMLH0A0HYM2'})
# Keep this metadata standard-library-only for the scheduled health runner.
HELD_GUIDES = {
    'BAMLC0A0CM': ('Investment-grade corporate spreads widened',
                  'Investment-grade corporate spreads narrowed',
                  'Spreads are percentage points over the benchmark curve, not corporate yields or default probabilities.'),
    'BAMLH0A0HYM2': ('High-yield corporate spreads widened',
                    'High-yield corporate spreads narrowed',
                    'High yield is sensitive to credit composition; widening signals repricing, not a quantified default forecast.'),
}
WITHHELD_REASON = (
    'Publication withheld: the publisher requires prior written redistribution permission. '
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
