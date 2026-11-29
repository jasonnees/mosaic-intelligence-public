"""Generate browser parity cases directly from the retained Python calculator."""
import json
from pathlib import Path
import sys
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'engine'))
from portfolio_stress import load_history, simulate, SCENARIOS
from allocation_comparison import PRESETS
data,_=load_history()
cases=[]
weights={**PRESETS,'custom':dict(stocks=60,treasuries=30,cash=10),'all-cash':dict(stocks=0,treasuries=0,cash=100)}
periods=[(a,b) for a,b,_ in SCENARIOS.values()]+[(1928,2025),(1970,1999),(2024,2025)]
for label,w in weights.items():
    for real in [False,True]:
        for start,end in periods:
            r=simulate(data,w,start,end,123456,real)
            selected=r['returns'].loc[start:end]
            expected={'periodReturn':r['period_return'],'drawdown':r['drawdown'],'peak':r['peak'],
                      'trough':r['trough'],'recovery':r['recovery'],'worstYear':r['worst_year'],
                      'worstYearDate':r['worst_year_date'],'endingValue':r['ending_value'],
                      'annualized':(r['ending_value']/123456)**(1/len(selected))-1,
                      'volatility':float(selected.std(ddof=1)) if len(selected)>1 else None}
            cases.append({'label':label,'weights':w,'start':start,'end':end,'balance':123456,'real':real,'expected':expected,
                          'path':[{'year':int(y),'value':float(v)} for y,v in r['wealth'].items()]})
target=ROOT/'tests/parity.json'
target.write_text(json.dumps(cases,allow_nan=False,separators=(',',':')))
print(f'Wrote {len(cases)} Python reference scenarios.')
