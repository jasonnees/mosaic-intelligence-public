import hashlib
import json
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from unittest.mock import Mock

import pytest

import macro_watch


def test_ecb_csv_parsing_and_currency_threshold():
    response = Mock()
    response.text = (
        'KEY, frequency, currency, currency_denom, exchange_rate, TIME_PERIOD, OBS_VALUE\n'
        'D.USD.EUR.SP00.A, D, USD, EUR, SP00, 2026-10-01, 1.00\n'
        'D.USD.EUR.SP00.A, D, USD, EUR, SP00, 2026-11-11, 1.00\n'
        'D.USD.EUR.SP00.A, D, USD, EUR, SP00, 2026-12-11, 1.06\n'
        'D.USD.EUR.SP00.A, D, USD, EUR, SP00, bad-date, bad-value\n'
    )
    response.raise_for_status.return_value = None
    get = Mock(return_value=response)
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(macro_watch, '_get', get)
        points = macro_watch._currency_series('USD', datetime(2026, 12, 12, tzinfo=timezone.utc))

    assert [point['date'] for point in points] == ['2026-10-01', '2026-11-11', '2026-12-11']
    signal, source, _ = macro_watch._currency_watch(
        'USD', 'US dollar', {'points': points, 'url': 'https://example.test'},
        datetime(2026, 12, 12, tzinfo=timezone.utc),
        datetime(2026, 12, 12, tzinfo=timezone.utc),
    )
    assert signal['status'] == 'watch'
    assert signal['change_30d_pct'] == pytest.approx((1.06 / 1.00 - 1) * 100)
    assert source['status'] == 'current'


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

    assert exported['schema'] == 1
    assert exported['sources'] == []
    assert exported['watches'] == {'currencies': [], 'shipping': [], 'climate': []}
    assert recorded_hash == hashlib.sha256(macro_path.read_bytes()).hexdigest()
    assert manifest['macro_watch_sources_current'] == 0
    assert manifest['macro_watch_sources_total'] == 0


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
    signals, sources, _ = macro_watch._shipping_watch(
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
