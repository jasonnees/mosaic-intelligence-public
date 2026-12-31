from unittest.mock import patch
from pathlib import Path
import numpy as np
import pandas as pd
import pytest
from macro_components import (CPI_GROUPS,CPI_DETAIL,GDP_ROWS,GDP_STACK,MacroData,
    cpi_effects,calendar_change,parse_gdp)


def cpi_fixture():
    dates = pd.date_range('2024-12-01',periods=25,freq='MS')
    data = pd.DataFrame({series:100*1.01**np.arange(25) for series in {**CPI_GROUPS,**CPI_DETAIL}},index=dates)
    return data


def test_calendar_comparison_does_not_skip_missing_months():
    data = cpi_fixture().drop(pd.Timestamp('2025-12-01'))
    rates = calendar_change(data)
    assert rates.loc['2026-12-01'].isna().all()
    assert rates.loc['2025-12-01'].isna().all()


def test_monthly_and_yearly_effects_reconcile_and_expire():
    data = cpi_fixture()
    weights = {2024:{s:12.5 for s in CPI_GROUPS},2025:{s:12.5 for s in CPI_GROUPS}}
    monthly = cpi_effects(data,1,weights)
    assert monthly.index.min() == pd.Timestamp('2025-01-01')
    assert monthly.iloc[-1]['Headline CPI'] == pytest.approx(1)
    assert monthly.iloc[-1]['Unallocated difference'] == pytest.approx(0)
    annual = cpi_effects(data,12,weights)
    assert annual.index.min() == pd.Timestamp('2025-12-01')
    assert annual.iloc[-1]['Headline CPI'] == pytest.approx((1.01**12-1)*100)
    assert annual.iloc[-1]['Unallocated difference'] == pytest.approx(0,abs=1e-10)
    expired = cpi_effects(data,1,{2024:weights[2024]})
    assert expired.index.max() == pd.Timestamp('2025-12-01')


def test_weight_changes_use_each_year_and_gaps_withhold_stack():
    data = cpi_fixture()
    data.loc[:,'CPIFABNS'] = 100*1.02**np.arange(25)
    weights = {2024:{s:12.5 for s in CPI_GROUPS},2025:{s:10 if s=='CPIFABNS' else 90/7 for s in CPI_GROUPS}}
    effects = cpi_effects(data,1,weights)
    # January resets to the new dated basket, not last year's share.
    assert effects.loc['2026-01-01','Food & beverages'] == pytest.approx(.2)
    assert effects.loc['2025-01-01','Food & beverages'] == pytest.approx(.25)
    data.loc['2025-08-01','CPIAPPNS'] = np.nan
    missing = cpi_effects(data,12,weights)
    assert pd.Timestamp('2026-08-01') not in missing.index
    assert pd.Timestamp('2026-07-01') in missing.index
    data.loc['2025-12-01','CPIAPPNS'] = np.nan
    assert cpi_effects(data,12,weights).empty
    # Differences remain visible rather than forced into category weights.
    assert effects.iloc[-1]['Unallocated difference'] != pytest.approx(0)


def test_bea_import_sign_and_missing_values_preserved():
    rows = [{'LineNumber':str(n),'TimePeriod':period,'DataValue':str(value)}
            for period in ['2026Q1','2026Q2'] for n,value in [(1,3),(2,1.9),(8,.42),(14,1.05),(15,-.9),(19,-1.1),(22,.52)]]
    rows += [{'LineNumber':'13','TimePeriod':'2026Q2','DataValue':'---'}]
    frame = parse_gdp({'BEAAPI':{'Results':{'Data':rows}}})
    assert frame.iloc[-1][19] == -1.1
    assert pd.isna(frame.iloc[-1][13])
    assert frame.iloc[-1][list(GDP_STACK)].sum() == pytest.approx(2.99)
    with pytest.raises(ValueError):
        parse_gdp({'BEAAPI':{'Results':{'Error':{'APIErrorDescription':'invalid key'}}}})




def test_gdp_works_with_only_fred_key_and_sanitizes_source_errors():
    from macro_components import fetch_gdp,GDP_FRED
    def fixture(self,series,**kwargs):
        if series == GDP_FRED[19]:
            raise RuntimeError('URL containing secret must not reach UI')
        return pd.DataFrame({'date':pd.to_datetime(['2026-01-01','2026-07-01']),series:[1.,2.]})
    with patch('config.BEA_API_KEY',''),patch('config.FRED_API_KEY','test-only'),patch('data_fetcher.FREDClient.get_series',fixture):
        result = fetch_gdp()
    assert result.source.startswith('BEA NIPA table 1.1.2 via FRED')
    assert len(result.frame) == 3
    assert result.frame.loc['2026-04-01'].isna().all()
    assert result.frame[19].isna().all()
    assert len(result.errors) == 1
    assert 'secret' not in str(result.errors)




def test_cpi_fetch_preserves_long_and_differing_source_histories():
    from macro_components import fetch_cpi
    calls=[]
    def source(self,series,**kwargs):
        calls.append(kwargs.get('start_date'))
        start = '1913-01-01' if series=='CPIAUCNS' else '1960-01-01'
        return pd.DataFrame({'date':pd.to_datetime([start,'2026-09-01']),series:[100.,200.]})
    with patch('config.FRED_API_KEY','test-only'),patch('data_fetcher.FREDClient.get_series',source):
        data=fetch_cpi()
    assert not data.errors
    assert data.frame['CPIAUCNS'].first_valid_index()==pd.Timestamp('1913-01-01')
    assert data.frame['CPIENGNS'].first_valid_index()==pd.Timestamp('1960-01-01')
    assert len(calls)==len({**CPI_GROUPS,**CPI_DETAIL})
    assert all(date=='1913-01-01' for date in calls)

def test_cpi_failed_component_does_not_shorten_other_historical_series():
    from macro_components import fetch_cpi
    dates = pd.date_range('2006-01-01', periods=240, freq='MS')
    def source(self, series, **kwargs):
        if series == 'CPILFENS':
            raise RuntimeError('simulated skipped series')
        return pd.DataFrame({'date': dates, series: np.arange(100., 340.)})
    with patch('config.FRED_API_KEY', 'test-only'), patch('data_fetcher.FREDClient.get_series', source):
        data = fetch_cpi()
    assert len(data.frame) == 240
    assert data.frame['CPIAUCNS'].notna().all()
    assert data.frame['CPILFENS'].isna().all()
    assert data.frame['CPIAUCNS'].first_valid_index() == dates[0]
    assert data.errors == ['CPILFENS: source unavailable; no substitute data.']


def test_cpi_archive_supports_two_decades_without_extending_a_basket():
    from macro_components import CPI_WEIGHTS
    assert set(range(2004, 2026)) <= set(CPI_WEIGHTS)
    for weights in CPI_WEIGHTS.values():
        assert set(weights) == set(CPI_GROUPS)
        assert all(0 < w < 100 for w in weights.values())
        assert sum(weights.values()) == pytest.approx(100, abs=.004)
    assert CPI_WEIGHTS[2005]['CPIHOSNS'] == 42.380
    assert CPI_WEIGHTS[2019]['CPITRNNS'] == 15.738
    dates = pd.date_range('2004-12-01', '2026-12-01', freq='MS')
    data = pd.DataFrame({name: 100. for name in ['CPIAUCNS', *CPI_GROUPS]}, index=dates)
    data.loc['2006-01-01':, 'CPIHOSNS'] = 101.
    annual = cpi_effects(data, 12)
    assert annual.index.equals(dates[12:])
    assert annual.loc['2007':'2026'].shape[0] == 240
    assert annual.at[pd.Timestamp('2006-01-01'), 'Housing'] == pytest.approx(.42380)
    assert cpi_effects(data, 1).index.equals(dates[1:])
    # A missing basket creates a gap instead of borrowing another year's shares.
    without = {year: w for year, w in CPI_WEIGHTS.items() if year != 2012}
    assert cpi_effects(data, 12, without).loc['2013'].empty
