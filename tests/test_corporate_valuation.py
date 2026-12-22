"""Synthetic inputs exercise Z.1 decoding and the release contract; never a live claim."""
from datetime import date, datetime, timezone
import hashlib

import pytest

import corporate_valuation as cv

NOW = datetime(2026, 12, 15, 20, tzinfo=timezone.utc)
HEADER = b'observation_date,NCBCEPNW,NCBCMDPNWMV,NCBCMDPMVCE\n'
SAMPLE = HEADER + b'2025-10-01,200,40,20\n2026-04-01,250,50,20\n2026-07-01,,45,\n'


def test_period_end_alignment_preserves_missing_observations():
    rows = cv.parse_valuation(SAMPLE, NOW.date())
    assert rows['NCBCEPNW'] == [
        {'date': '2025-12-31', 'value': 200.0}, {'date': '2026-03-31', 'value': None},
        {'date': '2026-06-30', 'value': 250.0}, {'date': '2026-09-30', 'value': None}]
    assert rows['NCBCMDPNWMV'][-1] == {'date': '2026-09-30', 'value': 45.0}
    assert rows['NCBCMDPMVCE'][-1]['value'] is None


@pytest.mark.parametrize('content', [
    HEADER + b'2026-10-01,200,40,20\n',  # Quarter has not yet ended.
    HEADER + b'2026-05-01,200,40,20\n',
    HEADER + b'2026-04-02,200,40,20\n',
    HEADER + b'2026-04-01,200,40,20\n2026-04-01,200,40,20\n',
    HEADER + b'2026-04-01,-1,40,20\n',
    HEADER + b'2026-04-01,inf,40,20\n',
    HEADER + b'2026-04-01,2,40,20\n',  # Percentage vs fraction mismatch.
    HEADER + b'2026-04-01,200,41,20\n',  # Inconsistent reported denominators.
    HEADER + b'2026-04-01,200,40,20,unexpected\n',
    HEADER.replace(b'NCBCEPNW', b'WRONGSERIES') + b'2026-04-01,200,40,20\n',
    HEADER,
])
def test_invalid_z1_responses_fail_closed(content):
    with pytest.raises(ValueError):
        cv.parse_valuation(content, NOW.date())


def test_metric_contract_hash_freshness_and_latest_suppression(monkeypatch):
    monkeypatch.setattr(cv, 'utc_now', lambda: NOW)
    context = cv.valuation_context(NOW, get=lambda url: SAMPLE if url == cv.CSV_URL else pytest.fail('wrong URL'))
    assert cv.validate_valuation(context, NOW, NOW.isoformat())
    metrics = {m['id']: m for m in context['metrics']}
    assert metrics['NCBCEPNW']['status'] == 'late'
    assert metrics['NCBCEPNW']['latest_observation'] == '2026-06-30'
    assert metrics['NCBCMDPNWMV']['status'] == 'current'
    assert metrics['NCBCMDPMVCE']['status'] == 'late'
    assert all(m['source_sha256'] == hashlib.sha256(SAMPLE).hexdigest() for m in metrics.values())
    assert all(m['publication_date'] is None for m in metrics.values())
    metrics['NCBCEPNW']['status'] = 'current'
    with pytest.raises(ValueError):
        cv.validate_valuation(context, NOW, NOW.isoformat())


def test_observation_age_not_retrieval_age(monkeypatch):
    monkeypatch.setattr(cv, 'utc_now', lambda: NOW)
    context = cv.valuation_context(NOW, get=lambda _: HEADER + b'2025-10-01,200,40,20\n')
    assert all(m['status'] == 'late' for m in context['metrics'])
    assert cv.validate_valuation(context, NOW, NOW.isoformat())


def test_failure_and_offline_never_publish_fictional_points():
    def bad(_):
        raise OSError('internal details must not be exposed')
    for context in (cv.valuation_context(NOW, get=bad),
                    cv.valuation_context(NOW, offline=True, get=lambda _: pytest.fail('network in offline mode'))):
        assert cv.validate_valuation(context, NOW, NOW.isoformat())
        assert all(m['status'] == 'unavailable' and m['points'] == [] and m['retrieved'] is None
                   and m['source_sha256'] is None for m in context['metrics'])
        assert 'internal details' not in str(context)


@pytest.mark.parametrize('field,value', [('source_url','https://example.com'), ('download_url','https://example.com'),
                                        ('source_sha256','a'*64), ('unit','ratio'), ('freshness_budget_days',365),
                                        ('publisher','unknown'), ('publication_date','2026-12-10')])
def test_validator_detects_tampering(monkeypatch, field, value):
    monkeypatch.setattr(cv, 'utc_now', lambda: NOW)
    payload = cv.valuation_context(NOW, get=lambda _: SAMPLE)
    payload['metrics'][0][field] = value
    with pytest.raises(ValueError):
        cv.validate_valuation(payload, NOW, NOW.isoformat())


def test_identity_is_checked_in_published_payload(monkeypatch):
    monkeypatch.setattr(cv, 'utc_now', lambda: NOW)
    context = cv.valuation_context(NOW, get=lambda _: SAMPLE)
    context['metrics'][0]['points'][0]['value'] = 2
    with pytest.raises(ValueError, match='identity'):
        cv.validate_valuation(context, NOW, NOW.isoformat())

@pytest.mark.parametrize('final_url,size', [('http://fred.stlouisfed.org/graph/fredgraph.csv',3),
                                     ('https://example.com/graph/fredgraph.csv',3),
                                     (cv.CSV_URL,cv.MAX_BYTES+1)])
def test_fetch_rejects_unqualified_host_or_oversized_response(monkeypatch,final_url,size):
    class Response:
        def __enter__(self): return self
        def __exit__(self,*_): pass
        def geturl(self): return final_url
        def read(self, limit): return b'x'*min(size,limit)
    monkeypatch.setattr(cv, 'urlopen', lambda *a, **k: Response())
    with pytest.raises(ValueError):
        cv.fetch_csv(cv.CSV_URL)


def test_truncated_http_valuation_response_is_isolated(monkeypatch):
    """http.client.IncompleteRead is HTTPException, not OSError."""
    monkeypatch.delenv("FRED_API_KEY", raising=False)
    from http.client import IncompleteRead

    class TruncatedResponse:
        def __enter__(self): return self
        def __exit__(self,*_): pass
        def geturl(self): return cv.CSV_URL
        def read(self,limit): raise IncompleteRead(b'partial source bytes must not leak',expected=128)

    monkeypatch.setattr(cv,'urlopen',lambda *a,**k:TruncatedResponse())
    payload=cv.valuation_context(NOW)
    assert cv.validate_valuation(payload,NOW,NOW.isoformat())
    assert all(m['status']=='unavailable' and m['points']==[] and
               m['retrieved'] is None and m['source_sha256'] is None
               for m in payload['metrics'])
    assert 'partial source bytes' not in str(payload)
