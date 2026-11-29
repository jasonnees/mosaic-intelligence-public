import pytest
from pathlib import Path
from allocation_comparison import compare_allocations, stress_matrix, PRESETS
from portfolio_stress import load_history

def test_verified_comparison_and_censored_recovery():
    data, _ = load_history()
    table, paths = compare_allocations(data, 1928, 2025)
    assert list(table.index) == list(PRESETS)
    assert paths.shape == (99, 9)
    assert table.loc['60/40','Annualized return (%)'] == pytest.approx(8.3419078)
    assert table.loc['60/40','Year-end drawdown (%)'] == pytest.approx(-40.0572018)
    assert table.loc['10/90','Recovery'] == 'Not by 2025'
    real, realpaths = compare_allocations(data, 1928, 2025, real=True)
    assert real.loc['60/40','Annualized return (%)'] == pytest.approx(5.1447975)
    assert realpaths.iloc[-1,0] == pytest.approx(paths.iloc[-1,0]/(1+data.inflation).prod())
    doubled, dp = compare_allocations(data, 1928, 2025, balance=200000)
    assert dp.iloc[-1,0] == pytest.approx(paths.iloc[-1,0]*2)
    matrix = stress_matrix(data)
    assert matrix.loc['60/40','Inflation & rate shock · 2022'] == pytest.approx(-17.95377217)
