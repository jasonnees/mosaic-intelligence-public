import math
import numpy as np
import pandas as pd
import pytest
from cpi_approximation import approximate_october_2025, current_cpi_estimate, GAP
from macro_components import CPI_GROUPS, CPI_DETAIL, cpi_periods
from risk_catalog import BY_ID
from risk_data import assess


def test_bls_geometric_mean_example_and_original_preservation():
    # BLS's published example uses these adjacent indexes; only the date is shifted.
    raw = pd.DataFrame({'CPIAUCNS': [299.268, 300.085]}, index=pd.to_datetime(['2025-09-01', '2025-11-01']))
    filled, provenance = approximate_october_2025(raw)
    assert filled.at[GAP, 'CPIAUCNS'] == pytest.approx(math.sqrt(299.268 * 300.085))
    assert round(filled.at[GAP, 'CPIAUCNS'], 3) == 299.676
    assert GAP not in raw.index
    assert provenance[0]['previous_value'] == 299.268
    assert provenance[0]['next_value'] == 300.085
    assert provenance[0]['status'] == 'Unofficial estimate'


@pytest.mark.parametrize('bad', [0, -1, np.nan, np.inf])
def test_invalid_or_absent_adjacent_indexes_never_fill(bad):
    raw = pd.DataFrame({'CPIAUCNS': [100, np.nan, bad]}, index=pd.date_range('2025-09-01', periods=3, freq='MS'))
    filled, provenance = approximate_october_2025(raw)
    assert pd.isna(filled.at[GAP, 'CPIAUCNS'])
    assert provenance == []
    assert approximate_october_2025(raw.iloc[:2])[1] == []


def test_observed_index_and_unrelated_missing_months_are_preserved():
    raw = pd.DataFrame({'CPIAUCNS': [100, 101, 102, np.nan]}, index=pd.date_range('2025-09-01', periods=4, freq='MS'))
    filled, provenance = approximate_october_2025(raw)
    pd.testing.assert_frame_equal(raw, filled)
    assert provenance == []


def test_annual_and_monthly_estimate_provenance_and_contribution_sum():
    dates = pd.date_range('2024-12-01', '2026-10-01', freq='MS')
    raw = pd.DataFrame({s: 100 * 1.01 ** np.arange(len(dates)) for s in {**CPI_GROUPS, **CPI_DETAIL}}, index=dates)
    raw.loc[GAP] = np.nan
    filled, _ = approximate_october_2025(raw)
    original, estimated = cpi_periods(raw), cpi_periods(filled, raw)
    annual = estimated['12']['rates'].loc['2026-10-01']
    assert pd.isna(original['12']['rates'].at[pd.Timestamp('2026-10-01'), 'Headline CPI'])
    assert annual['Headline CPI'] == pytest.approx((1.01 ** 12 - 1) * 100)
    assert 'Headline CPI' in annual['Unofficial estimate']
    assert estimated['12']['rates'].loc['2026-09-01', 'Unofficial estimate'] == ''
    for date in ['2025-10-01', '2025-11-01']:
        assert estimated['1']['rates'].loc[date, 'Headline CPI'] == pytest.approx(1)
        assert 'Headline CPI' in estimated['1']['rates'].loc[date, 'Unofficial estimate']
    effects = estimated['12']['effects'].loc['2026-10-01']
    assert effects[list(CPI_GROUPS.values())].sum() + effects['Unallocated difference'] == pytest.approx(annual['Headline CPI'])
    assert effects['Unofficial estimate']
    assert pd.isna(raw.at[GAP, 'CPIAUCNS'])


def test_current_estimate_never_changes_official_observation_or_watch():
    item = BY_ID['CPIAUCSL']
    frame = pd.DataFrame({'date': pd.to_datetime(['2025-09-01', '2025-11-01', '2026-10-01']), 'CPIAUCSL': [100, 121, 132]})
    observation = assess(frame, item, '2026-11-29')
    estimate = current_cpi_estimate(frame, item, observation)
    assert estimate['base']['value'] == pytest.approx(110)
    assert estimate['value'] == pytest.approx(20)
    assert observation.value is None
    assert observation.watch == 'Unavailable'
    assert observation.status == 'insufficient history'
    assert current_cpi_estimate(frame, item, assess(frame, item, '2027-11-29')) is None
