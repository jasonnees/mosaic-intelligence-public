import hashlib
import json
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from unittest.mock import Mock

import pytest

import macro_watch


def shipping_comparison(now):
    return macro_watch._shipping_watch_from_source(now, macro_watch._port_rows)




def test_currency_fetch_derives_same_day_usd_cross_rates(monkeypatch):
    now = datetime(2026, 12, 13, tzinfo=timezone.utc)
    def fake_series(code, _now):
        value = {"USD": 2.0, "BRL": 10.0}.get(code, 4.0)
        return [{"date": "2026-12-11", "value": value}, {"date": "2026-12-12", "value": value * 1.1}], None
    monkeypatch.setattr(macro_watch, "_currency_series", fake_series)
    signals, sources, histories = macro_watch._fetch_currencies(now)
    brl = next(row for row in signals if row["id"] == "BRL")
    usd = next(row for row in signals if row["id"] == "USD")
    assert brl["quote"] == "BRL per USD"
    assert histories["BRL"][-1]["value"] == pytest.approx(5.0)
    assert histories["USD"][-1]["value"] == pytest.approx(1 / 2.2)
    assert brl["change_30d_pct"] is None
    assert len(sources) == 12


def test_shipping_routes_include_eight_distinct_chokepoint_ids():
    assert set(macro_watch.CHOKEPOINTS) == {
        "chokepoint1", "chokepoint2", "chokepoint3", "chokepoint4",
        "chokepoint5", "chokepoint6", "chokepoint7", "chokepoint11",
    }


def test_suez_cape_joint_move_is_a_possible_pattern_not_proof():
    signals = [
        {"id": "chokepoint1", "data_status": "current", "seasonal_baseline": 100,
         "seven_day_average": 70, "below_baseline_pct": 30},
        {"id": "chokepoint7", "data_status": "current", "seasonal_baseline": 100,
         "seven_day_average": 130, "below_baseline_pct": -30},
    ]
    pattern = macro_watch._shipping_route_patterns(signals)[0]
    assert pattern["status"] == "possible rerouting pattern"
    assert "does not prove the cause" in pattern["rule"]
    signals[1]["data_status"] = "late"
    assert macro_watch._shipping_route_patterns(signals)[0]["status"] == "not evaluated"



def test_treasury_auction_parser_uses_completed_records_and_sorts():
    payload = {"data": [
        {"comp_auction_close_date": "2026-12-11", "security_type": "Note", "security_term": "10-Year", "high_yield": "4.3", "bid_to_cover_ratio": "2.8"},
        {"comp_auction_close_date": "2026-12-10", "security_type": "Bill", "security_term": "4-Week", "high_yield": None, "bid_to_cover_ratio": "3.1"},
        {"comp_auction_close_date": "2026-12-12", "security_type": "Note", "security_term": "Upcoming", "high_yield": None, "bid_to_cover_ratio": None},
        {"comp_auction_close_date": "bad", "security_type": "Note", "security_term": "bad", "high_yield": "4.0", "bid_to_cover_ratio": "2.0"},
    ]}
    rows = macro_watch.parse_auction_rows(payload, date(2026, 12, 11))
    assert [row["date"] for row in rows] == ["2026-12-10", "2026-12-11"]
    assert rows[-1]["high_yield_pct"] == pytest.approx(4.3)
    assert rows[0]["high_yield_pct"] is None


def test_treasury_auction_fetch_is_context_only(monkeypatch):
    now = datetime(2026, 12, 13, tzinfo=timezone.utc)
    response = Mock()
    response.json.return_value = {"data": [
        {"comp_auction_close_date": "2026-12-11", "security_type": "Note", "security_term": "10-Year",
         "high_yield": "4.3", "bid_to_cover_ratio": "2.8"}
    ]}
    monkeypatch.setattr(macro_watch, "_get", lambda *args, **kwargs: response)
    watch, source, points = macro_watch._fetch_treasury_auctions(now)
    assert source["id"] == "debt:auctions"
    assert watch["status"] == "context"
    assert watch["latest_bid_to_cover_ratio"] == pytest.approx(2.8)
    assert len(points) == 1


def _ecb_response(currency='USD', now=None, *, body=None, status=200, mime='text/csv', url=None, history=None):
    from datetime import timedelta
    now = now or datetime(2026, 12, 12, tzinfo=timezone.utc)
    endpoint = f'{macro_watch.ECB_BASE}/D.{currency}.EUR.SP00.A'
    params = {'startPeriod': (now.date() - timedelta(days=450)).isoformat(), 'format': 'csvdata'}
    expected_url = macro_watch.requests.Request('GET', endpoint, params=params).prepare().url
    if body is None:
        header = 'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,UNIT,UNIT_MULT,TIME_PERIOD,OBS_VALUE\n'
        body = header + ''.join(f'EXR.D.{currency}.EUR.SP00.A,D,{currency},EUR,SP00,A,{currency},0,{day},{value}\n'
                                for day, value in [('2026-10-01','1.00'),('2026-11-11','1.00'),('2026-12-11','1.06')])
    return Mock(status_code=status, url=url or expected_url, history=history or [],
                headers={'Content-Type': mime}, content=body.encode('utf-8'))


def test_ecb_csv_parsing_and_currency_threshold():
    get = Mock(return_value=_ecb_response())
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(macro_watch.requests, 'get', get)
        points, receipt = macro_watch._currency_series('USD', datetime(2026, 12, 12, tzinfo=timezone.utc))

    assert [point['date'] for point in points] == ['2026-10-01', '2026-11-11', '2026-12-11']
    assert receipt == {'accepted_attempt': 1, 'http_date_utc': None, 'http_age_seconds': None,
                       'http_last_modified_utc': None}
    signal, source, _ = macro_watch._currency_watch(
        'USD', 'US dollar', {'points': points, 'url': 'https://example.test'},
        datetime(2026, 12, 12, tzinfo=timezone.utc),
        datetime(2026, 12, 12, tzinfo=timezone.utc),
    )
    assert signal['status'] == 'watch'
    assert signal['change_30d_pct'] == pytest.approx((1.06 / 1.00 - 1) * 100)
    assert source['status'] == 'current'



@pytest.mark.parametrize('first', ['timeout', 'gateway', 'connection'])
def test_ecb_transient_retry_recovers_with_shared_three_attempt_budget(monkeypatch, capsys, first):
    fail = {'timeout': macro_watch.requests.Timeout('private upstream text'),
            'gateway': _ecb_response('MXN', status=503),
            'connection': macro_watch.requests.ConnectionError('private upstream text')}[first]
    get = Mock(side_effect=[fail, macro_watch.requests.Timeout(), _ecb_response('MXN')])
    sleep = Mock()
    monkeypatch.setattr(macro_watch.requests, 'get', get)
    monkeypatch.setattr(macro_watch.time, 'sleep', sleep)
    points, receipt = macro_watch._currency_series('MXN', datetime(2026,12,12,tzinfo=timezone.utc))
    assert points[-1] == {'date': '2026-12-11', 'value': 1.06}
    assert receipt == {'accepted_attempt': 3, 'http_date_utc': None, 'http_age_seconds': None,
                       'http_last_modified_utc': None}
    assert get.call_count == 3
    assert [call.kwargs['timeout'] for call in get.call_args_list] == [(5,25),(5,55),(5,55)]
    assert all(call.kwargs['allow_redirects'] is False for call in get.call_args_list)
    assert all(call.args == get.call_args_list[0].args and call.kwargs['params'] == get.call_args_list[0].kwargs['params'] for call in get.call_args_list)
    assert [call.args for call in sleep.call_args_list] == [(1,),(3,)]
    assert 'private upstream text' not in capsys.readouterr().out


def test_ecb_persistent_timeout_stays_unavailable_after_three_attempts(monkeypatch):
    get = Mock(side_effect=macro_watch.requests.Timeout())
    monkeypatch.setattr(macro_watch.requests, 'get', get)
    monkeypatch.setattr(macro_watch.time, 'sleep', Mock())
    with pytest.raises(macro_watch.ECBSourceError) as rejected:
        macro_watch._currency_series('MXN', datetime(2026,12,12,tzinfo=timezone.utc))
    assert rejected.value.public_message == 'Source request timed out'
    assert get.call_count == 3


@pytest.mark.parametrize('mode,category', [
    ('redirect','source_identity'),('changed_url','source_identity'),('history','source_identity'),
    ('mime','source_mime'),('key','source_identity'),('unit','source_identity'),('malformed','source_schema'),
    ('duplicate_header','source_schema'),('duplicate_date','source_schema'),('future','source_schema'),
    ('invalid_value','source_schema'),('extra_field','source_schema'),('ssl','transport_security'),
    ('proxy','transport_security'),('401','http_status'),('403','http_status'),('429','http_status'),('404','http_status'),('500','http_status')])
def test_ecb_nontransient_failures_never_retry_or_expose_payload(monkeypatch, mode, category, capsys):
    r = _ecb_response('MXN')
    if mode == 'redirect': r.status_code = 302
    elif mode == 'changed_url': r.url = 'https://example.test/unapproved'
    elif mode == 'history': r.history = [Mock()]
    elif mode == 'mime': r.headers = {'Content-Type':'text/html'}
    elif mode == 'key': r.content = r.content.replace(b'EXR.D.MXN.EUR.SP00.A', b'EXR.D.USD.EUR.SP00.A')
    elif mode == 'unit': r.content = r.content.replace(b',A,MXN,0,',b',A,USD,0,')
    elif mode == 'malformed': r.content = b'<html>private upstream text</html>'
    elif mode == 'duplicate_header': r.content = r.content.replace(b'KEY,FREQ',b'KEY,KEY')
    elif mode == 'duplicate_date': r.content += r.content.splitlines()[-1] + b'\n'
    elif mode == 'future': r.content = r.content.replace(b'2026-12-11',b'2026-12-13')
    elif mode == 'invalid_value': r.content = r.content.replace(b'1.06',b'nan')
    elif mode == 'extra_field': r.content = r.content.replace(b'1.06',b'1.06,extra')
    elif mode == 'ssl': r = macro_watch.requests.exceptions.SSLError('private upstream text')
    elif mode == 'proxy': r = macro_watch.requests.exceptions.ProxyError('private upstream text')
    else: r.status_code = int(mode)
    get = Mock(side_effect=[r])
    monkeypatch.setattr(macro_watch.requests, 'get', get)
    sleep = Mock(); monkeypatch.setattr(macro_watch.time, 'sleep', sleep)
    with pytest.raises(macro_watch.ECBSourceError) as rejected:
        macro_watch._currency_series('MXN', datetime(2026,12,12,tzinfo=timezone.utc))
    assert rejected.value.category == category
    assert get.call_count == 1
    sleep.assert_not_called()
    assert 'private upstream text' not in capsys.readouterr().out


def test_ecb_explicit_missing_value_is_gap_not_zero_and_empty_is_not_retried(monkeypatch):
    r = _ecb_response('MXN');r.content = r.content.replace(b'1.06',b'')
    get = Mock(return_value=r)
    monkeypatch.setattr(macro_watch.requests,'get',get)
    points, receipt = macro_watch._currency_series('MXN', datetime(2026,12,12,tzinfo=timezone.utc))
    assert [p['date'] for p in points] == ['2026-10-01','2026-11-11']
    r.content = r.content.replace(b'1.00',b'')
    empty, receipt = macro_watch._currency_series('MXN', datetime(2026,12,12,tzinfo=timezone.utc))
    assert empty == [] and receipt['accepted_attempt'] == 1
    assert get.call_count == 2


def test_ecb_receipt_records_only_typed_allowlisted_headers_of_accepted_attempt(monkeypatch):
    now = datetime(2026, 12, 12, tzinfo=timezone.utc)
    rejected = _ecb_response('MXN', now, status=503)
    rejected.headers.update({'Date': 'Wed, 09 Dec 2026 12:00:00 GMT', 'Age': '888'})
    accepted = _ecb_response('MXN', now)
    accepted.headers.update({
        'Date': 'Sat, 12 Dec 2026 01:02:03 GMT',
        'Last-Modified': 'Fri, 11 Dec 2026 15:59:00 GMT',
        'Age': '0',
        'Set-Cookie': 'private upstream cookie',
        'Authorization': 'private upstream auth',
        'Location': 'https://example.test/?token=private upstream token',
        'X-Cache': 'untrusted cache claims',
    })
    get = Mock(side_effect=[rejected, accepted])
    sleep = Mock()
    monkeypatch.setattr(macro_watch.requests, 'get', get)
    monkeypatch.setattr(macro_watch.time, 'sleep', sleep)
    points, receipt = macro_watch._currency_series('MXN', now)
    assert points[-1]['date'] == '2026-12-11'
    assert receipt == {
        'accepted_attempt': 2, 'http_date_utc': '2026-12-12T01:02:03+00:00',
        'http_last_modified_utc': '2026-12-11T15:59:00+00:00', 'http_age_seconds': 0,
    }
    assert get.call_count == 2
    sleep.assert_called_once_with(1)
    assert 'private upstream' not in json.dumps(receipt)


@pytest.mark.parametrize('value', [None, '', 17, True, 'private upstream text',
                                  'Fri, 12 Dec 2026 01:02:03 GMT',  # weekday mismatch
                                  'Sat, 32 Dec 2026 01:02:03 GMT',
                                  'Sat, 12 Dec 2026 01:02:03 UTC',
                                  'Sat, 12 Dec 2026 01:02:03 GMT, private upstream text',
                                  'Sat, 12 Dec 2026 01:02:03 GMT\n'])
def test_ecb_receipt_rejects_invalid_or_noncanonical_http_dates(value):
    assert macro_watch._ecb_response_evidence({'Date': value, 'Last-Modified': value}, 1) == {
        'accepted_attempt': 1, 'http_date_utc': None, 'http_last_modified_utc': None,
        'http_age_seconds': None,
    }


@pytest.mark.parametrize('value', [None, '', -1, 0, True, '-1', '+1', '1.0', '1, 2', '1\n',
                                  ' 1', '１２', '99999999999', '2147483649', 'private upstream text'])
def test_ecb_receipt_rejects_invalid_or_oversized_age(value):
    assert macro_watch._ecb_response_evidence({'Age': value}, 1)['http_age_seconds'] is None


def test_ecb_receipt_keeps_raw_latest_and_pair_latest_separate(monkeypatch):
    now = datetime(2026, 12, 17, 18, 0, tzinfo=timezone.utc)
    class FixedClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now.astimezone(tz) if tz is not None else now.replace(tzinfo=None)
    monkeypatch.setattr(macro_watch, 'datetime', FixedClock)
    base_dates = [('2026-12-15', '2.0'), ('2026-12-17', '2.0')]
    rows = {
        'JPY': [('2026-12-15', '2.0'), ('2026-12-17', '')],  # publisher value gap
        'GBP': [('2026-12-15', '2.0'), ('2026-12-16', '2.0')],  # USD has no same-day Dec 16
        'INR': [('2026-12-16', '2.0')],  # no overlap at all
        'KRW': [('2026-12-17', '')],  # valid response, no usable value
        'MXN': None,  # malformed response
    }

    def get(url, **kwargs):
        code = url.split('/')[-1].split('.')[1]
        response = _ecb_response(code, now)
        response.headers.update({'Date': 'Thu, 17 Dec 2026 17:59:00 GMT', 'Age': '50',
                                 'Set-Cookie': 'private upstream cookie'})
        if code == 'MXN':
            response.content = b'<html>private upstream text</html>'
        else:
            header = response.content.splitlines()[0]
            response.content = header + b'\n' + ''.join(
                f'EXR.D.{code}.EUR.SP00.A,D,{code},EUR,SP00,A,{code},0,{day},{value}\n'
                for day, value in rows.get(code, base_dates)
            ).encode()
        return response

    request = Mock(side_effect=get)
    monkeypatch.setattr(macro_watch.requests, 'get', request)
    signals, sources, series = macro_watch._fetch_currencies(now)
    assert request.call_count == len(macro_watch.CCYS)
    source_by_code = {row['id'].split(':')[1]: row for row in sources}
    signal_by_code = {row['id']: row for row in signals}
    expected = {'USD': ('2026-12-17', '2026-12-17'), 'JPY': ('2026-12-15', '2026-12-15'),
                'GBP': ('2026-12-16', '2026-12-15'), 'INR': ('2026-12-16', None),
                'KRW': (None, None), 'MXN': (None, None)}
    for code, (raw, paired) in expected.items():
        source = source_by_code[code]
        receipt = source['ecb_receipt']
        assert set(receipt) == {'latest_raw_observation', 'latest_usd_raw_observation',
                                'latest_paired_observation', 'accepted_response'}
        assert receipt['latest_raw_observation'] == raw
        assert receipt['latest_usd_raw_observation'] == '2026-12-17'
        assert receipt['latest_paired_observation'] == source['latest_observation'] == paired
        assert signal_by_code[code]['observed_at'] == paired
        assert (series[code][-1]['date'] if series[code] else None) == paired
        if code == 'MXN':
            assert receipt['accepted_response'] is None
        else:
            assert receipt['accepted_response'] == {
                'accepted_attempt': 1, 'http_date_utc': '2026-12-17T17:59:00+00:00',
                'http_last_modified_utc': None, 'http_age_seconds': 50,
            }
        # The unchanged status and evaluation machinery gives the same results
        # if called without the diagnostic metadata.
        retrieved = datetime.fromisoformat(source['retrieved'])
        legacy_signal, legacy_source, _ = macro_watch._currency_watch(
            code, macro_watch.CCYS[code],
            {'points': series[code], 'url': source['url'], 'error': source['error']}, retrieved, now)
        assert signal_by_code[code] == legacy_signal
        assert {k: v for k, v in source.items() if k != 'ecb_receipt'} == legacy_source
    assert source_by_code['USD']['status'] == 'current'
    assert all(source_by_code[code]['status'] == 'expected_release_missing' for code in ('JPY', 'GBP'))
    for code in ('INR', 'KRW', 'MXN'):
        assert source_by_code[code]['status'] == 'unavailable'
        assert signal_by_code[code]['latest'] is None
        assert signal_by_code[code]['status'] == 'not evaluated'
    assert source_by_code['INR']['error'] == 'No same-day USD reference observations available'
    assert source_by_code['KRW']['error'] == 'No usable observations returned'
    assert 'private upstream' not in json.dumps(sources)


def test_ecb_receipt_failed_usd_has_no_paired_dates_even_with_valid_peer(monkeypatch):
    now = datetime(2026, 12, 17, 18, 0, tzinfo=timezone.utc)
    class FixedClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now.astimezone(tz) if tz is not None else now.replace(tzinfo=None)
    monkeypatch.setattr(macro_watch, 'datetime', FixedClock)
    def get(url, **kwargs):
        code = url.split('/')[-1].split('.')[1]
        response = _ecb_response(code, now, status=429 if code == 'USD' else 200)
        response.headers.update({'Date': 'Thu, 17 Dec 2026 17:59:00 GMT', 'Age': '28'})
        return response
    request = Mock(side_effect=get)
    monkeypatch.setattr(macro_watch.requests, 'get', request)
    signals, sources, histories = macro_watch._fetch_currencies(now)
    assert request.call_count == len(macro_watch.CCYS)
    for source, signal in zip(sources, signals):
        code = signal['id']
        receipt = source['ecb_receipt']
        assert receipt['latest_usd_raw_observation'] is None
        assert receipt['latest_paired_observation'] is None
        assert source['status'] == 'unavailable'
        assert signal['latest'] is None and signal['status'] == 'not evaluated'
        assert histories[code] == []
        if code == 'USD':
            assert receipt['latest_raw_observation'] is None and receipt['accepted_response'] is None
        else:
            assert receipt['latest_raw_observation'] == '2026-12-11'
            assert receipt['accepted_response']['http_age_seconds'] == 28


def test_ecb_exhausted_mxn_only_withholds_mxn_not_siblings(monkeypatch):
    now = datetime.now(timezone.utc)
    observed = macro_watch.assess_publication(None, now, now)['expected_observation_date']
    from threading import Lock
    lock = Lock(); calls = {}
    def get(url, **kwargs):
        currency = url.split('/')[-1].split('.')[1]
        with lock: calls[currency] = calls.get(currency,0) + 1
        if currency == 'MXN': raise macro_watch.requests.Timeout()
        r = _ecb_response(currency, now)
        # Stable exact approved series schema; latest date is already due.
        header = r.content.splitlines()[0]
        r.content = header + b'\n' + f'EXR.D.{currency}.EUR.SP00.A,D,{currency},EUR,SP00,A,{currency},0,{observed},2.0\n'.encode()
        return r
    monkeypatch.setattr(macro_watch.requests,'get',get)
    monkeypatch.setattr(macro_watch.time,'sleep',Mock())
    signals,sources,series = macro_watch._fetch_currencies(now)
    mxn = next(s for s in sources if s['id']=='currency:MXN')
    signal = next(s for s in signals if s['id']=='MXN')
    assert mxn['status']=='unavailable' and mxn['error']=='Source request timed out'
    assert mxn['ecb_receipt'] == {'latest_raw_observation': None, 'latest_usd_raw_observation': observed,
                                  'latest_paired_observation': None, 'accepted_response': None}
    assert signal['status']=='not evaluated' and signal['latest'] is None and series['MXN']==[]
    assert calls['MXN']==3 and all(calls[code]==1 for code in macro_watch.CCYS if code!='MXN')
    assert all(s['status']=='current' for s in sources if s['id']!='currency:MXN')
    assert series['JPY']==[{'date':observed,'value':1.0}]

def test_portwatch_parsing_accepts_dateonly_and_preserves_zero():
    points = macro_watch._normalise_port_rows([
        {'date': '2026-12-10', 'n_total': 0},
        {'date': '2026-12-11', 'n_total': 17},
        {'date': 'not-a-date', 'n_total': 99},
    ])

    assert points == [
        {'date': '2026-12-10', 'value': 0.0},
        {'date': '2026-12-11', 'value': 17.0},
    ]


def test_climate_csv_parser_marks_recent_observation_current(monkeypatch):
    response = Mock()
    response.text = (
        'date,2t,clim_91-20,ano_91-20,status,updated\n'
        '2026-12-10,275.1,274.8,0.3,PRELIMINARY,2026-12-11\n'
        '2026-12-11,275.3,274.8,0.5,PRELIMINARY,2026-12-12\n'
    )
    response.raise_for_status.return_value = None
    monkeypatch.setattr(macro_watch, '_get', lambda *args, **kwargs: response)

    signal, source, points = macro_watch._fetch_climate(
        datetime(2026, 12, 12, tzinfo=timezone.utc)
    )

    assert [point['value'] for point in points] == [0.3, 0.5]
    assert signal['preliminary'] is True
    assert signal['data_status'] == 'current'
    assert signal['status'] == 'not evaluated'  # Too little history for the seasonal rule.
    assert source['latest_observation'] == '2026-12-11'


@pytest.mark.parametrize(
    ('observed', 'status'),
    [
        (date(2026, 12, 11), 'current'),
        (date(2026, 12, 7), 'current'),
        (date(2026, 12, 6), 'late'),
        (date(2026, 12, 13), 'invalid'),
        (None, 'unavailable'),
    ],
)
def test_source_freshness_boundaries(observed, status):
    now = datetime(2026, 12, 12, tzinfo=timezone.utc)
    _, actual = macro_watch._age_status(observed, now, 5)
    assert actual == status


def test_stale_currency_observation_cannot_trigger_watch():
    now = datetime(2026, 12, 12, tzinfo=timezone.utc)
    points = [
        {'date': '2026-11-01', 'value': 1.0},
        {'date': '2026-12-01', 'value': 1.2},
        {'date': '2026-12-04', 'value': 1.3},
    ]
    signal, source, _ = macro_watch._currency_watch(
        'USD', 'US dollar', {'points': points, 'url': 'https://example.test'}, now, now
    )

    assert source['status'] == 'late'
    assert signal['data_status'] == 'late'
    assert signal['status'] == 'not evaluated'
    assert signal['latest'] is None


def test_offline_export_writes_valid_macro_json_and_manifest_hash(tmp_path):
    # The exporter reads these bundled history snapshots but makes no live requests
    # in offline mode. The destination remains isolated under pytest's temp folder.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
    import export_data

    output = tmp_path / 'data'
    manifest = export_data.export(output, offline=True)
    macro_path = output / 'macro-watch.json'
    exported = json.loads(macro_path.read_text())
    recorded_hash = manifest['files']['macro-watch.json']

    assert exported['generated'] == manifest['generated'] == json.loads((output / 'catalog.json').read_text())['generated']
    assert exported['schema'] == 1
    assert exported['sources'] == []
    assert exported['watches'] == {'currencies': [], 'shipping': [], 'climate': []}
    assert recorded_hash == hashlib.sha256(macro_path.read_bytes()).hexdigest()
    assert manifest['macro_watch_sources_current'] == 0
    assert manifest['macro_watch_sources_total'] == 0

    # All live-catalog-bound payloads use byte-identical addressed companions.
    from release_paths import release_id_for
    release_id = release_id_for(manifest['generated'])
    assert manifest['release_id'] == release_id == json.loads((output / 'catalog.json').read_text())['release_id']
    canonical = {name for name in manifest['files'] if not name.startswith('releases/')}
    independent = {'catalog.json', 'history.json', 'portfolio.json', 'boomer-source.json'}
    assert independent <= canonical
    assert len(canonical) == 94
    companions = canonical - independent
    assert len(companions) == 90
    twse = json.loads((output / 'twse-valuation.json').read_text())
    assert twse['generated'] == manifest['generated'] and twse['error']
    assert twse['trading_date'] is None and twse['source_sha256'] is None
    assert all(not row['listed'] for row in twse['listings'])
    assert manifest['twse_valuation_schema'] == json.loads((output / 'catalog.json').read_text())['twse_valuation_schema'] == 1
    erp = json.loads((output / 'implied-erp.json').read_text())
    assert erp['generated'] == manifest['generated'] and erp['error'] and erp['points'] == []
    assert manifest['implied_erp_schema'] == json.loads((output / 'catalog.json').read_text())['implied_erp_schema'] == 1
    equity_size = json.loads((output / 'wdi-equity-size.json').read_text())
    assert equity_size['generated'] == manifest['generated'] and equity_size['error'] and equity_size['points'] == []
    assert manifest['wdi_equity_size_schema'] == json.loads((output / 'catalog.json').read_text())['wdi_equity_size_schema'] == 1
    inventory = json.loads((output / 'commodity-inventory.json').read_text())
    assert inventory['generated'] == manifest['generated'] and inventory['error'] and inventory['points'] == []
    assert inventory['published'] is None and inventory['sha256'] is None
    assert manifest['commodity_inventory_schema'] == json.loads((output / 'catalog.json').read_text())['commodity_inventory_schema'] == 1
    dollar = json.loads((output / 'real-dollar-index.json').read_text())
    assert dollar['generated'] == manifest['generated'] and dollar['error'] and dollar['points'] == []
    assert dollar['retrieved'] is None and dollar['sha256'] is None
    assert manifest['real_dollar_schema'] == json.loads((output / 'catalog.json').read_text())['real_dollar_schema'] == 1
    company_path = output / 'company-research.json'
    companies = json.loads(company_path.read_text())
    assert companies['generated'] == manifest['generated']
    assert manifest['company_research_schema'] == json.loads((output / 'catalog.json').read_text())['company_research_schema'] == 1
    assert len(companies['companies']) == 25
    assert all(r['error'] and not r['annual'] and r['source_sha256'] is None for r in companies['companies'])
    global_path = output / 'global-company-research.json'
    global_companies = json.loads(global_path.read_text())
    assert global_companies['generated'] == manifest['generated']
    assert global_companies['as_of_utc'] == manifest['generated'][:10]
    assert global_companies['source_mode'] == 'offline'
    assert manifest['global_company_research_schema'] == json.loads((output / 'catalog.json').read_text())['global_company_research_schema'] == 1
    assert len(global_companies['companies']) == 5
    assert all(r['source_error'] and not r['annual'] and r['source_sha256'] is None and r['source_retrieved_at'] is None for r in global_companies['companies'])
    assert manifest['files']['global-company-research.json'] == hashlib.sha256(global_path.read_bytes()).hexdigest()
    boomer_path = output / 'boomer-source.json'
    boomer = json.loads(boomer_path.read_text())
    assert boomer['schema'] == 1 and boomer['status'] == 'unavailable' and boomer['points'] == []
    assert boomer['retrieved'] is None and boomer['sha256'] is None
    assert manifest['boomer_cycle_schema'] == json.loads((output / 'catalog.json').read_text())['boomer_cycle_schema'] == 1
    assert manifest['files']['boomer-source.json'] == hashlib.sha256(boomer_path.read_bytes()).hexdigest()
    for name in companions:
        alias = f'releases/{release_id}/{name}'
        assert (output / alias).read_bytes() == (output / name).read_bytes()
        assert manifest['files'][alias] == manifest['files'][name]
    assert set(manifest['files']) == canonical | {f'releases/{release_id}/{name}' for name in companions}
    assert len(manifest['files']) == 184  # below the existing 200-file health gate
    # The independent real-dollar context must not displace recently corrected rights holds.
    from market_history_rights import MARKER as MARKET_HOLD_MARKER, POLICY as MARKET_HOLD_POLICY
    assert manifest[MARKET_HOLD_MARKER] == json.loads((output / 'catalog.json').read_text())[MARKET_HOLD_MARKER] == MARKET_HOLD_POLICY
    from source_rights import WITHHELD_IDS, withheld_row, withheld_series
    catalog = json.loads((output / 'catalog.json').read_text())
    for sid in WITHHELD_IDS:
        row = next(i for i in catalog['indicators'] if i['series_id'] == sid)
        assert row == withheld_row(sid, manifest['generated'])
        assert json.loads((output / f'series/{sid}.json').read_text()) == withheld_series(sid, manifest['generated'])
    # Validate every new context together, while leaving the offline core-feed
    # failures and unavailable-source warnings intact.
    import check_health
    report = check_health.Report(datetime.now(timezone.utc))
    check_health.inspect_bundle(report, 'test', lambda name: (output / name).read_bytes())
    gates = {g['id']: g for g in report.gates}
    for suffix in ['manifest.coverage', 'manifest.integrity', 'release.companions',
                   'publication_rights.daily_market', 'publication_rights.portwatch_paths', 'publication_rights.portwatch',
                   'context.twse-valuation', 'context.implied-erp', 'context.wdi-equity-size', 'context.commodity-inventory', 'context.real-dollar-index', 'context.company-research', 'context.global-company-research']:
        assert gates['test.' + suffix]['status'] == 'PASS'
    for suffix in ['twse-valuation', 'implied-erp', 'wdi-equity-size', 'commodity-inventory', 'real-dollar-index', 'company-research', 'global-company-research']:
        assert gates['test.context_freshness.' + suffix]['status'] == 'WARN'
        assert gates['test.context_freshness.' + suffix]['alert'] is True
    global_health = gates['test.context_freshness.global-company-research']['details']
    assert global_health['requested_issuers'] == 5 and global_health['usable_latest_fcf'] == 0
    assert global_health['unavailable'] == ['ASML', 'NVO', 'SAP', 'TM', 'TSM']
    assert global_health['incomplete'] == global_health['late'] == []
    assert global_health['partial_history'] == global_health['unavailable']


def test_source_timeout_retries_once_then_returns_response(monkeypatch):
    response = Mock()
    get = Mock(side_effect=[macro_watch.requests.Timeout(), response])
    monkeypatch.setattr(macro_watch.requests, 'get', get)
    assert macro_watch._get('https://example.test') is response
    assert get.call_count == 2


def test_persistent_timeout_stops_after_two_attempts(monkeypatch):
    get = Mock(side_effect=macro_watch.requests.Timeout())
    monkeypatch.setattr(macro_watch.requests, 'get', get)
    with pytest.raises(macro_watch.requests.Timeout):
        macro_watch._get('https://example.test')
    assert get.call_count == 2


@pytest.mark.parametrize('status,expected', [(401, 1), (404, 1), (429, 1), (500, 1), (502, 2), (503, 2), (504, 2)])
def test_http_retry_is_limited_to_transient_gateway_errors(monkeypatch, status, expected):
    response = Mock(status_code=status)
    error = macro_watch.requests.HTTPError(response=response)
    get = Mock(side_effect=error)
    monkeypatch.setattr(macro_watch.requests, 'get', get)
    with pytest.raises(macro_watch.requests.HTTPError):
        macro_watch._get('https://example.test')
    assert get.call_count == expected


def test_seven_day_mean_rejects_gaps_and_duplicates():
    from datetime import timedelta
    end = date(2026, 12, 12)
    points = [{'date': (end - timedelta(days=i)).isoformat(), 'value': float(i)}
              for i in range(7)]
    assert macro_watch._seven_day_mean(points, end) == 3
    # Seven records, but only six distinct dates, must not masquerade as a week.
    assert macro_watch._seven_day_mean(points[:-1] + [points[0]], end) is None
    points[-1]['date'] = (end - timedelta(days=10)).isoformat()
    assert macro_watch._seven_day_mean(points, end) is None


def test_seven_day_mean_excludes_following_dates_and_nonfinite_values():
    from datetime import timedelta
    end = date(2026, 12, 12)
    points = [{'date': (end - timedelta(days=i)).isoformat(), 'value': 2.0}
              for i in range(7)]
    points.append({'date': (end + timedelta(days=1)).isoformat(), 'value': 999.0})
    assert macro_watch._seven_day_mean(points, end) == 2
    points[0]['value'] = float('nan')
    assert macro_watch._seven_day_mean(points, end) is None


def test_shipping_gap_cannot_trigger_disruption_watch(monkeypatch):
    from datetime import timedelta
    end = date(2026, 12, 12)
    rows = [{'date': (end - timedelta(days=i * 2)).isoformat(), 'n_total': 1}
            for i in range(7)]
    rows += [{'date': date(2025, 12, day).isoformat(), 'n_total': 100}
             for day in range(9, 16)]
    monkeypatch.setattr(macro_watch, '_port_rows', lambda _: rows)
    signals, sources, _ = shipping_comparison(
        datetime(2026, 12, 13, tzinfo=timezone.utc))
    assert all(source['status'] == 'current' for source in sources)
    assert all(signal['status'] == 'not evaluated' for signal in signals)
    assert all(signal['seven_day_average'] is None for signal in signals)


def test_currency_comparison_rejects_arbitrarily_old_baseline():
    points = [{'date': '2026-01-01', 'value': 1.0},
              {'date': '2026-12-11', 'value': 1.5}]
    now = datetime(2026, 12, 12, tzinfo=timezone.utc)
    signal, source, _ = macro_watch._currency_watch(
        'USD', 'US dollar', {'points': points, 'url': 'https://example.test'}, now, now)
    assert source['status'] == 'current'
    assert signal['status'] == 'not evaluated'
    assert signal['change_30d_pct'] is None
    assert signal['change_90d_pct'] is None
    assert signal['comparison_dates'] == {'30': None, '90': None}


def test_currency_comparison_allows_weekend_but_limits_gap():
    points = [{'date': '2026-11-06', 'value': 1.0},
              {'date': '2026-12-11', 'value': 1.1}]
    assert macro_watch._prior_point(points, 30)['date'] == '2026-11-06'
    points[0]['date'] = '2026-11-05'
    assert macro_watch._prior_point(points, 30) is None


@pytest.mark.parametrize('has30,has90,move,expected', [
    (True, False, 1.01, 'not evaluated'),
    (False, True, 1.01, 'not evaluated'),
    (True, True, 1.01, 'no signal'),
    (True, False, 1.10, 'watch'),
    (False, True, 1.10, 'watch'),
    (False, False, 1.10, 'not evaluated'),
])
def test_currency_partial_coverage_cannot_clear_watch(has30, has90, move, expected):
    points = []
    if has90:
        points.append({'date': '2026-09-11', 'value': 1.0})
    if has30:
        points.append({'date': '2026-11-11', 'value': 1.0})
    points.append({'date': '2026-12-11', 'value': move})
    now = datetime(2026, 12, 12, tzinfo=timezone.utc)
    signal, _, _ = macro_watch._currency_watch(
        'USD', 'US dollar', {'points': points, 'url': 'https://example.test'}, now, now)
    assert signal['status'] == expected


@pytest.mark.parametrize('value,expected', [
    (-7, []), (0, [0.0]), (12, [12.0]), (float('nan'), []),
    (float('inf'), []), ('invalid', []),
])
def test_shipping_counts_must_be_nonnegative_finite(value, expected):
    points = macro_watch._normalise_port_rows([{'date': '2026-12-11', 'n_total': value}])
    assert [p['value'] for p in points] == expected


@pytest.mark.parametrize('current, expected_status, expected_drop', [
    (75, 'watch', 25), (76, 'no signal', 24),
])
def test_shipping_requires_three_complete_matched_years(monkeypatch, current, expected_status, expected_drop):
    from datetime import timedelta
    end = date(2026, 12, 1)
    rows = [{'date': (end - timedelta(days=i)).isoformat(), 'n_total': current}
            for i in range(7)]
    for year in (2023, 2024, 2025):
        rows += [{'date': (end.replace(year=year) - timedelta(days=i)).isoformat(), 'n_total': 100}
                 for i in range(7)]
    monkeypatch.setattr(macro_watch, '_port_rows', lambda _: rows)
    signals, _, _ = shipping_comparison(datetime(2026, 12, 2, tzinfo=timezone.utc))
    for signal in signals:
        assert signal['status'] == expected_status
        assert signal['below_baseline_pct'] == expected_drop
        assert signal['seasonal_baseline'] == 100
        assert signal['seasonal_coverage_years'] == 3
        assert signal['seasonal_candidate_years'] == 5
        assert signal['seasonal_minimum_years'] == 3
        assert signal['seasonal_contributing_years'] == [2023, 2024, 2025]
        assert signal['seasonal_windows'][0] == {'year': 2023, 'start': '2023-11-25',
                                         'end': '2023-12-01', 'mean': 100}


def test_shipping_incomplete_historical_window_is_not_evaluated(monkeypatch):
    from datetime import timedelta
    end = date(2026, 12, 1)
    rows = [{'date': (end - timedelta(days=i)).isoformat(), 'n_total': 75}
            for i in range(7)]
    rows += [{'date': f'2025-12-{day:02}', 'n_total': 100} for day in range(1, 5)]
    monkeypatch.setattr(macro_watch, '_port_rows', lambda _: rows)
    signals, _, _ = shipping_comparison(datetime(2026, 12, 2, tzinfo=timezone.utc))
    for signal in signals:
        assert signal['seven_day_average'] == 75
        assert signal['status'] == 'not evaluated'
        assert signal['seasonal_baseline'] is None
        assert signal['below_baseline_pct'] is None
        assert signal['seasonal_coverage_years'] == 0


def test_shipping_two_complete_years_and_partial_third_are_insufficient():
    from datetime import timedelta
    points = []
    for year, count in ((2023, 7), (2024, 7), (2025, 6)):
        end = date(year, 1, 3)
        points += [{'date': (end - timedelta(days=i)).isoformat(), 'value': 100}
                   for i in range(count)]
    baseline, coverage = macro_watch._seasonal_port_baseline(points, '2026-01-03')
    assert baseline is None
    assert coverage['contributing_years'] == 2
    assert coverage['windows'][0]['start'] == '2022-12-28'


def test_shipping_leap_day_does_not_substitute_other_dates():
    from datetime import timedelta
    points = [{'date': (date(2023, 2, 28) - timedelta(days=i)).isoformat(), 'value': 100}
              for i in range(7)]
    baseline, coverage = macro_watch._seasonal_port_baseline(points, '2024-02-29')
    assert baseline is None
    assert coverage['contributing_years'] == 0


@pytest.mark.parametrize('retrieved,now,expected', [
    ('2026-12-13T12:00+00:00', '2026-12-13T12:00+00:00', 'current'),
    ('2026-12-14T14:00+00:00', '2026-12-14T14:00+00:00', 'current'),
    ('2026-12-14T17:00+00:00', '2026-12-14T17:01+00:00', 'expected_release_missing'),
    ('2026-12-14T06:25+00:00', '2026-12-14T17:01+00:00', 'snapshot_behind'),
])
def test_currency_release_calendar_withholds_old_fixing_signals(retrieved, now, expected):
    points = [{'date': '2026-09-11', 'value': 1}, {'date': '2026-11-11', 'value': 1},
              {'date': '2026-12-11', 'value': 1.1}]
    signal, source, _ = macro_watch._currency_watch('USD', 'US dollar',
        {'points': points, 'url': 'https://example.test'},
        datetime.fromisoformat(retrieved), datetime.fromisoformat(now))
    assert source['retrieval_status'] == 'success'
    assert source['observation_status'] == 'current'
    assert source['publication_status'] == expected
    assert source['status'] == signal['data_status'] == expected
    assert signal['status'] == ('watch' if expected == 'current' else 'not evaluated')
    assert signal['latest'] == (1.1 if expected == 'current' else None)


def test_currency_known_missing_fixing_stays_unevaluated_after_next_deadline():
    points = [{'date': '2026-09-11', 'value': 1}, {'date': '2026-11-11', 'value': 1},
              {'date': '2026-12-11', 'value': 1.1}]
    retrieved = datetime(2026, 12, 14, 17, 1, tzinfo=timezone.utc)
    now = datetime(2026, 12, 15, 17, 1, tzinfo=timezone.utc)
    signal, source, _ = macro_watch._currency_watch('USD', 'US dollar',
        {'points': points, 'url': 'https://example.test'}, retrieved, now)
    assert source['retrieval_status'] == 'success'
    assert source['observation_status'] == 'current'
    assert source['status'] == signal['data_status'] == 'expected_release_missing'
    assert signal['status'] == 'not evaluated'
    assert signal['latest'] is None
    assert source['missed_observation_date'] == signal['missed_observation_date'] == '2026-12-14'
    assert source['expected_observation_date'] == '2026-12-15'


@pytest.mark.parametrize('reverse', [False, True])
def test_portwatch_rejects_conflicting_same_day_counts_regardless_of_row_order(reverse):
    rows = [{'date': '2026-12-01', 'n_total': 15},
            {'date': '2026-12-01T12:00:00Z', 'n_total': 150}]
    if reverse:
        rows.reverse()
    with pytest.raises(macro_watch.ConflictingPortWatchDate):
        macro_watch._normalise_port_rows(rows)


def test_portwatch_identical_overlap_preserves_zero_and_single_observation():
    rows = [{'date': '2026-12-01', 'n_total': 0},
            {'date': '2026-12-01T00:00:00Z', 'n_total': '0.0'}]
    assert macro_watch._normalise_port_rows(rows) == [{'date': '2026-12-01', 'value': 0.0}]


def test_portwatch_conflict_isolated_to_affected_route(monkeypatch):
    from datetime import timedelta
    end = date(2026, 12, 1)
    rows = [{'date': (end - timedelta(days=i)).isoformat(), 'n_total': 75}
            for i in range(7)]
    bad = rows + [{'date': end.isoformat(), 'n_total': 99}]
    monkeypatch.setattr(macro_watch, '_port_rows', lambda cp: bad if cp == 'chokepoint1' else rows)
    signals, sources, series = shipping_comparison(datetime(2026, 12, 2, tzinfo=timezone.utc))
    affected = next(row for row in signals if row['id'] == 'chokepoint1')
    src = next(row for row in sources if row['id'] == 'portwatch:chokepoint1')
    assert affected['data_status'] == 'unavailable'
    assert affected['status'] == 'not evaluated'
    assert affected['latest_transits'] is None and affected['seven_day_average'] is None
    assert affected['seasonal_baseline'] is None and affected['below_baseline_pct'] is None
    assert src['status'] == 'unavailable' and 'conflicting transit counts' in src['error']
    assert series['chokepoint1'] == []
    unaffected = [row for row in signals if row['id'] != 'chokepoint1']
    assert len(unaffected) == 7 and all(row['data_status'] == 'current' and row['seven_day_average'] == 75 for row in unaffected)


def _port_response(url, params, payload, *, status=200, mime='application/json; charset=utf-8', resolved=None):
    response = macro_watch.requests.Response()
    response.status_code = status
    response.url = resolved or macro_watch.requests.Request('GET', url, params=params).prepare().url
    response.headers['Content-Type'] = mime
    response._content = json.dumps(payload).encode() if not isinstance(payload, bytes) else payload
    return response


def _port_fixture(cp='chokepoint7', day='2026-12-13', count=63, more=False):
    return {'features': [{'attributes': {'portid': cp, 'date': day, 'n_total': count}}],
            'exceededTransferLimit': more}


@pytest.mark.parametrize('code', [500, 502, 503, 504])
def test_portwatch_transient_arcgis_error_retries_same_approved_page_once(monkeypatch, capsys, code):
    payloads = iter([{'error': {'code': code, 'message': 'do not publish upstream text'}}, _port_fixture()])
    def get(url, *, params, **kwargs):
        assert url == macro_watch.PORTWATCH_LAYER + '/query'
        assert params['resultOffset'] == 0
        assert params['where'] == "portid='chokepoint7'"
        assert kwargs['allow_redirects'] is False
        assert kwargs['timeout'] == macro_watch.TIMEOUT
        return _port_response(url, params, next(payloads))
    mock = Mock(side_effect=get)
    monkeypatch.setattr(macro_watch.requests, 'get', mock)
    rows = macro_watch._port_rows('chokepoint7', request_get=macro_watch.requests.get)
    assert macro_watch._normalise_port_rows(rows) == [{'date': '2026-12-13', 'value': 63.0}]
    assert mock.call_count == 2
    assert capsys.readouterr().out == (
        f'PortWatch page failure: chokepoint=chokepoint7 offset=0 attempt=1/2 category=arcgis_error code={code}\n')


@pytest.mark.parametrize('payload,category', [
    ({'error': {'code': n, 'message': 'sensitive upstream text'}}, 'arcgis_error')
    for n in (400, 401, 403, 404, 429, 498, 499)
] + [
    ({'error': {'code': '503', 'message': 'sensitive upstream text'}}, 'invalid_error_envelope'),
    ({'error': {'code': 503}, **_port_fixture()}, 'invalid_error_envelope'),
    ({'error': None}, 'invalid_error_envelope'),
    (b'not-json sensitive upstream text', 'malformed_json'),
    ([], 'invalid_envelope'),
    ({}, 'invalid_page'),
    ({'features': []}, 'invalid_page'),
    ({'features': [], 'exceededTransferLimit': True}, 'invalid_page'),
    ({'features': {}}, 'invalid_page'),
    ({'features': [None]}, 'invalid_page'),
    ({'features': [{'attributes': []}]}, 'invalid_page'),
    (_port_fixture(cp='chokepoint11'), 'invalid_page'),
    ({**_port_fixture(), 'exceededTransferLimit': 'true'}, 'invalid_page'),
    ({'features': _port_fixture()['features'] * 1001}, 'invalid_page'),
])
def test_portwatch_permanent_or_malformed_page_fails_closed_without_retry(monkeypatch, capsys, payload, category):
    mock = Mock(side_effect=lambda url, params, **kw: _port_response(url, params, payload))
    monkeypatch.setattr(macro_watch.requests, 'get', mock)
    with pytest.raises(macro_watch.PortWatchPageError, match=category):
        macro_watch._port_rows('chokepoint7', request_get=macro_watch.requests.get)
    assert mock.call_count == 1
    diagnostic = capsys.readouterr().out
    assert f'offset=0 attempt=1/2 category={category}' in diagnostic
    assert 'sensitive' not in diagnostic and 'https:' not in diagnostic


@pytest.mark.parametrize('first,second', [
    ('timeout', 'arcgis'), ('arcgis', 'timeout'), ('arcgis', 'arcgis'),
    ('http502', 'arcgis'), ('arcgis', 'http502'),
])
def test_portwatch_combined_transport_and_arcgis_retry_budget_is_two(monkeypatch, capsys, first, second):
    failures = iter([first, second])
    def get(url, params, **kwargs):
        failure = next(failures)
        if failure == 'timeout':
            raise macro_watch.requests.Timeout('never publish exception text')
        if failure == 'http502':
            return _port_response(url, params, {}, status=502)
        return _port_response(url, params, {'error': {'code': 503, 'message': 'upstream secret'}})
    mock = Mock(side_effect=get)
    monkeypatch.setattr(macro_watch.requests, 'get', mock)
    with pytest.raises(macro_watch.PortWatchPageError):
        macro_watch._port_rows('chokepoint7', request_get=macro_watch.requests.get)
    assert mock.call_count == 2
    diagnostic = capsys.readouterr().out
    assert diagnostic.count('PortWatch page failure') == 2
    assert 'attempt=1/2' in diagnostic and 'attempt=2/2' in diagnostic
    assert 'never publish' not in diagnostic and 'upstream secret' not in diagnostic


@pytest.mark.parametrize('mode,category', [
    ('redirect', 'source_identity'), ('wrong_url', 'source_identity'),
    ('history', 'source_identity'), ('html', 'source_mime'), ('http429', 'http_status'),
    ('http500', 'http_status'), ('ssl', 'transport_security'), ('proxy', 'transport_security'),
])
def test_portwatch_transport_identity_and_mime_fail_closed(monkeypatch, capsys, mode, category):
    def get(url, params, **kwargs):
        assert kwargs['allow_redirects'] is False
        if mode == 'ssl':
            raise macro_watch.requests.exceptions.SSLError('do not print transport details')
        if mode == 'proxy':
            raise macro_watch.requests.exceptions.ProxyError('do not print proxy details')
        response = _port_response(url, params, _port_fixture(),
                                  status=302 if mode == 'redirect' else 429 if mode == 'http429' else 500 if mode == 'http500' else 200,
                                  resolved='https://unapproved.example/secret' if mode == 'wrong_url' else None,
                                  mime='text/html' if mode == 'html' else 'application/json')
        if mode == 'history':
            response.history = [Mock()]
        return response
    mock = Mock(side_effect=get)
    monkeypatch.setattr(macro_watch.requests, 'get', mock)
    with pytest.raises(macro_watch.PortWatchPageError, match=category):
        macro_watch._port_rows('chokepoint7', request_get=macro_watch.requests.get)
    assert mock.call_count == 1
    diagnostic = capsys.readouterr().out
    assert f'offset=0 attempt=1/2 category={category}' in diagnostic
    assert 'https:' not in diagnostic and 'do not print' not in diagnostic


def test_portwatch_pagination_retries_only_failed_offset_and_keeps_valid_dates(monkeypatch, capsys):
    payloads = iter([
        _port_fixture(day='2026-12-11', count=0, more=True),
        {'error': {'code': 504}},
        _port_fixture(day='2026-12-13', more=False),
    ])
    offsets = []
    def get(url, params, **kwargs):
        offsets.append(params['resultOffset'])
        return _port_response(url, params, next(payloads))
    monkeypatch.setattr(macro_watch.requests, 'get', get)
    points = macro_watch._normalise_port_rows(macro_watch._port_rows('chokepoint7', request_get=macro_watch.requests.get))
    assert offsets == [0, 1, 1]
    assert points == [{'date': '2026-12-11', 'value': 0.0}, {'date': '2026-12-13', 'value': 63.0}]
    assert macro_watch._seven_day_mean(points, date(2026, 12, 13)) is None
    assert 'offset=1 attempt=1/2 category=arcgis_error code=504' in capsys.readouterr().out


def test_portwatch_empty_later_page_discards_partial_route_and_keeps_other_routes(monkeypatch, capsys):
    def get(url, params, **kwargs):
        cp = params['where'].split("'")[1]
        data = (_port_fixture(cp=cp, more=True) if params['resultOffset'] == 0 else
                {'features': [], 'exceededTransferLimit': False}) if cp == 'chokepoint7' else _port_fixture(cp=cp)
        return _port_response(url, params, data)
    mock = Mock(side_effect=get)
    monkeypatch.setattr(macro_watch.requests, 'get', mock)
    signals, sources, series = macro_watch._shipping_watch_from_source(
        datetime(2026, 12, 16, tzinfo=timezone.utc),
        lambda cp: macro_watch._port_rows(cp, request_get=mock))
    affected = next(row for row in signals if row['id'] == 'chokepoint7')
    src = next(row for row in sources if row['id'] == 'portwatch:chokepoint7')
    assert mock.call_count == 9
    assert affected['data_status'] == 'unavailable' and affected['status'] == 'not evaluated'
    assert affected['latest_transits'] is None and affected['observed_at'] is None
    assert affected['seasonal_baseline'] is None and series['chokepoint7'] == []
    assert src['latest_observation'] is None and src['status'] == 'unavailable'
    assert all(row['data_status'] == 'current' for row in signals if row['id'] != 'chokepoint7')
    assert 'chokepoint=chokepoint7 offset=1 attempt=1/2 category=invalid_page' in capsys.readouterr().out


def test_ecb_grouped_request_preserves_identity_and_missing_dollar(monkeypatch):
    now = datetime(2026, 12, 12, tzinfo=timezone.utc)
    lines = _ecb_response().content.decode().splitlines()
    jpy = _ecb_response('JPY').content.decode().splitlines()[1:]
    key = '+'.join(macro_watch.CCYS)
    for rows, paired in [(lines + jpy, True), ([lines[0]] + jpy, False)]:
        request = Mock(return_value=_ecb_response(key, body='\n'.join(rows)))
        monkeypatch.setattr(macro_watch.requests, 'get', request)
        _, sources, histories = macro_watch._fetch_ecb_panel(now)
        assert request.call_count == 1
        assert bool(histories['JPY']) is paired
        assert not histories['CHF']
        assert len(sources) == len(macro_watch.CCYS)
        if paired:
            assert histories['JPY'][-1]['value'] == pytest.approx(1)
    for bad in [jpy[0], jpy[0].replace('EXR.D.JPY', 'EXR.D.USD'), jpy[0].replace('JPY', 'XYZ')]:
        with pytest.raises(macro_watch.ECBSourceError):
            macro_watch._parse_ecb_panel('\n'.join(lines+jpy+[bad]).encode(), macro_watch.CCYS,
                                         datetime(2026, 1, 1).date(), now.date())
