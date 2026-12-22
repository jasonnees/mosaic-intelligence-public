"""Synthetic FRED server responses. No network, credentials, or copied public observations."""
from datetime import date, datetime, timezone
import hashlib
import json
from urllib.parse import urlencode

import pytest
import requests

import corporate_valuation as cv
import fred_observations as fred
import real_dollar_index as rd

NOW = datetime(2026, 11, 29, 1, tzinfo=timezone.utc)
AS_OF = date(2026, 11, 28)
START = date(2006, 1, 1)
KEY = 'synthetic-private-value'
DATA = {
    'RTWEXBGS': [('2006-01-01', '100'), ('2006-02-01', '.'), ('2026-10-01', '101.4')],
    'NCBCEPNW': [('2026-01-01', '200'), ('2026-07-01', '250')],
    'NCBCMDPNWMV': [('2026-01-01', '40'), ('2026-07-01', '50')],
    'NCBCMDPMVCE': [('2026-01-01', '20'), ('2026-07-01', '20')],
    'BOPTIMP': [('2026-09-01', '301000')],
    'BOPTEXP': [('2026-09-01', '272000')],
}


class Response:
    def __init__(self, params):
        self.url = fred.API_URL + '?' + urlencode(params)
        self.history = []
        self.status_code = 200
        self.headers = {'Content-Type': 'application/json; charset=UTF-8'}
        sid = params['series_id']
        self.payload = dict(realtime_start='2026-11-28', realtime_end='2026-11-28',
                            observation_start=params['observation_start'], observation_end='2026-11-28',
                            units='lin', output_type=1, file_type='json', sort_order='asc',
                            order_by='observation_date', count=len(DATA[sid]), offset=0, limit=1200,
                            observations=[dict(date=d, value=v, realtime_start='2026-11-28',
                                               realtime_end='2026-11-28') for d, v in DATA[sid]])
        self.closed = False

    def __enter__(self): return self
    def __exit__(self, *_): self.closed = True
    def raw(self): return json.dumps(self.payload).encode()
    def iter_content(self, chunk_size):
        raw = self.raw()
        for i in range(0, len(raw), chunk_size):
            yield raw[i:i+chunk_size]


@pytest.fixture
def transport(monkeypatch):
    calls = []
    monkeypatch.setenv('FRED_API_KEY', KEY)
    monkeypatch.setattr(fred, '_pace', lambda: None)
    monkeypatch.setattr(cv, 'utc_now', lambda: NOW)
    monkeypatch.setattr(cv, 'urlopen', lambda *_a, **_kw: pytest.fail('Unexpected CSV access'))

    def install(change=lambda r: None, selected=None):
        def get(url, *, params, allow_redirects, timeout, stream, headers):
            assert url == fred.API_URL and params['api_key'] == KEY
            assert not allow_redirects and stream and timeout == (8, 25)
            assert params['realtime_start'] == params['realtime_end'] == '2026-11-28'
            response = Response(params)
            calls.append((params['series_id'], response))
            if not selected or selected == params['series_id']:
                change(response)
            return response
        monkeypatch.setattr(requests, 'get', get)
        return calls
    return install


@pytest.mark.parametrize('sid', sorted(DATA))
def test_approved_ordered_rows_and_raw_digest(sid, transport):
    calls = transport()
    digests = {}
    assert fred.fetch_observations(sid, start=START, as_of=AS_OF, digests=digests) == DATA[sid]
    assert len(calls) == 1 and calls[0][1].closed
    assert digests == {sid: hashlib.sha256(calls[0][1].raw()).hexdigest()}


def test_key_and_series_gate_before_io(transport, monkeypatch):
    calls = transport()
    with pytest.raises(fred.FredError, match='request'):
        fred.fetch_observations('SP500', start=START, as_of=AS_OF)
    assert cv.valuation_context(NOW, offline=True)['metrics'][0]['status'] == 'unavailable'
    assert rd.build_real_dollar(NOW, offline=True) == rd._empty(NOW, rd.OFFLINE)
    monkeypatch.delenv('FRED_API_KEY')
    with pytest.raises(fred.FredError, match='key'):
        fred.fetch_observations('RTWEXBGS', start=START, as_of=AS_OF)
    assert not calls


@pytest.mark.parametrize('change', [
    lambda r: setattr(r, 'url', r.url.replace('RTWEXBGS', 'DTWEXBGS')),
    lambda r: setattr(r, 'history', [object()]),
    lambda r: setattr(r, 'status_code', 403),
    lambda r: setattr(r, 'status_code', 429),
    lambda r: r.headers.update({'Content-Type':'text/html'}),
    lambda r: setattr(r, 'raw', lambda: b'x' * (fred.MAX_BYTES + 1)),
    lambda r: setattr(r, 'raw', lambda: KEY.encode()),
    lambda r: r.payload.update(series_id='SP500'),
    lambda r: r.payload.update(realtime_end='2026-11-27'),
    lambda r: r.payload.update(units='pch'),
    lambda r: r.payload.update(offset=1),
    lambda r: r.payload.update(count=4),
    lambda r: r.payload['observations'][0].update(realtime_start='2026-11-27'),
    lambda r: r.payload['observations'][0].update(date='2005-12-01'),
    lambda r: r.payload['observations'][1].update(date='2006-01-01'),
    lambda r: r.payload['observations'][1].update(value='1,2'),
    lambda r: r.payload['observations'][1].update(value='NaN'),
    lambda r: r.payload['observations'][1].update(value='-1'),
    lambda r: r.payload['observations'][2].update(date='2026-11-01'),
])
def test_bad_source_never_falls_back_or_exposes_secrets(transport, change, capsys):
    calls = transport(change)
    data = rd.build_real_dollar(NOW)
    assert data['source'] == rd.API_SOURCE and data['error'] == rd.UNAVAILABLE
    assert not data['points'] and data['sha256'] is data['retrieved'] is None
    assert len(calls) == 1 and calls[0][1].closed
    assert KEY not in json.dumps(data) + capsys.readouterr().out
    rd.validate_real_dollar(data, NOW, NOW.isoformat())


def test_real_dollar_api_preserves_missing_months_and_digest(transport):
    calls = transport()
    data = rd.build_real_dollar(NOW)
    assert data['source'] == rd.API_SOURCE and data['points'][-1]['value'] == 101.4
    assert data['points'][1]['value'] is data['points'][2]['value'] is None
    assert data['sha256'] == hashlib.sha256(calls[0][1].raw()).hexdigest()
    assert KEY not in json.dumps(data)
    rd.validate_real_dollar(data, datetime.now(timezone.utc), NOW.isoformat())
    data['source'] = {**rd.API_SOURCE, 'csv_url': rd.SOURCE_URL}
    with pytest.raises(ValueError):
        rd.validate_real_dollar(data, datetime.now(timezone.utc), NOW.isoformat())


def test_api_valuation_same_vintage_hashes_and_quarter_end(transport):
    calls = transport()
    data = cv.valuation_context(NOW)
    assert cv.validate_valuation(data, NOW, NOW.isoformat())
    assert [sid for sid, _ in calls] == list(cv.METRICS)
    responses = {sid: hashlib.sha256(r.raw()).hexdigest() for sid, r in calls}
    for m in data['metrics']:
        assert m['response_sha256'] == responses[m['id']] and m['download_url'] == fred.API_URL
        assert m['latest_observation'] == '2026-09-30'
        assert m['points'][1] == {'date':'2026-06-30', 'value':None}
    assert KEY not in json.dumps(data)
    data['metrics'][0]['response_sha256'] = '0' * 64
    with pytest.raises(ValueError, match='inventory'):
        cv.validate_valuation(data, NOW, NOW.isoformat())


def fail_timeout(r):
    raise requests.Timeout(r.url)


@pytest.mark.parametrize('change', [
    lambda r: setattr(r, 'status_code', 403),
    fail_timeout,
    lambda r: r.payload.update(realtime_end='2026-11-27'),
    lambda r: r.payload['observations'][0].update(value='15'),
    lambda r: r.payload['observations'][0].update(date='2026-04-01'),
    lambda r: r.payload.update(count=1, observations=r.payload['observations'][:1]),
])
def test_valuation_failure_discards_the_entire_bundle(transport, change, capsys):
    calls = transport(change, selected='NCBCMDPMVCE')
    data = cv.valuation_context(NOW)
    assert cv.validate_valuation(data, NOW, NOW.isoformat()) and len(calls) == 3
    assert all(m['status'] == 'unavailable' and not m['points'] and m['source_sha256'] is None
               and m['retrieved'] is None and 'response_sha256' not in m for m in data['metrics'])
    assert KEY not in json.dumps(data) + capsys.readouterr().out


def test_context_requests_are_paced(monkeypatch):
    waits = []
    monkeypatch.setattr(fred, '_last_request', None)
    monkeypatch.setattr(fred.time, 'sleep', waits.append)
    monkeypatch.setattr(fred.time, 'monotonic', lambda: 10)
    fred._pace()
    fred._pace()
    assert waits == [0.6]


def test_unknown_exception_text_and_http_codes_cannot_enter_diagnostics():
    assert KEY not in str(fred.FredError(KEY, KEY))
    assert str(fred.FredError('http', 403)) == 'http 403'


def test_six_api_series_reach_only_the_dated_catalog_archive(tmp_path, transport, monkeypatch):
    """Exercise the release handoff with the real builders and a synthetic transport."""
    import macro_watch as watch
    import reading_archive as archive

    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return NOW.astimezone(tz)

    transport()
    monkeypatch.setattr(rd, 'datetime', Clock)
    monkeypatch.setattr(watch, 'datetime', Clock)
    generated = NOW.isoformat()
    rid = archive.release_id_for(generated)
    manifest = dict(generated=generated, release_id=rid, files={})
    _, sources, series = watch._fetch_trade(NOW)
    payloads = {
        'catalog.json': dict(generated=generated, release_id=rid, mode='scheduled', indicators=[]),
        'corporate-valuation.json': cv.valuation_context(NOW),
        'real-dollar-index.json': rd.build_real_dollar(NOW),
        'macro-watch.json': dict(generated=generated, sources=sources, series={'trade': series}),
    }
    for name, data in payloads.items():
        raw = json.dumps(data).encode()
        (tmp_path / name).write_bytes(raw)
        manifest['files'][name] = hashlib.sha256(raw).hexdigest()

    archive.retain(tmp_path, manifest, NOW, lambda _: pytest.fail('Unexpected previous release read'))
    for name, data in payloads.items():
        raw = (tmp_path / name).read_bytes()
        assert KEY.encode() not in raw
        published = archive.verify_file(raw, manifest, name)
        if name == 'catalog.json':
            rows = published.pop('reading_archive')
            assert rows.keys() == fred.SERIES
            for sid, row in rows.items():
                assert row['generated'] == row['retrieved'] == generated
                assert row['value'] == float(DATA[sid][-1][1])
                assert row['observed'] == ('2026-09-30' if sid in cv.METRICS else DATA[sid][-1][0])
        assert published == data
