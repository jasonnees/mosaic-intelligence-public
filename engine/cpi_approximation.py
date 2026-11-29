"""Explicit, unofficial interpolation for the documented October 2025 CPI gap."""
import math
import pandas as pd

SOURCE = 'https://www.bls.gov/cpi/factsheets/approximating-missing-data.htm'
METHOD = 'Geometric mean of September and November 2025 indexes'
GAP = pd.Timestamp('2025-10-01')


def approximate_october_2025(indexes):
    """Return a copy and provenance; never overwrite observations or fill other gaps.

    Call only with CPI index series. Both immediately adjacent observations must
    be finite and positive. No rounding is applied before downstream calculations.
    """
    result = indexes.copy()
    provenance = []
    before, after = GAP - pd.DateOffset(months=1), GAP + pd.DateOffset(months=1)
    if before not in result.index or after not in result.index:
        return result, provenance
    if GAP not in result.index:
        result = result.reindex(result.index.union([GAP])).sort_index()
    for series in result.columns:
        if pd.notna(result.at[GAP, series]):
            continue
        left, right = result.at[before, series], result.at[after, series]
        if not all(pd.notna(v) and math.isfinite(v) and v > 0 for v in (left, right)):
            continue
        estimate = math.sqrt(left) * math.sqrt(right)
        result.at[GAP, series] = estimate
        provenance.append({'series': series, 'date': GAP.date().isoformat(),
                           'value': estimate, 'previous_date': before.date().isoformat(),
                           'previous_value': float(left), 'next_date': after.date().isoformat(),
                           'next_value': float(right), 'method': METHOD, 'source': SOURCE,
                           'status': 'Unofficial estimate'})
    return result, provenance


def current_cpi_estimate(frame, indicator, observation):
    """Supplement a known missing-base reading; official assessment stays untouched."""
    if (indicator.series_id not in {'CPIAUCSL', 'CPILFESL', 'CUSR0000SEHA'}
            or observation.known_limitation != 'bls_cpi_october_2025_missing_base'
            or observation.status != 'insufficient history'):
        return None
    indexes = frame.set_index('date')[[indicator.series_id]]
    indexes.index = pd.to_datetime(indexes.index)
    filled, provenance = approximate_october_2025(indexes)
    if not provenance:
        return None
    current = filled.at[pd.Timestamp(observation.observed_at), indicator.series_id]
    if not math.isfinite(current) or current <= 0:
        return None
    base = provenance[0]
    return {'value': (current / base['value'] - 1) * 100,
            'observed_at': observation.observed_at, 'current_index': float(current),
            'adjustment': 'Seasonally adjusted',
            'base': base, 'status': 'Unofficial estimate', 'source': SOURCE, 'method': METHOD}
