"""Comparable, annually rebalanced stock/Treasury histories."""
import pandas as pd
from portfolio_stress import simulate, SCENARIOS

PRESETS = {f'{s}/{100-s}': dict(stocks=s, treasuries=100-s, cash=0) for s in range(90, 0, -10)}

def compare_allocations(data, start, end, balance=100_000, real=False):
    paths, rows = {}, []
    for label, weights in PRESETS.items():
        result = simulate(data, weights, start, end, balance, real)
        returns = result['returns'].loc[start:end]
        paths[label] = result['wealth'].loc[:end]
        recovery = ('No year-end decline' if result['trough'] is None else
                    f'Not by {data.index.max()}' if result['recovery'] is None else
                    f'{result["recovery"]} ({result["recovery"]-result["peak"]} years from peak)')
        rows.append({'Allocation': label, 'Annualized return (%)': 100*((result['ending_value']/balance)**(1/len(returns))-1),
                     'Annual volatility (%)': 100*returns.std(ddof=1),
                     'Worst year (%)': 100*result['worst_year'], 'Worst year': result['worst_year_date'],
                     'Year-end drawdown (%)': 100*result['drawdown'],
                     'Peak year': str(result['peak']) if result['peak'] is not None else '—',
                     'Trough year': str(result['trough']) if result['trough'] is not None else '—',
                     'Recovery': recovery, 'Ending value ($)': result['ending_value']})
    return pd.DataFrame(rows).set_index('Allocation'), pd.DataFrame(paths)

def stress_matrix(data, real=False):
    return pd.DataFrame({name: {label: 100*simulate(data, weights, start, end, real=real)['period_return']
                               for label, weights in PRESETS.items()}
                         for name, (start, end, _) in SCENARIOS.items()})
