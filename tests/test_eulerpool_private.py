"""Synthetic data only. The public build never needs an Eulerpool credential."""
from datetime import date, datetime, timezone
from pathlib import Path
import sys

import pytest
import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import eulerpool_private as ep
from source_rights import WITHHELD_IDS

NOW = datetime(2026, 12, 23, tzinfo=timezone.utc)
DAY = NOW.date()


def sample(sid='SP500'):
    return {'series_id': sid, 'units': ep.UNITS[sid], 'frequency': ep.BY_ID[sid].frequency.title(),
            'observations': [{'date': '2026-12-01', 'value': '101.5'},
                             {'date': '2026-11-01', 'value': 100}]}


class Response:
    def __init__(self, sid, status=200):
        self.status_code = status
        self.headers = {'Content-Type': 'application/json; charset=utf-8'}
        self.content = b'{}'
        self.sid = sid

    def json(self):
        return sample(self.sid)


def test_private_sources_are_fixed_and_observed_in_order():
    assert set(ep.UNITS) == WITHHELD_IDS == {s for ids in ep.GROUPS.values() for s in ids}
    calls = []

    def get(url, **kwargs):
        calls.append(url)
        assert url.startswith('https://api.eulerpool.com/api/1/macro/fred/observations/')
        assert not kwargs['allow_redirects']
        assert kwargs['headers']['Authorization'] == 'Bearer synthetic-only'
        assert set(kwargs['params']) == {'limit'}
        assert 'synthetic-only' not in url
        return Response(url.split('/')[-1])

    rows, issues = ep.collect('synthetic-only', DAY, get)
    assert len(rows) == len(calls) == 12
    assert not issues
    assert rows['SP500'][-1] == (date(2026, 12, 1), 101.5)
    html = ep.report(rows, issues, NOW)
    assert 'synthetic-only' not in html and '<script' not in html
    assert 'Data by Eulerpool' in html and 'Past update window' in html
    assert '+150 bp' in html and '+1.5%' in html
    assert html.index('<aside>') < html.index('<article>')


@pytest.mark.parametrize('change', [
    {'series_id': 'DJIA'}, {'units': 'USD'}, {'frequency': 'monthly'},
    {'observations': []}, {'observations': [{'date': '2026-12-25', 'value': 1}]},
    {'observations': [{'date': '2026-12-22', 'value': 'nan'}]},
    {'observations': [{'date': '2026-12-22', 'value': True}]},
    {'observations': [{'date': '2026-12-22', 'value': 1}]*2},
])
def test_unverifiable_series_rejected(change):
    with pytest.raises(ValueError):
        ep.parse('SP500', {**sample(), **change}, DAY)


@pytest.mark.parametrize('status', [401, 429])
def test_no_retries_or_leak_on_authentication_or_quota_error(status):
    calls = []

    def get(url, **kwargs):
        calls.append(url)
        return Response('SP500', status)

    rows, issues = ep.collect('secret-fixture', DAY, get)
    assert not rows and len(calls) == 1 and len(issues) == 12
    assert 'secret-fixture' not in ep.report(rows, issues, NOW)


def test_transport_failures_never_expose_data_or_exception_text():
    def fail(url, **kwargs):
        raise requests.Timeout('sensitive fixture')

    rows, issues = ep.collect('key', DAY, fail)
    assert not rows
    assert 'sensitive fixture' not in ep.report(rows, issues, NOW)


def test_no_credentials_no_write_and_private_permissions(monkeypatch, tmp_path):
    monkeypatch.setattr(Path, 'home', lambda: tmp_path)
    monkeypatch.delenv('EULERPOOL_API_KEY', raising=False)
    with pytest.raises(SystemExit):
        ep.main()
    assert not list(tmp_path.iterdir())
    target = ep.save_private('demo')
    assert target.read_text() == 'demo' and not target.stat().st_mode & 0o077
    assert not target.parent.stat().st_mode & 0o077
    monkeypatch.setattr(ep, 'ROOT', tmp_path)
    with pytest.raises(ValueError):
        ep.save_private('other')
    assert target.read_text() == 'demo'
