"""Synthetic-only ECB acquisition-completion clock and evidence checks."""
from datetime import datetime, timedelta, timezone
import json
from unittest.mock import Mock

import pytest

import macro_watch
from macro_sources import PORTWATCH_IDS, SOURCE_REGISTRY
from scripts.check_health import MACRO_BUDGETS, Report, check_macro_sources


def stamp(raw):
    return datetime.fromisoformat(raw)


def fixture(monkeypatch, generated, completed, dates):
    """No provider requests; replay only typed dates and synthetic prices."""
    class CompletionClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return completed.astimezone(tz) if tz else completed.replace(tzinfo=None)

    def synthetic_series(code, now):
        assert now == generated  # selection range and release identity are unchanged
        latest = dates.get(code, dates['default'])
        common = [{'date': '2026-09-17', 'value': 1.0}, {'date': '2026-11-17', 'value': 1.0}]
        if latest > '2026-12-16':
            common.append({'date': '2026-12-16', 'value': 1.0})
        return (common + [{'date': latest, 'value': 1.1 if code != 'USD' else 1.0}],
                {'accepted_attempt': 1, 'http_date_utc': None,
                 'http_age_seconds': None, 'http_last_modified_utc': None})

    monkeypatch.setattr(macro_watch, 'datetime', CompletionClock)
    monkeypatch.setattr(macro_watch, '_currency_series', Mock(side_effect=synthetic_series))
    monkeypatch.setattr(macro_watch.requests, 'get', Mock(side_effect=AssertionError('Network forbidden')))
    signals, sources, histories = macro_watch._fetch_currencies(generated)
    assert macro_watch._currency_series.call_count == len(macro_watch.CCYS)
    assert macro_watch.requests.get.call_count == 0
    # Current PortWatch holds are independent; make no fresh shipping claim.
    shipping, held_sources, held_histories = macro_watch._shipping_watch(generated)
    other = [{'id': sid, 'status': 'current', 'latest_observation': '2026-12-16',
              'retrieved': completed.isoformat()} for sid in MACRO_BUDGETS
             if not sid.startswith(('currency:', 'portwatch:'))]
    return {'generated': generated.isoformat(), 'sources': sources + held_sources + other,
            'watches': {'currencies': signals, 'shipping': shipping},
            'series': {'currencies': histories, 'shipping': held_histories}}


def health(data, checked):
    r = Report(checked)
    check_macro_sources(r, lambda _: json.dumps(data))
    return r.gates[0]


def source(data, code):
    return next(s for s in data['sources'] if s['id'] == 'currency:' + code)


@pytest.mark.parametrize('started,finished,latest,expected', [
    ('2026-12-17T16:59:00+00:00', '2026-12-17T17:03:00+00:00', '2026-12-16', 'expected_release_missing'),
    ('2026-12-17T18:00:00+00:00', '2026-12-17T18:08:00+00:00', '2026-12-16', 'expected_release_missing'),
    ('2026-12-17T18:00:00+00:00', '2026-12-17T18:08:00+00:00', '2026-12-17', 'current'),
    ('2026-12-17T16:59:00+00:00', '2026-12-17T17:03:00+00:00', '2026-12-17', 'current'),
])
def test_assess_at_acquisition_completion_not_generated(monkeypatch, started, finished, latest, expected):
    generated, completed = stamp(started), stamp(finished)
    data = fixture(monkeypatch, generated, completed, {'default': latest})
    assert data['generated'] == started
    for row in [row for row in data['sources'] if row['id'].startswith('currency:')]:
        assert row['ecb_assessed_at'] == finished
        assert row['retrieved'] == finished
        assert row['latest_observation'] == latest
        assert row['status'] == row['publication_status'] == expected
    for watch in data['watches']['currencies']:
        assert watch['data_status'] == expected
        if expected != 'current':
            assert watch['status'] == 'not evaluated' and watch['latest'] is None
        else:
            assert watch['latest'] is not None
    report = health(data, completed + timedelta(seconds=1))
    details = report['details']
    assert details['ecb_assessment_times'] == {'currency:' + c: finished for c in macro_watch.CCYS}
    expected_problems = {'portwatch:' + cp: 'unavailable' for cp in PORTWATCH_IDS}
    if expected != 'current':
        expected_problems.update({'currency:' + c: expected for c in macro_watch.CCYS})
    assert report['status'] == 'WARN' and report['alert']
    assert details['problems'] == expected_problems


def test_build_keeps_original_generation_and_domain_count(monkeypatch):
    generated, completed = stamp('2026-12-17T16:59:00+00:00'), stamp('2026-12-17T17:03:00+00:00')
    fixture(monkeypatch, generated, completed, {'default': '2026-12-16'})
    def src(sid):
        return {'id': sid, **SOURCE_REGISTRY[sid], 'status': 'current'}
    monkeypatch.setattr(macro_watch, '_fetch_climate', lambda now: ({}, src('climate:global'), []))
    macro_watch._currency_series.reset_mock()
    monkeypatch.setattr(macro_watch, '_fetch_debt', lambda now: ({}, src('debt:us'), []))
    monkeypatch.setattr(macro_watch, '_fetch_treasury_auctions', lambda now: ({}, src('debt:auctions'), []))
    monkeypatch.setattr(macro_watch, '_fetch_tic', lambda now: ({}, src('flows:tic'), []))
    monkeypatch.setattr(macro_watch, '_fetch_tic_holdings', lambda now: ({}, src('flows:tic_holdings'), []))
    monkeypatch.setattr(macro_watch, '_fetch_trade', lambda now: ([], [src('trade:exports'), src('trade:imports')], {}))
    result = macro_watch.build_macro_watch(generated)
    assert result['generated'] == generated.isoformat()
    assert macro_watch._currency_series.call_count == len(macro_watch.CCYS)
    assert macro_watch.requests.get.call_count == 0
    assert len(result['sources']) == 27
    assert result['domain_health']['currencies']['minimum_current'] == 8
    assert result['domain_health']['currencies']['current_sources'] == 0
    assert result['domain_health']['currencies']['quorum_met'] is False
    assert result['domain_health']['shipping']['minimum_current'] == 5
    assert all(source(result, c)['ecb_assessed_at'] == completed.isoformat() for c in macro_watch.CCYS)


def test_raw_pair_and_shared_usd_lag_stay_distinct(monkeypatch):
    generated, completed = stamp('2026-12-17T16:59:00+00:00'), stamp('2026-12-17T17:03:00+00:00')
    # Common USD is old even though non-USD raw rates arrived. The paired
    # record remains old, with dates explicitly distinguishing the dependency.
    data = fixture(monkeypatch, generated, completed, {'default': '2026-12-17', 'USD': '2026-12-16'})
    jpy = source(data, 'JPY')
    # The common latest date remains Dec16 despite a newer individual raw rate.
    assert jpy['ecb_receipt']['latest_raw_observation'] == '2026-12-17'
    assert jpy['ecb_receipt']['latest_usd_raw_observation'] == '2026-12-16'
    assert jpy['ecb_receipt']['latest_paired_observation'] == '2026-12-16'
    assert jpy['status'] == 'expected_release_missing'  # no current paired fixing
    assert next(w for w in data['watches']['currencies'] if w['id']=='JPY')['latest'] is None
    gate = health(data, completed + timedelta(seconds=1))
    assert gate['details']['problems']['currency:JPY'] == 'expected_release_missing'
    assert gate['details']['ecb_assessment_times']['currency:JPY'] == completed.isoformat()


@pytest.mark.parametrize('usd_date,pair_date,usd_before,pair_before,expected', [
    ('2026-12-16','2026-12-17',True,False,'expected_release_missing'),
    ('2026-12-17','2026-12-16',False,True,'snapshot_behind'),
    ('2026-12-17','2026-12-16',True,False,'expected_release_missing'),
])
def test_asymmetric_receipts_do_not_impute_publisher_omission(monkeypatch, usd_date, pair_date, usd_before, pair_before, expected):
    generated, completed = stamp('2026-12-17T16:59:00+00:00'), stamp('2026-12-17T17:03:00+00:00')
    before = stamp('2026-12-17T16:59:30+00:00')
    data = fixture(monkeypatch, generated, completed, {'default': '2026-12-17', 'USD': usd_date, 'JPY': pair_date})
    # Reproduce distinct per-future completion times, with the actual common
    # assessment after deadline. Reuse only synthetic accepted observations.
    for code, retrieved in (('USD', before if usd_before else completed), ('JPY', before if pair_before else completed)):
        old = source(data, code)
        signal, row, _ = macro_watch._currency_watch(code, macro_watch.CCYS[code],
            {'points': data['series']['currencies'][code], 'url': old['url'], 'ecb_receipt': old['ecb_receipt']},
            retrieved, completed)
        data['sources'][data['sources'].index(old)] = row
        data['watches']['currencies'] = [signal if w['id'] == code else w for w in data['watches']['currencies']]
    pair = source(data, 'JPY')
    assert pair['ecb_receipt']['latest_raw_observation'] == pair_date
    assert pair['ecb_receipt']['latest_usd_raw_observation'] == usd_date
    assert pair['latest_observation'] == '2026-12-16'
    assert pair['publication_status'] == pair['status'] == expected
    signal = next(w for w in data['watches']['currencies'] if w['id'] == 'JPY')
    assert signal['latest'] is None and signal['status'] == 'not evaluated'
    gate = health(data, completed + timedelta(seconds=1))
    assert gate['details']['ecb_assessment_times']['currency:JPY'] == completed.isoformat()
    assert gate['details']['publication']['currency:JPY']['publication_status'] == expected
    if expected == 'expected_release_missing':
        assert gate['details']['problems']['currency:JPY'] == expected
    else:
        assert 'currency:JPY' not in gate['details']['problems']


def test_regressed_clock_cannot_qualify_readings(monkeypatch):
    generated, completed = stamp('2026-12-17T18:08:00+00:00'), stamp('2026-12-17T18:00:00+00:00')
    data = fixture(monkeypatch, generated, completed, {'default': '2026-12-17'})
    rows = [r for r in data['sources'] if r['id'].startswith('currency:')]
    assert all(r['status'] == 'unavailable' and r['error'] == 'Currency acquisition clock could not be verified' for r in rows)
    assert all(w['status'] == 'not evaluated' and w['latest'] is None for w in data['watches']['currencies'])
    gate = health(data, completed + timedelta(seconds=1))
    assert all(gate['details']['problems'][r['id']] == 'invalid ECB acquisition assessment evidence' for r in rows)


@pytest.mark.parametrize('defect', [
    'missing-assessment', 'before-retrieval', 'future-assessment', 'naive-assessment',
    'retrieved-before-generation', 'future-raw-date', 'same-day-not-paired',
    'wrong-usd-date', 'invalid-attempt', 'unrecognized-receipt-field',
    'forged-publication', 'forged-current', 'wrong-age',
])
def test_acquisition_evidence_cannot_falsely_qualify(monkeypatch, defect):
    generated, completed = stamp('2026-12-17T18:00:00+00:00'), stamp('2026-12-17T18:08:00+00:00')
    data = fixture(monkeypatch, generated, completed, {'default': '2026-12-17', 'JPY': '2026-12-16'})
    original = health(data, completed + timedelta(seconds=1))
    assert original['details']['problems']['currency:JPY'] == 'expected_release_missing'
    row = source(data, 'JPY')
    if defect == 'missing-assessment': row.pop('ecb_assessed_at')
    elif defect == 'before-retrieval': row['ecb_assessed_at'] = generated.isoformat()
    elif defect == 'future-assessment': row['ecb_assessed_at'] = (completed + timedelta(minutes=6)).isoformat()
    elif defect == 'naive-assessment': row['ecb_assessed_at'] = completed.replace(tzinfo=None).isoformat()
    elif defect == 'retrieved-before-generation': row['retrieved'] = (generated - timedelta(seconds=1)).isoformat()
    elif defect == 'future-raw-date': row['ecb_receipt']['latest_raw_observation'] = '2026-12-18'
    elif defect == 'same-day-not-paired': row['ecb_receipt']['latest_raw_observation'] = '2026-12-17'
    elif defect == 'wrong-usd-date': row['ecb_receipt']['latest_usd_raw_observation'] = '2026-12-16'
    elif defect == 'invalid-attempt': row['ecb_receipt']['accepted_response']['accepted_attempt'] = True
    elif defect == 'unrecognized-receipt-field': row['ecb_receipt']['unexpected'] = 'Synthetic only'
    elif defect == 'forged-publication': row['publication_status'] = 'current'
    elif defect == 'forged-current': row['status'] = 'current'
    elif defect == 'wrong-age': row['age_days'] = 0
    gate = health(data, completed + timedelta(seconds=1))
    assert gate['status'] == 'WARN' and gate['alert']
    assert gate['details']['problems']['currency:JPY'] == 'invalid ECB acquisition assessment evidence'
    assert 'currency:JPY' not in gate['details']['ecb_assessment_times']
