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
