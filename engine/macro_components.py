"""CPI and GDP decomposition: dated weights and exact calendar comparisons."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
import numpy as np
import pandas as pd
import requests
import config
from risk_data import clean_frame

CPI_GROUPS = {
    'CPIFABNS': 'Food & beverages', 'CPIHOSNS': 'Housing', 'CPIAPPNS': 'Apparel',
    'CPITRNNS': 'Transportation', 'CPIMEDNS': 'Medical care', 'CPIRECNS': 'Recreation',
    'CPIEDUNS': 'Education & communication', 'CPIOGSNS': 'Other goods & services',
}
CPI_DETAIL = {
    'CPIAUCNS': 'Headline CPI', 'CPILFENS': 'Core CPI', 'CUUR0000SAH1': 'Shelter',
    'CPIENGNS': 'Energy', 'CUUR0000SAF11': 'Food at home',
    'CUUR0000SEFV': 'Food away from home', 'CUUR0000SACL1E': 'Core goods',
    'CUUR0000SASLE': 'Services less energy',
}
# CPI-U, December relative importance (percent). Never carry weights into another year.
# Annual BLS CPI-U sources, dates and column order are listed in docs/CPI_WEIGHTS.md.
CPI_WEIGHTS = {
    2004: dict(zip(CPI_GROUPS, [15.291, 41.993, 3.841, 17.414, 6.132, 5.733, 5.846, 3.750], strict=True)),
    2005: dict(zip(CPI_GROUPS, [15.051, 42.380, 3.786, 17.415, 6.220, 5.637, 6.047, 3.463], strict=True)),
    2006: dict(zip(CPI_GROUPS, [14.992, 42.691, 3.726, 17.249, 6.281, 5.552, 6.034, 3.476], strict=True)),
    2007: dict(zip(CPI_GROUPS, [14.914, 42.427, 3.731, 17.688, 6.231, 5.647, 6.086, 3.277], strict=True)),
    2008: dict(zip(CPI_GROUPS, [15.757, 43.421, 3.691, 15.314, 6.390, 5.741, 6.301, 3.386], strict=True)),
    2009: dict(zip(CPI_GROUPS, [14.795, 41.960, 3.695, 16.685, 6.513, 6.437, 6.434, 3.483], strict=True)),
    2010: dict(zip(CPI_GROUPS, [14.792, 41.460, 3.601, 17.308, 6.627, 6.293, 6.421, 3.497], strict=True)),
    2011: dict(zip(CPI_GROUPS, [15.256, 41.020, 3.562, 16.875, 7.061, 6.044, 6.797, 3.385], strict=True)),
    2012: dict(zip(CPI_GROUPS, [15.261, 41.021, 3.564, 16.846, 7.163, 5.990, 6.779, 3.376], strict=True)),
    2013: dict(zip(CPI_GROUPS, [14.901, 41.448, 3.437, 16.418, 7.551, 5.793, 7.087, 3.365], strict=True)),
    2014: dict(zip(CPI_GROUPS, [15.272, 42.173, 3.343, 15.289, 7.716, 5.750, 7.062, 3.394], strict=True)),
    2015: dict(zip(CPI_GROUPS, [14.973, 42.235, 3.101, 15.259, 8.375, 5.734, 7.145, 3.177], strict=True)),
    2016: dict(zip(CPI_GROUPS, [14.649, 42.634, 3.034, 15.318, 8.539, 5.663, 6.984, 3.178], strict=True)),
    2017: dict(zip(CPI_GROUPS, [14.359, 41.772, 3.018, 16.537, 8.673, 5.737, 6.707, 3.198], strict=True)),
    2018: dict(zip(CPI_GROUPS, [14.314, 42.202, 2.959, 16.348, 8.682, 5.694, 6.596, 3.204], strict=True)),
    2019: dict(zip(CPI_GROUPS, [14.794, 42.107, 2.810, 15.738, 8.833, 5.821, 6.770, 3.127], strict=True)),
    2020: dict(zip(CPI_GROUPS, [15.157, 42.385, 2.663, 15.160, 8.870, 5.797, 6.810, 3.159], strict=True)),
    2021: dict(zip(CPI_GROUPS, [14.259, 42.363, 2.458, 18.182, 8.487, 5.108, 6.406, 2.737], strict=True)),
    2022: dict(zip(CPI_GROUPS, [14.376, 44.384, 2.479, 16.744, 8.108, 5.385, 5.845, 2.677], strict=True)),
    2023: dict(zip(CPI_GROUPS, [14.409, 45.065, 2.512, 15.898, 8.004, 5.307, 5.906, 2.899], strict=True)),
    2024: dict(zip(CPI_GROUPS, [14.526, 44.201, 2.480, 16.571, 8.273, 5.292, 5.732, 2.925], strict=True)),
    2025: dict(zip(CPI_GROUPS, [14.539, 44.469, 2.368, 16.316, 8.423, 5.137, 5.846, 2.902], strict=True)),
}
GDP_ROWS = {
    1:'Real GDP', 2:'Consumer spending', 3:'  Goods', 4:'    Durable goods',
    5:'    Nondurable goods', 6:'  Services', 7:'Private investment',
    8:'  Fixed investment', 9:'    Business investment', 10:'      Structures',
    11:'      Equipment', 12:'      Intellectual property', 13:'    Residential investment',
    14:'  Inventories', 15:'Net exports', 16:'  Exports', 19:'  Imports',
    22:'Government', 23:'  Federal', 24:'    Defense', 25:'    Nondefense', 26:'  State & local',
}
GDP_STACK = {2:'Consumer spending',8:'Fixed investment',14:'Inventories',15:'Net exports',22:'Government'}
COLORS = ['#087bf5','#bf68e5','#e5ce00','#e44d26','#00becb','#89df9b','#f49a42','#9798ff']

@dataclass
class MacroData:
    frame: pd.DataFrame = field(default_factory=pd.DataFrame)
    errors: list = field(default_factory=list)
    retrieved: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat(timespec='seconds'))
    source: str = ''


def calendar_change(frame, periods=12):
    """Monthly frequency is explicit; gaps stay gaps instead of shifting comparisons."""
    frame = frame.sort_index().asfreq('MS')
    prior = frame.shift(periods).where(lambda x: x > 0)
    return (frame / prior - 1) * 100


def fetch_cpi():
    from data_fetcher import get_fred_client
    if not config.FRED_API_KEY:
        return MacroData(errors=['Add FRED_API_KEY to the scheduled data job to load CPI components.'])
    client = get_fred_client()
    def one(series):
        try:
            raw = client.get_series(series, start_date='1913-01-01')
            return series, clean_frame(raw, series).set_index('date')[series], None
        except Exception:
            return series, pd.Series(dtype=float), f'{series}: source unavailable; no substitute data.'
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(one, {**CPI_GROUPS, **CPI_DETAIL}))
    frame = pd.concat([values.rename(series) for series, values, _ in results],axis=1,sort=True).sort_index()
    return MacroData(frame, [error for _,_,error in results if error], source='BLS CPI-U via FRED · unadjusted monthly indexes')


def cpi_effects(indexes, months=1, weights=None):
    """Estimate monthly effects using December shares, chained to the interval base.

    Relative-importance weights and rounded indexes do not reproduce official BLS
    effects exactly. Unexplained differences are returned, never normalized away.
    No estimate outside dated weight coverage or with missing endpoints/pivots.
    """
    weights = CPI_WEIGHTS if weights is None else weights
    columns = ['CPIAUCNS', *CPI_GROUPS]
    if not set(columns) <= set(indexes):
        return pd.DataFrame()
    idx = indexes[columns].sort_index().asfreq('MS').where(lambda x: x > 0)
    effects = pd.DataFrame(np.nan,index=idx.index,columns=list(CPI_GROUPS))
    for end in idx.index:
        base = end - pd.DateOffset(months=months)
        if base not in idx.index or idx.loc[base].isna().any() or idx.loc[end].isna().any():
            continue
        start = base
        total = pd.Series(0.0,index=list(CPI_GROUPS))
        valid = True
        while start < end:
            year = start.year if start.month == 12 else start.year-1
            pivot = pd.Timestamp(year=year,month=12,day=1)
            boundary = min(end,pivot+pd.DateOffset(years=1))
            if year not in weights or pivot not in idx.index or boundary not in idx.index:
                valid = False
                break
            if idx.loc[pivot].isna().any() or idx.loc[boundary].isna().any():
                valid = False
                break
            # Segment effects share the same interval-base denominator. Only
            # endpoints and annual weight pivots are required, not intervening months.
            total += (pd.Series(weights[year])/100 *
                      (idx.loc[boundary,list(CPI_GROUPS)]-idx.loc[start,list(CPI_GROUPS)]) /
                      idx.loc[pivot,list(CPI_GROUPS)] *
                      idx.at[pivot,'CPIAUCNS']/idx.at[base,'CPIAUCNS'] * 100)
            start = boundary
        if valid:
            effects.loc[end] = total
    headline = calendar_change(idx[['CPIAUCNS']],months).CPIAUCNS
    effects['Headline CPI'] = headline
    effects['Unallocated difference'] = headline - effects[list(CPI_GROUPS)].sum(axis=1,min_count=len(CPI_GROUPS))
    return effects.rename(columns=CPI_GROUPS).dropna(subset=[*CPI_GROUPS.values()])


def cpi_periods(indexes, observed=None):
    """Build display periods, naming every value dependent on an interpolated index."""
    periods = {}
    for months in [1, 12]:
        rates = calendar_change(indexes, months).rename(columns={**CPI_GROUPS, **CPI_DETAIL}) if not indexes.empty else pd.DataFrame()
        effects = cpi_effects(indexes, months) if not indexes.empty else pd.DataFrame()
        if observed is not None:
            originals = [calendar_change(observed, months).rename(columns={**CPI_GROUPS, **CPI_DETAIL}), cpi_effects(observed, months)]
            for values, original in zip([rates, effects], originals):
                original = original.reindex(index=values.index, columns=values.columns)
                dependent = values.notna() & original.isna()
                values['Unofficial estimate'] = dependent.apply(lambda row: '; '.join(row.index[row]), axis=1)
        periods[str(months)] = {'rates': rates, 'effects': effects}
    return periods


def parse_gdp(payload):
    results = payload.get('BEAAPI',{}).get('Results',{})
    rows = results.get('Data',[])
    if not rows:
        raise ValueError('BEA returned no GDP contribution observations.')
    raw = pd.DataFrame(rows)
    raw['value'] = pd.to_numeric(raw.DataValue.str.replace(',','',regex=False),errors='coerce')
    raw['line'] = pd.to_numeric(raw.LineNumber,errors='coerce')
    raw = raw[raw.TimePeriod.str.fullmatch(r'\d{4}Q[1-4]')]
    frame = raw.pivot_table(index='TimePeriod',columns='line',values='value',aggfunc='last')
    frame.index = pd.PeriodIndex(frame.index,freq='Q').to_timestamp()
    return frame.reindex(columns=GDP_ROWS).sort_index().asfreq('QS').replace([np.inf,-np.inf],np.nan)


GDP_FRED = {1:'A191RL1Q225SBEA', **{line:code+'2Q224SBEA' for line,code in {
    2:'DPCERY',3:'DGDSRY',4:'DDURRY',5:'DNDGRY',6:'DSERRY',7:'A006RY',8:'A007RY',
    9:'A008RY',10:'A009RY',11:'Y033RY',12:'Y001RY',13:'A011RY',14:'A014RY',
    15:'A019RY',16:'A020RY',19:'A021RY',22:'A822RY',23:'A823RY',24:'A824RY',
    25:'A825RY',26:'A829RY'}.items()}}


def fetch_gdp():
    errors = []
    if config.BEA_API_KEY:
        try:
            response = requests.get('https://apps.bea.gov/api/data/',params={
                'UserID':config.BEA_API_KEY,'method':'GetData','datasetname':'NIPA',
                'TableName':'T10102','Frequency':'Q','Year':'ALL','ResultFormat':'JSON'},timeout=45)
            response.raise_for_status()
            return MacroData(parse_gdp(response.json()),source='BEA NIPA table 1.1.2 · real GDP · seasonally adjusted annual rates')
        except Exception:
            errors.append('Direct BEA service unavailable; trying official BEA contributions delivered by FRED.')
    if not config.FRED_API_KEY:
        return MacroData(errors=errors+['Add FRED_API_KEY or BEA_API_KEY to the scheduled data job to load official GDP contributions.'])
    from data_fetcher import get_fred_client
    client = get_fred_client()
    def one(item):
        line, series = item
        try:
            raw = client.get_series(series,start_date='1947-01-01')
            values = clean_frame(raw,series).set_index('date')[series]
            return line, values, None
        except Exception:
            return line, pd.Series(dtype=float), f'GDP {GDP_ROWS[line].strip()}: FRED source unavailable.'
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(one,GDP_FRED.items()))
    frame = pd.concat([values.rename(line) for line,values,_ in results],axis=1).sort_index()
    if not frame.empty:
        frame = frame.asfreq('QS')
    return MacroData(frame,errors+[e for _,_,e in results if e],
                     source='BEA NIPA table 1.1.2 via FRED · real GDP · seasonally adjusted annual rates')
