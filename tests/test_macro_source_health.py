import json
import unittest
from datetime import datetime, timezone
from scripts.check_health import MACRO_BUDGETS, Report, check_macro_sources


class SourceHealth(unittest.TestCase):
    def check(self, rows):
        report = Report(datetime(2026, 12, 13, tzinfo=timezone.utc))
        check_macro_sources(report, lambda _: json.dumps({'sources': rows}))
        return report.payload()

    def test_source_failures_are_visible_without_blocking_release(self):
        rows = [{'id': key, 'status': 'current', 'latest_observation': '2026-12-11'}
                for key in MACRO_BUDGETS]
        self.assertEqual(self.check(rows)['status'], 'PASS')
        rows[0]['status'] = 'unavailable'
        rows[1]['latest_observation'] = '2026-12-14'
        rows[2]['latest_observation'] = '2026-12-01'
        rows.pop()
        result = self.check(rows)
        self.assertEqual(result['status'], 'WARN')
        self.assertTrue(result['alert_required'])
        self.assertEqual(result['gates'][0]['details']['problems'], {
            'currency:USD': 'unavailable', 'currency:JPY': 'future',
            'currency:GBP': 'overdue', 'climate:global': 'missing'})
