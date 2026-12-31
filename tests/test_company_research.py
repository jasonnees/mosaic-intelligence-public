"""SEC annual Company Facts parsing and release-contract tests (no live network)."""
from copy import deepcopy
from datetime import date, datetime, timezone
import hashlib
import json
from urllib.error import HTTPError

import pytest

from company_research import (
    ANNUAL_OBSERVATIONS, TAGS, UNIVERSE, assess_companies, build_company_research,
    parse_company, source_url, validate_company_research,
)


NOW = datetime(2026, 12, 26, tzinfo=timezone.utc)
TICKER, CIK = UNIVERSE[0]


def facts_json(years=(2023, 2024, 2025)):
    gaap = {}
    for key, tags in TAGS.items():
        value = {'operating_cash_flow': 125, 'capital_expenditures': 25, 'revenue': 500,
                 'net_income': 80, 'diluted_shares': 20}[key]
        gaap[tags[0]] = {'units': {'shares' if key == 'diluted_shares' else 'USD': [
            {'start': f'{y}-01-01', 'end': f'{y}-12-31', 'filed': f'{y+1}-03-01',
             'form': '10-K', 'accn': f'{CIK:010d}-{(y+1)%100:02d}-000001', 'val': value}
            for y in years]}}
    return {'cik': CIK, 'entityName': 'Illustrative issuer', 'facts': {'us-gaap': gaap}}


def facts(data, key):
    return data['facts']['us-gaap'][TAGS[key][0]]['units']['shares' if key == 'diluted_shares' else 'USD']


def parsed(data):
    return parse_company(json.dumps(data).encode(), TICKER, CIK, NOW.date())


def release(row):
    payload = build_company_research(NOW, offline=True)
    payload['companies'][0] = row
    return payload


def test_exact_annual_history_and_evidence():
    data = facts_json(tuple(range(2009, 2026)))
    raw = json.dumps(data).encode()
    row = parse_company(raw, TICKER, CIK, NOW.date())
    assert row['source_sha256'] == hashlib.sha256(raw).hexdigest()
    assert row['source_url'] == source_url(CIK)
    assert len(row['annual']) == ANNUAL_OBSERVATIONS == 11
    assert row['annual'][0]['end'] == '2015-12-31'
    assert row['annual'][-1]['end'] == '2025-12-31'
    assert row['annual'][-1]['free_cash_flow'] == 100
    validate_company_research(release(row), NOW.isoformat())
    status = assess_companies(release(row), NOW)
    assert TICKER not in status['unavailable'] + status['late'] + status['partial_history']


def test_latest_coherent_restatement_selected_by_filing_not_fact_fy():
    data = facts_json()
    for key in TAGS:
        f = deepcopy(facts(data, key)[-2])
        f.update({'filed': '2026-03-01', 'accn': f'{CIK:010d}-26-000001', 'fy': 2025})
        if key == 'operating_cash_flow':
            f['val'] = 160
        facts(data, key).append(f)
    rows = parsed(data)['annual']
    restated = rows[-2]
    assert restated['filed'] == '2026-03-01'
    assert restated['end'] == '2024-12-31'
    assert restated['free_cash_flow'] == 135


def test_missing_newest_capex_does_not_mix_filings_or_use_zero():
    data = facts_json()
    f = deepcopy(facts(data, 'operating_cash_flow')[-1])
    f.update({'filed': '2026-05-01', 'accn': f'{CIK:010d}-26-000003', 'form': '10-K/A', 'val': 160})
    facts(data, 'operating_cash_flow').append(f)
    row = parsed(data)
    latest = row['annual'][-1]
    assert latest['filed'] == '2026-05-01'
    assert latest['facts']['operating_cash_flow']['value'] == 160
    assert latest['facts']['capital_expenditures'] is None
    assert latest['free_cash_flow'] is None
    validate_company_research(release(row), NOW.isoformat())
    assert TICKER in assess_companies(release(row), NOW)['unavailable']


def test_conflicting_cfo_latest_presentation_is_visible_as_gap():
    data = facts_json()
    f = deepcopy(facts(data, 'operating_cash_flow')[-1])
    f.update({'val': 126})
    facts(data, 'operating_cash_flow').append(f)
    row = parsed(data)
    latest = row['annual'][-1]
    assert latest['facts']['operating_cash_flow'] is None
    assert latest['free_cash_flow'] is None
    validate_company_research(release(row), NOW.isoformat())


def test_same_day_differing_accessions_not_arbitrarily_ordered():
    data = facts_json()
    f = deepcopy(facts(data, 'operating_cash_flow')[-1])
    f.update({'val': 126, 'accn': f'{CIK:010d}-26-000004'})
    facts(data, 'operating_cash_flow').append(f)
    row = parsed(data)
    assert row['annual'][-1]['free_cash_flow'] is None
    assert all(f is None for f in row['annual'][-1]['facts'].values())


def test_newest_period_detected_even_if_cash_flow_missing():
    data = facts_json()
    del facts(data, 'operating_cash_flow')[-1]
    row = parsed(data)
    assert row['annual'][-1]['end'] == '2025-12-31'
    assert row['annual'][-1]['free_cash_flow'] is None


def test_invalid_units_and_future_and_quarterly_facts_excluded():
    data = facts_json()
    for field in TAGS:
        f = deepcopy(facts(data, field)[-1])
        f.update({'filed': '2027-03-01', 'accn': f'{CIK:010d}-27-000005', 'val': 999})
        facts(data, field).append(f)
        f = deepcopy(facts(data, field)[-2])
        f.update({'start': '2025-10-01', 'filed': '2026-03-02', 'accn': f'{CIK:010d}-26-000005', 'val': 999})
        facts(data, field).append(f)
        f = deepcopy(facts(data, field)[-3])
        f.update({'filed': '2026-04-31', 'accn': f'{CIK:010d}-26-000006', 'val': 999})
        facts(data, field).append(f)
    row = parsed(data)
    assert row['annual'][-1]['free_cash_flow'] == 100
    # No usable capex USD observations from a different currency.
    unit = data['facts']['us-gaap'][TAGS['capital_expenditures'][0]]['units']
    unit['EUR'] = unit.pop('USD')
    assert parsed(data)['annual'][-1]['free_cash_flow'] is None


def test_negative_cash_payment_not_flipped_or_zeroed_but_negative_fcf_allowed():
    data = facts_json()
    facts(data, 'capital_expenditures')[-1]['val'] = -1
    assert parsed(data)['annual'][-1]['free_cash_flow'] is None
    facts(data, 'capital_expenditures')[-1]['val'] = 200
    assert parsed(data)['annual'][-1]['free_cash_flow'] == -75
    facts(data, 'capital_expenditures')[-1]['val'] = 0
    assert parsed(data)['annual'][-1]['free_cash_flow'] == 125


def test_old_and_gapped_periods_are_not_full_history():
    data = facts_json(tuple(y for y in range(2012, 2024) if y != 2020))
    row = parsed(data)
    state = assess_companies(release(row), NOW)
    assert len(row['annual']) == ANNUAL_OBSERVATIONS
    assert TICKER in state['late']
    assert TICKER in state['partial_history']


def test_ambiguous_overlapping_annual_period_rejected():
    data = facts_json()
    f = deepcopy(facts(data, 'operating_cash_flow')[-1])
    f.update({'start': '2025-01-02'})
    facts(data, 'operating_cash_flow').append(f)
    with pytest.raises(ValueError, match='Ambiguous'):
        parsed(data)


def test_issuer_identity_rejected():
    data = facts_json()
    data['cik'] = CIK + 1
    with pytest.raises(ValueError, match='identity mismatch'):
        parsed(data)


@pytest.mark.parametrize('mutate', [
    lambda p: p.update(schema=True),
    lambda p: p['companies'][0].update(source_sha256='f'*32),
    lambda p: p['companies'][0].update(source_url='https://example.com/'),
    lambda p: p['companies'][0]['annual'][-1].update(free_cash_flow=101),
    lambda p: p['companies'][0]['annual'][-1].update(filed='2026-06-31'),
    lambda p: p['companies'][0]['annual'][-1].update(accession='bogus'),
    lambda p: p['companies'][0]['annual'][-1]['facts']['capital_expenditures'].update(value=True),
    lambda p: p['companies'][0]['annual'][-1]['facts']['net_income'].update(tag='UnrecognizedTag'),
    lambda p: p['companies'][0]['annual'][-1].update(start='2024-12-31'),
    lambda p: p['companies'].pop(),
])
def test_release_validator_rejects_tampered_evidence(mutate):
    payload = release(parsed(facts_json()))
    mutate(payload)
    with pytest.raises(ValueError):
        validate_company_research(payload, NOW.isoformat())


def test_offline_never_calls_source_and_rate_limit_pauses_source():
    requested = []
    def blocked(cik):
        requested.append(cik)
        raise HTTPError(source_url(cik), 429, 'Rate limited', {}, None)
    offline = build_company_research(NOW, offline=True, get=blocked)
    assert not requested
    validate_company_research(offline, NOW.isoformat())
    live = build_company_research(NOW, get=blocked)
    assert requested == [CIK]
    assert all(r['error'] is not None for r in live['companies'])
    validate_company_research(live, NOW.isoformat())


def test_broader_reported_capex_preferred_without_double_counting_ppe():
    data = facts_json()
    broad, ppe = TAGS['capital_expenditures']
    narrower = deepcopy(data['facts']['us-gaap'][broad])
    for f in narrower['units']['USD']:
        f['val'] = 10
    data['facts']['us-gaap'][ppe] = narrower
    row = parsed(data)
    assert row['annual'][-1]['facts']['capital_expenditures'] == {'tag': broad, 'value': 25}
    assert row['annual'][-1]['free_cash_flow'] == 100
    validate_company_research(release(row), NOW.isoformat())
    # The broader tag exists but disagrees; do not silently use narrower PPE.
    f = deepcopy(facts(data, 'capital_expenditures')[-1])
    f['val'] = 26
    facts(data, 'capital_expenditures').append(f)
    assert parsed(data)['annual'][-1]['free_cash_flow'] is None


def test_narrower_ppe_used_when_broad_tag_not_reported_scope_break_detected():
    data = facts_json(tuple(range(2015, 2026)))
    broad, ppe = TAGS['capital_expenditures']
    former = facts(data, 'capital_expenditures').pop(0)
    data['facts']['us-gaap'][ppe] = {'units': {'USD': [former]}}
    row = parsed(data)
    assert row['annual'][0]['facts']['capital_expenditures']['tag'] == ppe
    assert row['annual'][-1]['facts']['capital_expenditures']['tag'] == broad
    assert all(a['free_cash_flow'] == 100 for a in row['annual'])
    assert TICKER in assess_companies(release(row), NOW)['partial_history']


def test_bounded_source_budget_with_explicit_skipped_issuers():
    from company_research import SOURCE_BUDGET_SECONDS, UNAVAILABLE_ERRORS
    now = 0
    requested = []

    def clock():
        return now

    def slow(cik):
        nonlocal now
        requested.append(cik)
        now += SOURCE_BUDGET_SECONDS
        return json.dumps(facts_json()).encode()

    result = build_company_research(NOW, get=slow, clock=clock)
    assert requested == [CIK]
    assert {r['error'] for r in result['companies']} == {UNAVAILABLE_ERRORS[4]}
    validate_company_research(result, NOW.isoformat())


def test_consecutive_source_failures_pause_remaining_not_global_export():
    from company_research import MAX_CONSECUTIVE_FAILURES, UNAVAILABLE_ERRORS
    requested = []

    def unavailable(cik):
        requested.append(cik)
        raise OSError('Test source failure')

    result = build_company_research(NOW, get=unavailable)
    assert len(requested) == MAX_CONSECUTIVE_FAILURES
    assert all(r['error'] == UNAVAILABLE_ERRORS[3]
               for r in result['companies'][MAX_CONSECUTIVE_FAILURES:])
    validate_company_research(result, NOW.isoformat())


def test_source_success_resets_consecutive_failure_count():
    from company_research import MAX_CONSECUTIVE_FAILURES
    requested = []

    def staggered(cik):
        requested.append(cik)
        if len(requested) % MAX_CONSECUTIVE_FAILURES == 0:
            data = facts_json()
            data['cik'] = cik
            return json.dumps(data).encode()
        raise OSError('Test source failure')

    result = build_company_research(NOW, get=staggered)
    assert len(requested) == len(UNIVERSE)
    assert any(r['error'] is None for r in result['companies'])
    validate_company_research(result, NOW.isoformat())


def test_company_facts_request_user_agent_and_source_url(monkeypatch):
    import io
    import company_research as research
    requested = []
    raw = json.dumps(facts_json()).encode()

    class Response(io.BytesIO):
        def geturl(self):
            return source_url(CIK)

    def fake_urlopen(request, timeout):
        requested.append((request.full_url, request.get_header('User-agent'), timeout))
        return Response(raw)

    monkeypatch.setattr(research, 'urlopen', fake_urlopen)
    monkeypatch.delenv('SEC_EDGAR_USER_AGENT', raising=False)
    for identity in (None, '   ', 'Mosaic Income research (https://mosaicincome.com/?view=method)',
                     'Research organization registered source contact', 'Fixture Org qa@example.com',
                     'Fixture Org qa@sub.example.org', 'Fixture Org qa@domain.test',
                     'qa@fixture.synthetic', 'Fixture Org qa@broken..synthetic',
                     'Fixture Org qa@fixture.synthetic\nInjected: header'):
        if identity is not None:
            monkeypatch.setenv('SEC_EDGAR_USER_AGENT', identity)
        assert research.declared_sec_agent() is None
        with pytest.raises(ValueError, match='SEC contact identity not configured'):
            research.get_company(CIK)
        release = research.build_company_research(NOW)
        assert len(release['companies']) == 25
        assert {r['error'] for r in release['companies']} == {research.SEC_CONTACT_UNCONFIGURED}
        assert all(r['annual'] == [] and r['source_sha256'] is None for r in release['companies'])
        assert len(research.assess_companies(release, NOW)['unavailable']) == 25
        research.validate_company_research(release, NOW.isoformat())
    assert requested == []
    # Synthetic contact syntax for mocked transport only; never transmitted.
    fake_identity = 'Fixture Org qa@fixture.synthetic'
    monkeypatch.setenv('SEC_EDGAR_USER_AGENT', fake_identity)
    assert research.get_company(CIK, timeout=2) == raw
    assert requested[-1] == (source_url(CIK), fake_identity, 2)


def test_company_facts_rejects_unexpected_response_location(monkeypatch):
    import io
    import company_research as research

    class Response(io.BytesIO):
        def geturl(self):
            return 'https://example.invalid/company.json'

    monkeypatch.setattr(research, 'urlopen', lambda *_a, **_k: Response(b'{}'))
    monkeypatch.setenv('SEC_EDGAR_USER_AGENT', 'Fixture Org qa@fixture.synthetic')
    with pytest.raises(ValueError, match='Unexpected SEC response URL'):
        research.get_company(CIK)


@pytest.mark.parametrize('status', [301, 302, 303, 307, 308])
@pytest.mark.parametrize('location', [
    'https://example.invalid/redirect',
    'http://example.invalid/redirect',
    'https://data.sec.gov/redirect',
])
def test_company_facts_never_follows_redirect_with_contact(monkeypatch, status, location):
    import io
    from http.client import HTTPMessage
    from urllib.request import HTTPHandler, HTTPSHandler, ProxyHandler
    from urllib.response import addinfourl
    import company_research as research

    identity = 'Fixture Org qa@fixture.synthetic'
    monkeypatch.setenv('SEC_EDGAR_USER_AGENT', identity)
    requested, responses = [], []

    def fake_transport(request):
        requested.append((request.full_url, request.get_header('User-agent')))
        assert len(requested) == 1, 'The contact must never reach a redirected request'
        headers = HTTPMessage()
        headers['Location'] = location
        response = addinfourl(io.BytesIO(b''), headers, request.full_url, status)
        response.msg = 'Synthetic redirect'
        responses.append(response)
        return response

    # Use the production opener and real urllib response/redirect handlers.
    # Replace only transport and proxy routing so no requests leave the test.
    assert research.urlopen == research._SEC_OPENER.open
    for handler in research._SEC_OPENER.handlers:
        if isinstance(handler, ProxyHandler):
            for method in ('all_open', 'http_open', 'https_open'):
                if hasattr(handler, method):
                    monkeypatch.setattr(handler, method, lambda request: None)
        elif isinstance(handler, HTTPSHandler):
            monkeypatch.setattr(handler, 'https_open', fake_transport)
        elif isinstance(handler, HTTPHandler):
            monkeypatch.setattr(handler, 'http_open', fake_transport)

    with pytest.raises(ValueError, match='Unexpected SEC redirect'):
        research.get_company(CIK)
    assert requested == [(source_url(CIK), identity)]
    assert len(responses) == 1 and responses[0].closed
