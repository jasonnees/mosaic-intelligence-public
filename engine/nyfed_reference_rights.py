"""Exact New York Fed reference-rate notices and reviewed FRED source lineage.

Neither source values nor their publication cadence are changed by attribution.
DFF is the Federal Reserve Board's H.15 series, including a pre-2016 history;
the EFFR notice is attached conservatively to the full DFF presentation.
"""
from copy import deepcopy

TERMS_URL = 'https://www.newyorkfed.org/privacy/termsofuse'
REFERENCE_RATE_IDS = frozenset({'SOFR', 'DFF'})
_NAMES = {'SOFR': 'Secured Overnight Financing Rate (SOFR)',
          'DFF': 'Effective Federal Funds Rate (EFFR)'}
_LINEAGE = {
    'SOFR': 'Federal Reserve Bank of New York, via FRED (SOFR).',
    'DFF': 'Federal Reserve Board H.15 via FRED (DFF), Daily, 7-Day; the New York Fed publishes EFFR for the prior business day. From March 1, 2016, H.15 uses the FR 2420 volume-weighted median methodology; earlier DFF observations use the volume-weighted mean of brokered trades.',
}
_PUBLISHER = {'SOFR': 'https://www.newyorkfed.org/markets/reference-rates/sofr',
              'DFF': 'https://www.newyorkfed.org/markets/reference-rates/effr'}


def reference_rate_rights(sid):
    """Return reviewed metadata, never a publisher-provided or cached notice."""
    if sid not in REFERENCE_RATE_IDS:
        return None
    name = _NAMES[sid]
    return {'notice': f'The {name} is subject to the Terms of Use posted at newyorkfed.org. '
                      f'The New York Fed is not responsible for publication of the {name} by Mosaic Income, '
                      'does not endorse any particular republication, and has no liability for your use.',
            'terms_url': TERMS_URL, 'source_lineage': _LINEAGE[sid],
            'publisher_url': _PUBLISHER[sid]}


def reference_rate_csv_fields(sid):
    rights = reference_rate_rights(sid)
    if rights is None:
        return {}
    return dict(zip(('Publisher notice', 'Publisher terms', 'Source lineage', 'Publisher source'),
                    (rights['notice'], rights['terms_url'], rights['source_lineage'], rights['publisher_url'])))


def attach_history_reference_rights(history):
    """Annotate only DFF metadata in the existing serialized teaching snapshot."""
    rights = reference_rate_rights('DFF')
    history['manifest']['sources']['DFF']['reference_rate_rights'] = rights
    for case in history['cases']:
        for variant in case['variants'].values():
            if 'DFF' in variant['indicators']:
                variant['indicators']['DFF']['definition']['reference_rate_rights'] = rights
            for row in variant['evidence']:
                row.update(reference_rate_csv_fields(row['Series']))
        for row in case['archives']:
            row.update(reference_rate_csv_fields(row['series_id']))
    return history


def history_reference_rights_errors(history):
    """Return bounded locations (not observations) where required notice is absent."""
    if not isinstance(history, dict):
        return ['history']
    rights, fields = reference_rate_rights('DFF'), reference_rate_csv_fields('DFF')
    failures, found = [], False
    try:
        if (history['manifest']['sources']['DFF'].get('reference_rate_rights') != rights
                or history['manifest']['sources']['DFF'].get('url') != 'https://fred.stlouisfed.org/series/DFF'):
            failures.append('history.manifest.sources.DFF')
        for case in history['cases']:
            includes_dff = 'DFF' in case['indicators']
            found |= includes_dff
            for variant in ('pre', 'full'):
                view = case['variants'][variant]
                if includes_dff:
                    rows = [row for row in view['evidence'] if row.get('Series') == 'DFF']
                    if (view['indicators']['DFF']['definition'].get('reference_rate_rights') != rights
                            or len(rows) != 1 or any(rows[0].get(k) != v for k, v in fields.items())):
                        failures.append('history.DFF.' + variant)
                elif 'DFF' in view['indicators'] or any(row.get('Series') == 'DFF' for row in view['evidence']):
                    failures.append('history.DFF.undeclared')
            for row in case['archives']:
                if row.get('series_id') == 'DFF' and any(row.get(k) != v for k, v in fields.items()):
                    failures.append('history.DFF.archive')
    except (KeyError, TypeError, AttributeError, IndexError):
        failures.append('history.schema')
    if not found:
        failures.append('history.DFF.missing')
    return sorted(set(failures))


def present_vintage(payload):
    """A display copy only; preserve original content-addressed historical bytes."""
    if payload is None:
        return None
    rendered = deepcopy(payload)
    for sid, series in rendered['series'].items():
        rights = reference_rate_rights(sid)
        if rights is not None:
            series['reference_rate_rights'] = rights
    return rendered
