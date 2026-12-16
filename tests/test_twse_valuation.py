import csv
from copy import deepcopy
from datetime import datetime, timezone, timedelta
import hashlib
import io

import pytest
import twse_valuation as tw

NOW = datetime(2026,12,15,12,tzinfo=timezone.utc)
ROWS = [
    ['20261215','2330','台積電','2000.00','1.10','114','20.36','7.41','2026Q3'],
    ['20261215','2317','鴻海','206.00','3.48','114','12.46','1.46','2026Q3'],
    ['20261215','2454','聯發科','3355.00','1.59','114','53.96','11.51','2026Q3'],
]


def source(rows=ROWS, headers=tw.HEADERS):
    f=io.StringIO()
    writer=csv.writer(f)
    writer.writerow(headers)
    writer.writerows(rows)
    return f.getvalue().encode()


def context(rows=ROWS):
    return tw.build_twse(NOW, get=lambda url: source(rows), clock=lambda: NOW)


def test_source_date_and_units_and_provenance():
    p=context()
    assert tw.validate_twse(p,NOW,NOW.isoformat())
    assert p['source_sha256']==hashlib.sha256(source()).hexdigest()
    assert p['source_row_count']==3 and p['trading_date']=='2026-12-15'
    a=p['listings'][0]
    assert (a['code'],a['close_twd'],a['pe'],a['pb'],a['yield_pct'],a['dividend_year'],a['report_quarter'])==(
        '2330',2000,20.36,7.41,1.10,2025,'2026Q3')
    assert p['currency']=='TWD'
    assert tw.assess_twse(p,NOW)['status']=='within_window'


def test_missing_values_and_missing_listing_are_not_zero():
    rows=deepcopy(ROWS[:2]);rows[0][4]=rows[0][6]=''
    p=context(rows)
    assert tw.validate_twse(p,NOW,NOW.isoformat())
    assert p['listings'][0]['pe'] is None and p['listings'][0]['yield_pct'] is None
    assert p['listings'][2]['listed'] is False and p['listings'][2]['close_twd'] is None
    status=tw.assess_twse(p,NOW)
    assert status['status']=='partial' and status['missing_listings']==['2454']
    assert set(status['missing_fields']['2330'])=={'pe','yield_pct'}


@pytest.mark.parametrize('col,val',[(0,'20261216'),(0,'20261214'),(0,'20261213'),(1,'2317'),(2,'wrong'),
    (3,'0'),(3,'NaN'),(4,'-1'),(5,'1150'),(6,'0'),(6,'inf'),(7,'not numeric'),(8,'2026Q4'),(8,'')])
def test_reject_future_mixed_duplicate_wrong_identity_and_numeric_errors(col,val):
    rows=deepcopy(ROWS);rows[0][col]=val
    with pytest.raises(ValueError):
        tw.parse_twse(source(rows), NOW.astimezone(tw.TAIPEI).date())
    result=context(rows)
    assert result['error'] and result['source_sha256'] is None
    assert all(not r['listed'] and r['pe'] is None for r in result['listings'])
    assert tw.validate_twse(result,NOW,NOW.isoformat())


def test_headers_and_empty_and_truncated_rows_rejected():
    for raw in (source([], tw.HEADERS),source(ROWS, tw.HEADERS[::-1]),source([ROWS[0][:-1]])):
        with pytest.raises(ValueError):
            tw.parse_twse(raw,NOW.date())


def test_holiday_tolerant_budget_in_taipei_calendar_not_a_session_sla():
    p=context()
    assert tw.assess_twse(p,NOW+timedelta(days=14))['status']=='within_window'
    assert tw.assess_twse(p,NOW+timedelta(days=14,hours=5))['status']=='late'
    assert tw.assess_twse(p,NOW)['expected_session']=='not_calendar_assessed'


def test_offline_does_not_call_remote_and_is_explicit():
    p=tw.build_twse(NOW,offline=True,get=lambda _: pytest.fail('Unexpected network call'))
    assert tw.validate_twse(p,NOW,NOW.isoformat())
    assert tw.assess_twse(p,NOW)['status']=='unavailable'
    assert p['source_sha256'] is None and p['trading_date'] is None


@pytest.mark.parametrize('mutate',[
    lambda p:p.update(schema=True),
    lambda p:p.update(age_budget_days=30),
    lambda p:p.update(source_sha256=None),
    lambda p:p.update(source_row_count=1),
    lambda p:p.update(retrieved='2026-12-14T00:00:00Z'),
    lambda p:p.update(trading_date='2026-12-16'),
    lambda p:p.update(error='bad'),
    lambda p:p['listings'][0].update(pe=True),
    lambda p:p['listings'][0].update(report_quarter=None),
    lambda p:p['listings'][0].update(listed=False),
    lambda p:p['listings'][0].update(code='9999'),
    lambda p:p['listings'][0].update(dividend_year=2028),
])
def test_health_rejects_inconsistent_published_payload(mutate):
    p=context()
    mutate(p)
    with pytest.raises(ValueError):
        tw.validate_twse(p,NOW,NOW.isoformat())


def test_incomplete_http_read_is_optional_source_failure():
    from http.client import IncompleteRead
    def interrupted(_):
        raise IncompleteRead(b'internal partial response', 2048)
    result=tw.build_twse(NOW,get=interrupted)
    assert tw.validate_twse(result,NOW,NOW.isoformat())
    assert result['error']=='TWSE download or schema could not be verified.'
    assert result['source_sha256'] is None and result['source_row_count']==0 and result['retrieved'] is None
    assert all(not r['listed'] and r['pe'] is None for r in result['listings'])
    assert tw.assess_twse(result,NOW)['status']=='unavailable'
    assert 'internal partial response' not in repr(result)


def test_small_clock_skew_cannot_advertise_future_taipei_session():
    before=datetime(2026,12,15,15,59,tzinfo=timezone.utc)
    after=before+timedelta(minutes=1)
    rows=deepcopy(ROWS)
    for row in rows:
        row[0]='20261216'
    result=tw.build_twse(before, get=lambda _:source(rows), clock=lambda:after)
    assert result['trading_date']=='2026-12-16'
    with pytest.raises(ValueError,match='Unexpected TWSE trading date'):
        tw.validate_twse(result,before,before.isoformat())
    state=tw.assess_twse(result,before)
    assert state['status']=='unavailable' and state['age_days']==-1
    assert tw.validate_twse(result,after,before.isoformat())
    assert tw.assess_twse(result,after)['status']=='within_window'
    # A future retrieval timestamp within allowed skew is acceptable only
    # when the actual observation date is not ahead of the assessment date.
    same_day=tw.build_twse(before, get=lambda _:source(ROWS), clock=lambda:after)
    assert tw.validate_twse(same_day,before,before.isoformat())


def test_transport_rejects_unapproved_url_before_request(monkeypatch):
    monkeypatch.setattr(tw, 'build_opener', lambda *_: pytest.fail('Unapproved request'))
    with pytest.raises(ValueError, match='Unapproved'):
        tw.fetch_csv(tw.URL.replace('BWIBBU_d', 'other'))


@pytest.mark.parametrize('final,status,mime,valid', [
    (tw.URL, 200, 'text/csv', True),
    (tw.URL, 302, 'text/csv', False),
    (tw.URL.replace('BWIBBU_d','other'), 200, 'text/csv', False),
    ('https://example.com/data.csv', 200, 'text/csv', False),
    (tw.URL, 200, 'text/html', False),
])
def test_transport_requires_exact_approved_response(monkeypatch, final, status, mime, valid):
    from email.message import Message
    class Response(io.BytesIO):
        def geturl(self):
            return final
    response = Response(source())
    response.status = status
    response.headers = Message()
    response.headers['Content-Type'] = mime
    class Opener:
        def open(self, req, timeout):
            assert req.full_url == tw.URL
            return response
    def opener(handler):
        assert handler.redirect_request(None,None,302,None,None,'https://example.com') is None
        return Opener()
    monkeypatch.setattr(tw, 'build_opener', opener)
    if valid:
        assert tw.fetch_csv(tw.URL) == source()
    else:
        with pytest.raises(ValueError):
            tw.fetch_csv(tw.URL)
