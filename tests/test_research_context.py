import csv
from datetime import datetime, timezone, date
from io import BytesIO, StringIO
from zipfile import ZipFile
import pytest
from engine import research_context as rc

TODAY = date(2026,12,15)
NOW = datetime(2026,12,15,20,tzinfo=timezone.utc)

def fhfa(rows, count_only=False):
    buffer=BytesIO()
    cols='SOURCE FREQUENCY GEOLEVEL GEOID GEONAME MARKET PERIOD YEAR QUARTER MONTH SUPPRESSED SERIESID VALUE1 VALUE2'.split()
    if count_only: cols.remove('VALUE2')
    out=StringIO();w=csv.writer(out);w.writerow(cols)
    for code,period,v1,v2,suppressed,geo in rows:
        d=rc.period_end(period)
        row=['NMDB','Quarterly','National',geo,'United States','All Mortgages',period,d.year,d.month//3,d.month,suppressed,code,v1,v2]
        w.writerow(row[:-1] if count_only else row)
    with ZipFile(buffer,'w') as z:z.writestr('sample.csv',out.getvalue())
    return buffer.getvalue()

def test_fhfa_count_balance_and_suppression():
    raw=fhfa([('PCT_TERM_ARM_1_4','2026Q1','1.7','4.1','0','USA'),
              ('PCT_TERM_ARM_5PL','2026Q1','2.6','3.7','0','USA'),
              ('PCT_TERM_ARM_1_4','2026Q2','2','7','1','USA'),
              ('PCT_TERM_ARM_5PL','2026Q2','3','4','0','USA'),
              ('PCT_TERM_ARM_5PL','2026Q1','99','99','0','OTHER')])
    r=rc.parse_fhfa(raw,'sample.csv',rc.OUTSTANDING,TODAY)
    assert [p['value'] for p in r['arm_count_share']]==[4.3,None]
    assert [p['value'] for p in r['arm_balance_share']]==[7.8,None]
    assert r['coupon_under4'][-1]['value'] is None

@pytest.mark.parametrize('row',[('PCT_TERM_ARM_1_4','2027Q1','1','2','0','USA'),('PCT_TERM_ARM_1_4','2026Q1','nan','2','0','USA')])
def test_invalid_fhfa(row):
    with pytest.raises(ValueError):rc.parse_fhfa(fhfa([row]),'sample.csv',rc.OUTSTANDING,TODAY)

def test_fhfa_duplicate():
    row=('PCT_TERM_ARM_1_4','2026Q1','1','2','0','USA')
    with pytest.raises(ValueError):rc.parse_fhfa(fhfa([row,row]),'sample.csv',rc.OUTSTANDING,TODAY)

def test_cfpb_national_row_and_gap():
    raw=b'RegionType,Name,FIPSCode,2026-01,2026-03\nState,Kansas,20,90,90\nNational,United States,-----,1.2,1.8\n'
    assert rc.parse_cfpb(raw,TODAY)==[{'date':'2026-01-31','value':1.2},{'date':'2026-02-28','value':None},{'date':'2026-03-31','value':1.8}]
    with pytest.raises(ValueError):rc.parse_cfpb(raw.replace(b'National',b'State'),TODAY)
    with pytest.raises(ValueError):rc.cfpb_urls('https://evil.example/StateMortgagesPercent-30-89DaysLate-thru-2026-03.csv')

def test_cfpb_latest_link_is_publisher_only():
    url=rc.CFPB_BASE+'StateMortgagesPercent-'
    page=' '.join(url+s+'-thru-'+d+'.csv' for s in ('30-89DaysLate','90-plusDaysLate') for d in ('2025-12','2026-03'))
    assert all(u.endswith('2026-03.csv') for u in rc.cfpb_urls(page).values())

def test_bis_nominal_definition_and_no_missing_country_imputation():
    header='FREQ,BORROWERS_CTY,TC_BORROWERS,TC_LENDERS,VALUATION,UNIT_TYPE,TC_ADJUST,UNIT_MULT,TIME_PERIOD,OBS_VALUE,OBS_STATUS,OBS_CONF\n'
    row='Q,JP,G,A,N,770,A,0,2026-Q2,191.7,A,F\n'
    r=rc.parse_bis((header+row).encode(),TODAY)
    assert r['JP']==[{'date':'2026-06-30','value':191.7}]
    assert r['US']==[]
    with pytest.raises(ValueError):rc.parse_bis((header+row.replace(',N,',',M,')).encode(),TODAY)
    with pytest.raises(ValueError):rc.parse_bis((header+row+row).encode(),TODAY)

def test_offline_and_invalid_context():
    for build,defs in ((rc.household_context,rc.HOUSEHOLD_METRICS),(rc.sovereign_context,rc.BIS_METRICS)):
        payload=build(NOW, get=lambda _:pytest.fail('network in offline mode'),offline=True)
        assert rc.validate_context(payload,defs,NOW,NOW.isoformat())
        assert all(m['status']=='unavailable' and m['points']==[] for m in payload['metrics'])
        payload['metrics'][0]['status']='current'
        with pytest.raises(ValueError):rc.validate_context(payload,defs,NOW,NOW.isoformat())

def test_late_and_suppressed_period():
    spec=rc.OUTSTANDING['arm_count_share']
    m=rc.make_metric('arm_count_share',spec,[{'date':'2026-06-30','value':4.3},{'date':'2026-09-30','value':None}],'FHFA NMDB',NOW,210,'a'*64,None,rc.FHFA, NOW)
    assert m['status']=='late' and m['latest_observation']=='2026-06-30'


def test_fhfa_performance_count_only_and_suppression():
    raw=fhfa([('P3089DL','2026Q1','1.7','','0','USA'),
              ('P90DL','2026Q1','0.8','','0','USA'),
              ('P3089DL','2026Q2','1.9','','0','USA'),
              ('P90DL','2026Q2','9','','1','USA'),
              ('P3089DL','2026Q2','99','','0','OTHER')], count_only=True)
    r=rc.parse_fhfa(raw,'sample.csv',rc.PERFORMANCE,TODAY)
    assert [p['value'] for p in r['fhfa_past_due_30_89']]==[1.7,1.9]
    assert [p['value'] for p in r['fhfa_past_due_90_plus']]==[0.8,None]
    with pytest.raises(ValueError,match='schema'):
        rc.parse_fhfa(raw,'sample.csv',rc.OUTSTANDING,TODAY)
