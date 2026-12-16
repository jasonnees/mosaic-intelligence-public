import csv
from datetime import datetime, timezone, date
from io import BytesIO, StringIO
from zipfile import ZipFile
import pytest
from engine import research_context as rc
from publication_evidence import Page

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


def test_cfpb_latest_link_is_publisher_only():
    url=rc.CFPB_BASE+'StateMortgagesPercent-'
    page=' '.join(f'<a href="{url}{s}-thru-{d}.csv">CSV</a>'
                  for s in ('30-89DaysLate','90-plusDaysLate') for d in ('2025-12','2026-03'))
    assert rc.cfpb_urls(Page(page.encode())) == {
        'delinquency_30_89': url+'30-89DaysLate-thru-2026-03.csv',
        'delinquency_90_plus': url+'90-plusDaysLate-thru-2026-03.csv',
    }


@pytest.mark.parametrize('impostor', [
    '{url}',
    '<!-- {url} -->',
    '<script>let url = "{url}";</script>',
    '<span href="{url}">CSV</span>',
    '<a data-href="{url}">CSV</a>',
    '<a href="https://evil.example/?next={url}">CSV</a>',
    '<a href="{url}?download=1">CSV</a>',
    '<a href="{url}#fragment">CSV</a>',
    '<a href="{url}.zip">CSV</a>',
    '<a href="{url}" href="{url}">ambiguous CSV</a>',
])
def test_cfpb_rejects_nonofficial_or_ambiguous_anchor(impostor):
    valid=rc.CFPB_BASE+'StateMortgagesPercent-30-89DaysLate-thru-2026-03.csv'
    decoy=valid.replace('2026-03','2026-11')
    page=f'<a href="{valid}">CSV</a>'+impostor.format(url=decoy)
    assert rc.cfpb_urls(Page(page.encode()))=={'delinquency_30_89':valid}
    assert rc.cfpb_urls(Page(impostor.format(url=decoy).encode()))=={}


@pytest.mark.parametrize('origin', [
    'http://files.consumerfinance.gov',
    'https://files.consumerfinance.gov.evil.example',
    'https://evil.example',
    '//files.consumerfinance.gov',
    'https://evil.example@files.consumerfinance.gov',
])
def test_cfpb_rejects_noncanonical_archive_origin(origin):
    href=rc.CFPB_BASE.replace('https://files.consumerfinance.gov',origin)+'StateMortgagesPercent-30-89DaysLate-thru-2026-03.csv'
    assert rc.cfpb_urls(Page(f'<a href="{href}">CSV</a>'.encode()))=={}


@pytest.mark.parametrize('date', ['2026-00','2026-13','0000-03'])
def test_cfpb_ignores_impossible_archive_month(date):
    valid=rc.CFPB_BASE+'StateMortgagesPercent-90-plusDaysLate-thru-2026-03.csv'
    malformed=rc.CFPB_BASE+f'StateMortgagesPercent-30-89DaysLate-thru-{date}.csv'
    page=Page(f'<a href="{malformed}">CSV</a><a href="{valid}">CSV</a>'.encode())
    assert rc.cfpb_urls(page)=={'delinquency_90_plus':valid}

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


@pytest.mark.parametrize('period', ['2026-04', '2026-03'])
def test_fhfa_rejects_monthly_period_in_quarterly_archive(period):
    # The April row previously moved the grid and silently discarded June.
    raw=fhfa([('PCT_TERM_ARM_1_4',period,'1','2','0','USA'),
              ('PCT_TERM_ARM_1_4','2026Q2','3','4','0','USA')])
    with pytest.raises(ValueError,match='source period'):
        rc.parse_fhfa(raw,'sample.csv',rc.OUTSTANDING,TODAY)


def test_cfpb_rejects_quarterly_alias_of_monthly_period():
    raw=b'RegionType,Name,FIPSCode,2026Q1,2026-03\nNational,United States,-----,8.9,1.8\n'
    with pytest.raises(ValueError,match='source period'):
        rc.parse_cfpb(raw,TODAY)


@pytest.mark.parametrize('period', ['2026-04', '2026-06'])
def test_bis_rejects_monthly_period_in_quarterly_series(period):
    header='FREQ,BORROWERS_CTY,TC_BORROWERS,TC_LENDERS,VALUATION,UNIT_TYPE,TC_ADJUST,UNIT_MULT,TIME_PERIOD,OBS_VALUE,OBS_STATUS,OBS_CONF\n'
    row=f'Q,JP,G,A,N,770,A,0,{period},191.7,A,F\n'
    with pytest.raises(ValueError,match='source period'):
        rc.parse_bis((header+row).encode(),TODAY)


def test_regular_points_keeps_explicit_null_quarter():
    assert rc.regular_points({date(2026,3,31):3, date(2026,9,30):5},3)==[
        {'date':'2026-03-31','value':3},
        {'date':'2026-06-30','value':None},
        {'date':'2026-09-30','value':5},
    ]


@pytest.mark.parametrize('value,step', [
    (date(2026,4,30),3),
    (date(2026,6,29),3),
    (date(2026,5,30),1),
])
def test_regular_points_rejects_off_grid_source_date(value,step):
    with pytest.raises(ValueError,match='observation grid'):
        rc.regular_points({value:7},step)


@pytest.mark.parametrize('sid,spec,publisher,budget,dates', [
    ('arm_count_share',rc.OUTSTANDING['arm_count_share'],'FHFA NMDB',210,['2026-04-30']),
    ('JP',rc.BIS_METRICS['JP'],'Bank for International Settlements (BIS)',210,['2026-03-31','2026-09-30']),
    ('delinquency_30_89',rc.CFPB_METRICS['delinquency_30_89'],'CFPB',180,['2026-01-31','2026-03-31']),
    ('delinquency_30_89',rc.CFPB_METRICS['delinquency_30_89'],'CFPB',180,['20260331']),
])
def test_validate_context_rejects_bad_grid_and_implicit_gaps(sid,spec,publisher,budget,dates):
    metric=rc.make_metric(sid,spec,[{'date':d,'value':4} for d in dates],
                          publisher,NOW,budget,'a'*64,None,rc.FHFA,NOW)
    payload={'schema':1,'generated':NOW.isoformat(),'metrics':[metric]}
    with pytest.raises(ValueError,match='dates invalid'):
        rc.validate_context(payload,{sid:spec},NOW,NOW.isoformat())


@pytest.mark.parametrize('sid,spec,publisher,budget,points', [
    ('arm_count_share',rc.OUTSTANDING['arm_count_share'],'FHFA NMDB',210,[
        {'date':'2026-03-31','value':4},
        {'date':'2026-06-30','value':None},
        {'date':'2026-09-30','value':None},
    ]),
    ('delinquency_30_89',rc.CFPB_METRICS['delinquency_30_89'],'CFPB',180,[
        {'date':'2026-02-28','value':4},
        {'date':'2026-03-31','value':None},
        {'date':'2026-04-30','value':None},
    ]),
])
def test_validate_context_accepts_explicit_nulls_preserving_last_real_observation(sid,spec,publisher,budget,points):
    metric=rc.make_metric(sid,spec,points,publisher,NOW,budget,'a'*64,None,rc.FHFA,NOW)
    assert metric['status']=='late' and metric['latest_observation']==points[0]['date']
    payload={'schema':1,'generated':NOW.isoformat(),'metrics':[metric]}
    assert rc.validate_context(payload,{sid:spec},NOW,NOW.isoformat())
