"""Transport fixtures use synthetic bytes; no network or production observations."""
from datetime import datetime, timezone
import hashlib

import pytest
import requests
import research_context as rc

NOW = datetime(2026, 12, 16, 17, 30, tzinfo=timezone.utc)
CFPB_30 = rc.CFPB_BASE + 'StateMortgagesPercent-30-89DaysLate-thru-2026-03.csv'
CFPB_90 = rc.CFPB_BASE + 'StateMortgagesPercent-90-plusDaysLate-thru-2026-03.csv'
SOURCES = [
    rc.FHFA,
    rc.FHFA_BASE + 'nmdb-outstanding-mortgage-statistics-national-census-areas-quarterly.zip',
    rc.FHFA_BASE + 'nmdb-new-mortgage-statistics-national-census-areas-quarterly.zip',
    rc.FHFA_BASE + 'nmdb-mortgage-performance-statistics-national-census-areas-quarterly.zip',
    rc.CFPB, CFPB_30, CFPB_90, rc.BIS_URL,
]
PAGE = f'''<div><table><tr><th>Metric</th><th>States</th></tr>
<tr><td>30–89</td><td><a href="{CFPB_30}">CSV</a></td></tr>
<tr><td>90+</td><td><a href="{CFPB_90}">CSV</a></td></tr></table>
<p class="m-chart-footnote">Date published: November 2026</p></div>'''.encode()
CSV = b'RegionType,Name,FIPSCode,2026-03\nNational,United States,-----,1.8\n'


class Response:
    def __init__(self, url, chunks=(), status=200, history=(), location=None):
        self.url = url
        self.status_code = status
        self.history = list(history)
        self.headers = {} if location is None else {'Location': location}
        self.chunks = chunks
        self.reads = 0

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def iter_content(self, size):
        assert size == 65536
        for chunk in self.chunks:
            self.reads += 1
            if isinstance(chunk, Exception):
                raise chunk
            yield chunk


def mock_get(monkeypatch, response):
    calls = []
    def get(url, **kwargs):
        calls.append((url, kwargs))
        return response
    monkeypatch.setattr(requests, 'get', get)
    return calls


def assert_request(calls, expected_url):
    assert calls == [(expected_url, {
        'timeout': (10, 40), 'stream': True, 'allow_redirects': False,
    })]


@pytest.mark.parametrize('url', SOURCES + [CFPB_30.replace('2026-03', '2027-01')])
def test_exact_approved_source_requested_without_redirects(monkeypatch, url):
    # The transport's strict identity test must not conflict with URL preparation.
    assert requests.Request('GET', url).prepare().url == url
    response = Response(url, [b'ab', b'cd'])
    calls = mock_get(monkeypatch, response)
    assert rc.fetch_bytes(url, limit=4) == b'abcd'
    assert_request(calls, url)


@pytest.mark.parametrize('url', [
    'https://example.invalid/',
    rc.FHFA_DICT,
    rc.FHFA_BASE + 'unqualified.zip',
    rc.FHFA + '?anything=1',
    rc.CFPB + 'another-page',
    CFPB_30.replace('https://', 'http://'),
    CFPB_30.replace('files.consumerfinance.gov', 'files.consumerfinance.gov.example.invalid'),
    CFPB_30.replace('files.consumerfinance.gov', 'files.consumerfinance.gov:443'),
    CFPB_30.replace('30-89DaysLate', 'other-band'),
    CFPB_30.replace('2026-03', '2026-13'),
    CFPB_30.replace('2026-03', '0000-01'),
    CFPB_30 + '?download=1',
    CFPB_30 + '#fragment',
    rc.BIS_URL.replace('format=csv', 'format=json'),
    'https://stats.bis.org/api/v1/data/BIS,WS_TC,2.0/Q.US+JP+GB+DE+FR+CA+CN+AU.G.A.N.770.A?format=csv',
    rc.BIS_URL.replace('.G.A.N.770.A','.H+N.A.M.770.A'),
    rc.BIS_URL + '&startPeriod=2020-Q1',
])
def test_unapproved_initial_url_never_requested(monkeypatch, url):
    calls = mock_get(monkeypatch, Response(url, [CSV]))
    with pytest.raises(ValueError, match='Unapproved research source'):
        rc.fetch_bytes(url)
    assert calls == []


@pytest.mark.parametrize('status', [204, 206, 301, 302, 303, 307, 308, 403, 500])
@pytest.mark.parametrize('location', [CFPB_90, 'https://example.invalid/other.csv'])
def test_non200_never_reads_or_follows_response(monkeypatch, status, location):
    response = Response(CFPB_30, [CSV], status=status, location=location)
    calls = mock_get(monkeypatch, response)
    with pytest.raises(ValueError, match='Unverified research source'):
        rc.fetch_bytes(CFPB_30)
    assert_request(calls, CFPB_30)
    assert response.reads == 0


@pytest.mark.parametrize('url', [CFPB_90, CFPB_30.replace('https://', 'http://'),
                                 'https://example.invalid/file.csv', CFPB_30 + '?other=1'])
def test_final_url_mismatch_even_with_valid_shape_not_read(monkeypatch, url):
    response = Response(url, [CSV])
    calls = mock_get(monkeypatch, response)
    with pytest.raises(ValueError, match='Unverified research source'):
        rc.fetch_bytes(CFPB_30)
    assert_request(calls, CFPB_30)
    assert response.reads == 0


def test_even_same_final_url_with_redirect_history_not_read(monkeypatch):
    response = Response(CFPB_30, [CSV], history=[Response(CFPB_30, status=302)])
    calls = mock_get(monkeypatch, response)
    with pytest.raises(ValueError, match='Unverified research source'):
        rc.fetch_bytes(CFPB_30)
    assert_request(calls, CFPB_30)
    assert response.reads == 0


def test_byte_limit_and_interruptions_do_not_return_partial_bytes(monkeypatch):
    response = Response(CFPB_30, [b'a', b'bc', b'de', b'never-read'])
    calls = mock_get(monkeypatch, response)
    with pytest.raises(ValueError, match='bounded download size'):
        rc.fetch_bytes(CFPB_30, limit=4)
    assert_request(calls, CFPB_30)
    assert response.reads == 3
    response = Response(CFPB_30, [b'ab', requests.exceptions.ChunkedEncodingError('fixture interruption')])
    calls = mock_get(monkeypatch, response)
    with pytest.raises(requests.exceptions.ChunkedEncodingError):
        rc.fetch_bytes(CFPB_30, limit=4)
    assert_request(calls, CFPB_30)


@pytest.mark.parametrize('failed_url,survivor_url,failed_sid,survivor_sid', [
    (CFPB_30, CFPB_90, 'delinquency_30_89', 'delinquency_90_plus'),
    (CFPB_90, CFPB_30, 'delinquency_90_plus', 'delinquency_30_89'),
])
def test_wrong_identity_cfpb_archive_preserves_verified_sibling(
        monkeypatch, failed_url, survivor_url, failed_sid, survivor_sid):
    monkeypatch.setattr(rc, 'utc_now', lambda: NOW)
    failed = Response(survivor_url, [CSV])
    calls = []
    def get(url, **kwargs):
        assert kwargs['allow_redirects'] is False
        calls.append(url)
        if url == rc.CFPB:
            return Response(url, [PAGE])
        if url == failed_url:
            return failed
        if url == survivor_url:
            return Response(url, [CSV])
        return Response(url, status=503)
    monkeypatch.setattr(requests, 'get', get)
    payload = rc.household_context(NOW)
    assert rc.validate_context(payload, rc.HOUSEHOLD_METRICS, NOW, NOW.isoformat())
    assert calls.count(failed_url) == calls.count(survivor_url) == 1
    assert failed.reads == 0
    metrics = {m['id']: m for m in payload['metrics']}
    missing = metrics[failed_sid]
    assert missing['status'] == 'unavailable' and missing['points'] == []
    assert missing['source_sha256'] is None and missing['retrieved'] is None
    assert missing['latest_observation'] is None and missing['error']
    assert missing['release_evidence']['coverage_status'] == 'unverified_archive'
    valid = metrics[survivor_sid]
    assert valid['status'] == 'late' and valid['latest_observation'] == '2026-03-31'
    assert valid['source_sha256'] == hashlib.sha256(CSV).hexdigest()
    assert valid['retrieved'] == NOW.isoformat()
    assert valid['release_evidence']['published'] == '2026-11'
    assert valid['release_evidence']['coverage_status'] == 'matched'


@pytest.mark.parametrize('status,final_url', [
    (302, rc.CFPB),
    (200, 'https://example.invalid/publisher-page'),
])
def test_unverified_publisher_page_never_yields_archive_provenance(monkeypatch, status, final_url):
    monkeypatch.setattr(rc, 'utc_now', lambda: NOW)
    calls = []
    def get(url, **kwargs):
        assert kwargs['allow_redirects'] is False
        calls.append(url)
        if url == rc.CFPB:
            return Response(final_url, [PAGE], status=status, location='https://example.invalid/')
        return Response(url, status=503)
    monkeypatch.setattr(requests, 'get', get)
    payload = rc.household_context(NOW)
    assert rc.validate_context(payload, rc.HOUSEHOLD_METRICS, NOW, NOW.isoformat())
    assert CFPB_30 not in calls and CFPB_90 not in calls
    for m in payload['metrics']:
        if m['id'] in rc.CFPB_METRICS:
            assert m['status'] == 'unavailable' and m['points'] == []
            assert m['source_sha256'] is None and m['retrieved'] is None
            evidence = m['release_evidence']
            assert evidence['coverage_status'] == 'unknown'
            assert evidence['published'] is None and evidence['page_sha256'] is None


def test_unverified_bis_response_is_unavailable(monkeypatch):
    response = Response('https://example.invalid/bis.csv', [b'not verified'])
    calls = mock_get(monkeypatch, response)
    payload = rc.sovereign_context(NOW)
    assert_request(calls, rc.BIS_URL)
    assert response.reads == 0
    assert rc.validate_context(payload, rc.BIS_METRICS, NOW, NOW.isoformat())
    for m in payload['metrics']:
        assert m['status'] == 'unavailable' and m['points'] == []
        assert m['source_sha256'] is None and m['retrieved'] is None

def test_bis_current_v2_transport_preserves_sovereign_series_scope_and_receipts(monkeypatch):
    assert rc.BIS_URL == ('https://stats.bis.org/api/v2/data/dataflow/BIS/WS_TC/2.0/'
                          'Q.US+JP+GB+DE+FR+CA+CN+AU.G.A.N.770.A?format=csv')
    # Synthetic observations with the qualified v2 header and dimensions.
    header = ('FREQ,BORROWERS_CTY,TC_BORROWERS,TC_LENDERS,VALUATION,UNIT_TYPE,TC_ADJUST,'
              'COLLECTION,DECIMALS,UNIT_MULT,UNIT_MEASURE,TITLE_TS,TIME_PERIOD,OBS_VALUE,OBS_STATUS,OBS_PRE_BREAK,OBS_CONF\n')
    raw = (header + ''.join(
        f'Q,{c},G,A,N,770,A,E,1,0,367,{name} - Credit to General government from All sectors at Nominal value - Percentage of GDP - Adjusted for breaks,2026-Q2,80.5,A,,F\n'
        for c,name in rc.BIS_COUNTRIES.items())).encode()
    response = Response(rc.BIS_URL, [raw])
    calls = mock_get(monkeypatch, response)
    monkeypatch.setattr(rc,'utc_now',lambda:NOW)
    result = rc.sovereign_context(NOW)
    assert_request(calls, rc.BIS_URL)
    assert rc.validate_context(result, rc.BIS_METRICS, NOW, NOW.isoformat())
    assert result['schema'] == 1
    assert [m['id'] for m in result['metrics']] == ['US','JP','GB','DE','FR','CA','CN','AU']
    for m in result['metrics']:
        assert m['source_url'] == f'https://data.bis.org/topics/TOTAL_CREDIT/BIS%2CWS_TC%2C2.0/Q.{m["id"]}.G.A.N.770.A'
        assert m['source_sha256'] == hashlib.sha256(raw).hexdigest()
        assert m['retrieved'] == NOW.isoformat()
        assert m['freshness_budget_days'] == 210 and m['status'] == 'current'
        assert m['points'] == [dict(date='2026-06-30',value=80.5)]
