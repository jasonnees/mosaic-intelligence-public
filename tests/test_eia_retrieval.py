import json
from datetime import datetime
from unittest.mock import Mock

import pytest
import requests

from data_fetcher import DataFetchError, EIAClient, source_error
from risk_catalog import BY_ID
from risk_data import RiskDataService, assess_result


SERIES = 'ELEC.PRICE.US-RES.M'
TEST_KEY = 'synthetic-eia-key-do-not-disclose'
GOOD = {'response': {'data': [{'period': '2026-09', 'price': 18.17}]}}


def response(status=200, payload=GOOD, retry_after=None):
    result = requests.Response()
    result.status_code = status
    result.url = 'https://example.invalid/?api_key=' + TEST_KEY
    result._content = json.dumps(payload).encode()
    if retry_after is not None:
        result.headers['Retry-After'] = retry_after
    return result


def mocked_requests(monkeypatch, outcomes):
    get = Mock(side_effect=outcomes)
    sleep = Mock()
    monkeypatch.setattr('data_fetcher.requests.get', get)
    monkeypatch.setattr('data_fetcher.time.sleep', sleep)
    return get, sleep


def test_eia_retries_gateway_once_and_preserves_series(monkeypatch):
    get, sleep = mocked_requests(monkeypatch, [response(503), response()])
    frame = EIAClient(TEST_KEY).get_series(SERIES, 120)
    assert get.call_count == 2
    assert all(call.kwargs['timeout'] == 20 for call in get.call_args_list)
    sleep.assert_called_once_with(1)
    assert frame[SERIES].tolist() == [18.17]
    assert frame['date'].dt.strftime('%Y-%m-%d').tolist() == ['2026-09-01']


def test_eia_retries_rate_limit_with_bounded_cooldown(monkeypatch):
    get, sleep = mocked_requests(monkeypatch, [response(429, retry_after='12'), response()])
    assert not EIAClient(TEST_KEY).get_series(SERIES, 120).empty
    assert get.call_count == 2
    sleep.assert_called_once_with(12.0)


def test_eia_honors_http_date_retry_after(monkeypatch):
    clock = Mock()
    clock.now.side_effect = lambda tz=None: datetime(2026, 12, 16, 16, 0, tzinfo=tz)
    monkeypatch.setattr('data_fetcher.datetime', clock)
    get, sleep = mocked_requests(monkeypatch, [
        response(503, retry_after='Wed, 16 Dec 2026 16:00:15 GMT'), response()])
    assert not EIAClient(TEST_KEY).get_series(SERIES, 120).empty
    assert get.call_count == 2
    sleep.assert_called_once_with(15.0)


@pytest.mark.parametrize('status', [400, 401, 403, 404, 422])
def test_eia_does_not_retry_permanent_http_and_never_echoes_key(monkeypatch, status):
    get, sleep = mocked_requests(monkeypatch, [response(status)])
    with pytest.raises(DataFetchError) as caught:
        EIAClient(TEST_KEY).get_series(SERIES, 120)
    assert get.call_count == 1
    sleep.assert_not_called()
    assert caught.value.status_code == status
    assert f'HTTP {status}' in source_error('eia', caught.value)
    assert TEST_KEY not in str(caught.value) + source_error('eia', caught.value)
    assert caught.value.__suppress_context__


@pytest.mark.parametrize('header', ['31', 'NaN', 'bad-date', '-1'])
def test_eia_does_not_retry_early_or_unbounded(monkeypatch, header):
    get, sleep = mocked_requests(monkeypatch, [response(429, retry_after=header)])
    with pytest.raises(DataFetchError) as caught:
        EIAClient(TEST_KEY).get_series(SERIES, 120)
    assert caught.value.status_code == 429
    assert get.call_count == 1
    sleep.assert_not_called()


@pytest.mark.parametrize('error,reason', [
    (requests.Timeout(TEST_KEY), 'timeout'),
    (requests.ConnectionError(TEST_KEY), 'connection'),
])
def test_eia_transport_retries_are_bounded_and_sanitized(monkeypatch, error, reason):
    get, sleep = mocked_requests(monkeypatch, [error, error, error])
    with pytest.raises(DataFetchError) as caught:
        EIAClient(TEST_KEY).get_series(SERIES, 120)
    assert get.call_count == 3
    assert [call.args[0] for call in sleep.call_args_list] == [1, 2]
    assert caught.value.reason == reason
    assert f'({reason})' in source_error('eia', caught.value)
    assert TEST_KEY not in str(caught.value) + source_error('eia', caught.value)


def test_eia_exhaustion_leaves_missing_observation(monkeypatch):
    get, sleep = mocked_requests(monkeypatch, [response(502), response(503), response(503)])
    indicator = BY_ID[SERIES]
    result = RiskDataService(eia=EIAClient(TEST_KEY)).fetch(indicator, 365, '2026-12-16')
    observation = assess_result(result, indicator, '2026-12-16')
    assert get.call_count == 3
    assert result.frame.empty and result.live_ok is False
    assert result.provenance == 'Unavailable'
    assert 'HTTP 503' in result.error and TEST_KEY not in result.error
    assert observation.status == 'missing' and observation.watch == 'Unavailable'
    assert observation.value is None and observation.observed_at is None


@pytest.mark.parametrize('payload', [
    {}, {'response': {'data': {}}}, {'response': {'data': [{'wrong': 'schema'}]}},
    {'response': {'data': [GOOD['response']['data'][0], 'malformed']}},
])
def test_eia_invalid_schema_is_not_retried(monkeypatch, payload):
    get, sleep = mocked_requests(monkeypatch, [response(payload=payload)])
    with pytest.raises(DataFetchError) as caught:
        EIAClient(TEST_KEY).get_series(SERIES, 120)
    assert caught.value.reason == 'invalid response'
    assert get.call_count == 1
    sleep.assert_not_called()


def test_eia_valid_empty_response_remains_empty(monkeypatch):
    get, sleep = mocked_requests(monkeypatch, [response(payload={'response': {'data': []}})])
    assert EIAClient(TEST_KEY).get_series(SERIES, 120).empty
    assert get.call_count == 1
    sleep.assert_not_called()


def test_eia_malformed_json_never_retries_or_echoes_payload(monkeypatch):
    invalid = response()
    invalid._content = TEST_KEY.encode()
    get, sleep = mocked_requests(monkeypatch, [invalid])
    with pytest.raises(DataFetchError) as caught:
        EIAClient(TEST_KEY).get_series(SERIES, 120)
    assert caught.value.reason == 'invalid response'
    assert TEST_KEY not in str(caught.value) + source_error('eia', caught.value)
    assert get.call_count == 1
    sleep.assert_not_called()


@pytest.mark.parametrize('http_response', [None, response(503)])
def test_eia_tls_error_is_not_retried(monkeypatch, http_response):
    get, sleep = mocked_requests(monkeypatch, [requests.exceptions.SSLError(TEST_KEY, response=http_response)])
    with pytest.raises(DataFetchError) as caught:
        EIAClient(TEST_KEY).get_series(SERIES, 120)
    assert caught.value.reason == 'connection'
    assert TEST_KEY not in str(caught.value)
    assert get.call_count == 1
    sleep.assert_not_called()


@pytest.mark.parametrize('exception', [AttributeError(TEST_KEY), OverflowError(TEST_KEY)])
def test_eia_observation_parse_error_is_sanitized_not_retried(monkeypatch, exception):
    get, sleep = mocked_requests(monkeypatch, [response()])
    monkeypatch.setattr('data_fetcher.pd.DataFrame', Mock(side_effect=exception))
    with pytest.raises(DataFetchError) as caught:
        EIAClient(TEST_KEY).get_series(SERIES, 120)
    assert caught.value.reason == 'invalid response'
    assert TEST_KEY not in str(caught.value) + source_error('eia', caught.value)
    assert get.call_count == 1
    sleep.assert_not_called()
