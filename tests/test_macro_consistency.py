"""Published Macro Watch evidence cannot be cleared by metadata alone."""
import copy
import json
import unittest
from datetime import datetime, timezone

from scripts.check_health import MACRO_BUDGETS, Report, check_macro_consistency


def bundle():
    sources = []
    watches = {'currencies': [], 'shipping': [], 'climate': []}
    series = {'currencies': {}, 'shipping': {}, 'climate': []}
    for source_id in MACRO_BUDGETS:
        prefix, item_id = source_id.split(':')
        domain, value_key = {
            'currency': ('currencies', 'latest'),
            'portwatch': ('shipping', 'latest_transits'),
            'climate': ('climate', 'latest_anomaly_c'),
        }[prefix]
        if prefix == 'climate':
            item_id = 'global_surface_air_temperature'
        points = [{'date': '2026-12-10', 'value': 1.0}, {'date': '2026-12-11', 'value': 1.25}]
        sources.append({'id': source_id, 'status': 'current', 'latest_observation': '2026-12-11'})
        watches[domain].append({'id': item_id, 'source_id': source_id, 'data_status': 'current',
                                'status': 'not evaluated', 'observed_at': '2026-12-11', value_key: 1.25})
        if prefix == 'currency':
            watches[domain][-1].update(comparison_dates={'30': None, '90': None},
                                       change_30d_pct=None, change_90d_pct=None)
        if prefix == 'climate':
            series[domain] = points
        else:
            series[domain][item_id] = points
    return {'sources': sources, 'watches': watches, 'series': series}


class MacroConsistency(unittest.TestCase):
    def check(self, payload):
        report = Report(datetime(2026, 12, 13, tzinfo=timezone.utc))
        check_macro_consistency(report, lambda _: json.dumps(payload))
        return report.payload()

    def assert_warning(self, payload, key=None):
        result = self.check(payload)
        self.assertEqual(result['status'], 'WARN')
        self.assertTrue(result['alert_required'])
        self.assertEqual(result['counts']['FAIL'], 0)
        if key:
            self.assertIn(key, result['gates'][0]['details']['problems'])

    def test_current_without_comparison_coverage_is_valid_but_unevaluated(self):
        self.assertEqual(self.check(bundle())['status'], 'PASS')

    def test_missing_duplicate_and_unknown_watches_warn(self):
        for domain in ('currencies', 'shipping', 'climate'):
            for change in ('missing', 'duplicate', 'unknown'):
                with self.subTest(domain=domain, change=change):
                    data = bundle()
                    if change == 'missing':
                        data['watches'][domain].pop()
                    elif change == 'duplicate':
                        data['watches'][domain].append(copy.deepcopy(data['watches'][domain][0]))
                    else:
                        data['watches'][domain][0]['id'] = 'unknown'
                    self.assert_warning(data, domain)

    def test_current_history_and_latest_must_agree(self):
        for change in ('empty', 'value', 'source_date', 'watch_date', 'source_id', 'data_status', 'status'):
            with self.subTest(change=change):
                data = bundle()
                watch = data['watches']['currencies'][0]
                if change == 'empty':
                    data['series']['currencies']['USD'] = []
                elif change == 'value':
                    watch['latest'] = 5
                elif change == 'source_date':
                    data['sources'][0]['latest_observation'] = '2026-12-10'
                elif change == 'watch_date':
                    watch['observed_at'] = '2026-12-10'
                else:
                    watch[change] = 'unknown'
                self.assert_warning(data, 'currency:USD')

    def test_invalid_history_warns_without_crashing(self):
        for points in (None, [None], [{'date': 'bad', 'value': 1}],
                       [{'date': '2026-12-14', 'value': 1}],
                       [{'date': '2026-12-11', 'value': v} for v in (1, 2)],
                       [{'date': '2026-12-11', 'value': 1}, {'date': '2026-12-10', 'value': 1}]):
            data = bundle()
            data['series']['currencies']['USD'] = points
            self.assert_warning(data, 'currency:USD')
        for value in (None, True, '1', float('nan'), float('inf'), 0, -1):
            data = bundle()
            data['series']['currencies']['USD'][-1]['value'] = value
            self.assert_warning(data, 'currency:USD')

    def test_zero_shipping_and_negative_climate_are_valid(self):
        data = bundle()
        data['series']['shipping']['chokepoint1'][-1]['value'] = 0
        data['watches']['shipping'][0]['latest_transits'] = 0
        data['series']['climate'][-1]['value'] = -0.5
        data['watches']['climate'][0]['latest_anomaly_c'] = -0.5
        self.assertEqual(self.check(data)['status'], 'PASS')
        data['series']['shipping']['chokepoint1'][-1]['value'] = -1
        self.assert_warning(data, 'portwatch:chokepoint1')

    def test_degraded_sources_remain_unevaluated_with_optional_history(self):
        for status in ('unavailable', 'late', 'invalid', 'expected_release_missing', 'snapshot_behind'):
            for retained in (True, False):
                data = bundle()
                source, watch = data['sources'][0], data['watches']['currencies'][0]
                source['status'] = watch['data_status'] = status
                watch['latest'] = None
                if not retained:
                    data['series']['currencies']['USD'] = []
                    source['latest_observation'] = watch['observed_at'] = None
                self.assertEqual(self.check(data)['status'], 'PASS')
                watch['status'] = 'no signal'
                self.assert_warning(data, 'currency:USD')
                watch['status'] = 'not evaluated'
                watch['latest'] = 1.25
                self.assert_warning(data, 'currency:USD')

    def test_malformed_payload_and_sources_warn(self):
        for data in (None, [], {}, {'sources': None},
                     {**bundle(), 'sources': [None]},
                     {**bundle(), 'sources': bundle()['sources'] * 2}):
            self.assert_warning(data, 'payload')

    def test_weekly_display_requires_complete_current_calendar_window(self):
        for domain, item_id, mean_key in (
            ('shipping', 'chokepoint1', 'seven_day_average'),
            ('climate', 'global_surface_air_temperature', 'seven_day_mean_anomaly_c'),
        ):
            data = bundle()
            watch = data['watches'][domain][0]
            points = [{'date': f'2026-12-{day:02d}', 'value': 1.25} for day in range(5, 12)]
            if domain == 'climate':
                data['series'][domain] = points
            else:
                data['series'][domain][item_id] = points
            watch[mean_key] = 1.25
            self.assertEqual(self.check(data)['status'], 'PASS')
            for bad in (None, True, '1.25', float('inf'), float('nan'), 2.5):
                watch[mean_key] = bad
                self.assert_warning(data, watch['source_id'])
            watch[mean_key] = 1.25
            points.pop(0)
            self.assert_warning(data, watch['source_id'])
            watch[mean_key] = None
            self.assertEqual(self.check(data)['status'], 'PASS')
            watch['status'] = 'no signal'
            self.assert_warning(data, watch['source_id'])
            watch['status'] = 'not evaluated'
            watch['data_status'] = 'late'
            for source in data['sources']:
                if source['id'] == watch['source_id']:
                    source['status'] = 'late'
            watch['latest_transits' if domain == 'shipping' else 'latest_anomaly_c'] = None
            self.assertEqual(self.check(data)['status'], 'PASS')
            watch[mean_key] = 1.25
            self.assert_warning(data, watch['source_id'])

class CurrencyComparisonIntegrity(MacroConsistency):
    def currency(self, latest=1.0, prior30=1.0, prior90=1.0):
        data = bundle()
        points = []
        if prior90 is not None:
            points.append({'date': '2026-09-12', 'value': prior90})
        if prior30 is not None:
            points.append({'date': '2026-11-11', 'value': prior30})
        points.append({'date': '2026-12-11', 'value': latest})
        data['series']['currencies']['USD'] = points
        watch = data['watches']['currencies'][0]
        watch['latest'] = latest
        watch['comparison_dates'] = {'30': '2026-11-11' if prior30 else None,
                                     '90': '2026-09-12' if prior90 else None}
        flags = []
        for horizon, value, threshold in ((30, prior30, 4), (90, prior90, 8)):
            change = (latest / value - 1) * 100 if value else None
            watch[f'change_{horizon}d_pct'] = change
            if change is not None:
                flags.append(abs(change) >= threshold)
        watch['status'] = 'watch' if any(flags) else 'no signal' if len(flags) == 2 else 'not evaluated'
        return data, watch

    def test_complete_partial_and_signed_changes(self):
        for latest, p30, p90 in ((1, 1, 1), (1.04, 1, 1), (.95, 1, 1),
                                  (1, None, 1), (1.09, None, 1), (1.05, 1, None)):
            with self.subTest(latest=latest, p30=p30, p90=p90):
                data, watch = self.currency(latest, p30, p90)
                self.assertEqual(self.check(data)['status'], 'PASS')
                watch['status'] = 'no signal' if watch['status'] != 'no signal' else 'watch'
                self.assert_warning(data, 'currency:USD')

    def test_modified_denominator_change_and_missing_fields_warn(self):
        for field, value in [('comparison_dates', None), ('change_30d_pct', 25),
                             ('change_90d_pct', True), ('change_30d_pct', float('nan'))]:
            data, watch = self.currency()
            watch[field] = value
            self.assert_warning(data, 'currency:USD')
        for key in ('30', '90'):
            data, watch = self.currency()
            del watch['comparison_dates'][key]
            self.assert_warning(data, 'currency:USD')
            data, watch = self.currency()
            watch['comparison_dates'][key] = '2026-12-11'
            self.assert_warning(data, 'currency:USD')
        data, watch = self.currency()
        watch['comparison_dates']['30'] = None
        watch['change_30d_pct'] = None
        self.assert_warning(data, 'currency:USD')

    def test_five_day_gap_is_allowed_six_is_not(self):
        for day, expected in (('2026-11-06', 'PASS'), ('2026-11-05', 'WARN')):
            data, watch = self.currency()
            data['series']['currencies']['USD'][1]['date'] = day
            watch['comparison_dates']['30'] = day
            self.assertEqual(self.check(data)['status'], expected)

    def test_latest_eligible_denominator_and_value_are_verified(self):
        data, watch = self.currency()
        data['series']['currencies']['USD'].insert(1, {'date': '2026-11-10', 'value': 1})
        watch['comparison_dates']['30'] = '2026-11-10'
        self.assert_warning(data, 'currency:USD')
        watch['comparison_dates']['30'] = '2026-11-11'
        data['series']['currencies']['USD'][2]['value'] = 2
        self.assert_warning(data, 'currency:USD')

    def test_noncurrent_retains_comparisons_but_never_evaluates(self):
        for state in ('late', 'unavailable', 'expected_release_missing', 'snapshot_behind'):
            data, watch = self.currency(1.1)
            data['sources'][0]['status'] = watch['data_status'] = state
            watch['latest'] = None
            watch['status'] = 'not evaluated'
            self.assertEqual(self.check(data)['status'], 'PASS')
            watch['change_30d_pct'] = 0
            self.assert_warning(data, 'currency:USD')

    def test_unpublished_denominator_is_explicitly_unverified(self):
        data, watch = self.currency()
        data['series']['currencies']['USD'].pop(0)
        result = self.check(data)
        self.assertEqual(result['status'], 'PASS')
        self.assertEqual(result['gates'][0]['details']['unverified_currency_comparisons'], {'currency:USD': ['90']})
        watch['comparison_dates']['90'] = '2026-09-01'
        self.assert_warning(data, 'currency:USD')

    def test_threshold_uses_recomputed_unrounded_change(self):
        data, watch = self.currency(1.04)
        watch['change_30d_pct'] = 3.999999999
        watch['status'] = 'no signal'
        self.assert_warning(data, 'currency:USD')
        watch['status'] = 'watch'
        self.assertEqual(self.check(data)['status'], 'PASS')

    def test_extreme_denominator_is_bounded_warning(self):
        data, watch = self.currency()
        data['series']['currencies']['USD'][1]['value'] = 1e-320
        self.assert_warning(data, 'currency:USD')


class ClimateEvaluationIntegrity(MacroConsistency):
    def climate(self, mean=1.25, threshold=1.0):
        data = bundle()
        data['series']['climate'] = [
            {'date': f'2026-12-{day:02d}', 'value': mean} for day in range(5, 12)]
        watch = data['watches']['climate'][0]
        watch.update(latest_anomaly_c=mean, seven_day_mean_anomaly_c=mean,
                     same_season_1991_2020_p95_c=threshold,
                     status='not evaluated' if threshold is None else
                            'watch' if mean > threshold else 'no signal')
        return data, watch

    def test_strict_threshold_equality_and_negative_anomalies(self):
        for mean, threshold in ((1.25, 1), (1, 1), (.9, 1),
                                (-.5, -.75), (-.75, -.75), (-1, -.75), (0, 0), (-2.99, -2.99), (2.99, 2.99)):
            with self.subTest(mean=mean, threshold=threshold):
                data, watch = self.climate(mean, threshold)
                self.assertEqual(self.check(data)['status'], 'PASS')
                watch['status'] = 'no signal' if watch['status'] == 'watch' else 'watch'
                self.assert_warning(data, 'climate:global')
                watch['status'] = 'not evaluated'
                self.assert_warning(data, 'climate:global')

    def test_missing_threshold_is_unevaluated(self):
        for omitted in (False, True):
            data, watch = self.climate(threshold=None)
            if omitted:
                del watch['same_season_1991_2020_p95_c']
            self.assertEqual(self.check(data)['status'], 'PASS')
            for status in ('watch', 'no signal'):
                watch['status'] = status
                self.assert_warning(data, 'climate:global')

    def test_malformed_threshold_warns_without_leaking_payload(self):
        for threshold in (True, False, 'private text', [], {}, float('nan'), float('inf')):
            data, watch = self.climate()
            watch['same_season_1991_2020_p95_c'] = threshold
            result = self.check(data)
            self.assertEqual(result['status'], 'WARN')
            self.assertEqual(result['gates'][0]['details']['problems']['climate:global'],
                             'invalid climate threshold')

    def test_incomplete_and_noncurrent_windows_remain_unevaluated(self):
        data, watch = self.climate()
        data['series']['climate'].pop(0)
        watch['seven_day_mean_anomaly_c'] = None
        watch['status'] = 'not evaluated'
        self.assertEqual(self.check(data)['status'], 'PASS')
        for status in ('late', 'invalid', 'unavailable'):
            data, watch = self.climate()
            source = next(s for s in data['sources'] if s['id'] == 'climate:global')
            source['status'] = watch['data_status'] = status
            watch['latest_anomaly_c'] = watch['seven_day_mean_anomaly_c'] = None
            watch['status'] = 'not evaluated'
            self.assertEqual(self.check(data)['status'], 'PASS')
