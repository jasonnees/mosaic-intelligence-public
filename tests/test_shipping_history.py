"""Retain actual seasonal evidence without filling missing observations."""
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch
import macro_watch


def shipping_comparison(now):
    return macro_watch._shipping_watch_from_source(now, macro_watch._port_rows)


class ShippingHistory(unittest.TestCase):
    def export(self, end, missing=()):
        target = date.fromisoformat(end)
        rows = [{'date': (target - timedelta(days=i)).isoformat(), 'n_total': 100}
                for i in range(3000) if (target - timedelta(days=i)).isoformat() not in missing]
        now = datetime.combine(target, datetime.min.time(), tzinfo=timezone.utc)
        with patch.object(macro_watch, '_port_rows', return_value=rows):
            return shipping_comparison(now)

    def test_bounded_five_year_evidence_reconstructs_windows(self):
        for end in ('2026-12-01', '2026-01-03', '2024-02-29'):
            with self.subTest(end=end):
                watches, _, histories = self.export(end)
                for watch in watches:
                    points = histories[watch['id']]
                    self.assertLessEqual(len(points), 1834)
                    self.assertGreater(len(points), 540)
                    self.assertEqual(points[-1]['date'], end)
                    baseline, coverage = macro_watch._seasonal_port_baseline(points, end)
                    self.assertEqual(baseline, watch['seasonal_baseline'])
                    self.assertEqual(coverage['windows'], watch['seasonal_windows'])
                    self.assertEqual([p['date'] for p in points], sorted(set(p['date'] for p in points)))

    def test_missing_candidate_day_is_not_filled(self):
        missing = '2023-11-28'
        watches, _, histories = self.export('2026-12-01', (missing,))
        for watch in watches:
            points = histories[watch['id']]
            self.assertNotIn(missing, [p['date'] for p in points])
            self.assertNotIn(2023, watch['seasonal_contributing_years'])
            self.assertEqual(watch['seasonal_coverage_years'], 4)
            self.assertEqual(macro_watch._seasonal_port_baseline(points, '2026-12-01')[1]['windows'], watch['seasonal_windows'])

    def test_unavailable_has_no_fabricated_history(self):
        with patch.object(macro_watch, '_port_rows', return_value=[]):
            watches, _, histories = shipping_comparison(datetime(2026, 12, 13, tzinfo=timezone.utc))
        self.assertTrue(all(not points for points in histories.values()))
        self.assertTrue(all(w['status'] == 'not evaluated' for w in watches))
