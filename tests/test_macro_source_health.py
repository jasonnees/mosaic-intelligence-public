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
        rows = [{'id': key, 'status': 'current', 'latest_observation': '2026-12-11', 'retrieved': '2026-12-13T00:00:00Z'}
                for key in MACRO_BUDGETS]
        self.assertEqual(self.check(rows)['status'], 'PASS')
        rows[0]['status'] = 'unavailable'
        rows[1]['latest_observation'] = '2026-12-14'
        rows[2]['latest_observation'] = '2026-12-01'
        rows = [row for row in rows if row['id'] != 'climate:global']
        result = self.check(rows)
        self.assertEqual(result['status'], 'WARN')
        self.assertTrue(result['alert_required'])
        self.assertEqual(result['gates'][0]['details']['problems'], {
            'currency:USD': 'unavailable', 'currency:JPY': 'future',
            'currency:GBP': 'overdue', 'climate:global': 'missing'})


    def test_current_observation_requires_recent_successful_retrieval(self):
        rows = [{'id': key, 'status': 'current', 'latest_observation': '2026-12-11',
                 'retrieved': '2026-12-13T00:00:00Z'} for key in MACRO_BUDGETS]
        rows[0]['retrieved'] = '2026-12-10T00:00:00Z'
        rows[1]['retrieved'] = '2026-12-14T00:00:00Z'
        rows[2]['error'] = 'Source request timed out'
        result = self.check(rows)
        self.assertEqual(result['status'], 'WARN')
        self.assertEqual(len(result['gates'][0]['details']['problems']), 3)

    def test_malformed_inventory_becomes_warning(self):
        for rows in (None, [None], [{'id': []}], [{'status': 'current'}]):
            self.assertEqual(self.check(rows)['status'], 'WARN')


class ECBPublicationHealth(unittest.TestCase):
    def assess(self, now, observed, retrieved, **updates):
        rows = [{'id': key, 'status': 'current', 'latest_observation': observed,
                 'retrieved': retrieved} for key in MACRO_BUDGETS]
        for row in rows:
            if row['id'].startswith('currency:'):
                row.update(updates)
        report = Report(datetime.fromisoformat(now))
        check_macro_sources(report, lambda _: json.dumps({'sources': rows}))
        return report.payload()

    def test_weekend_and_monday_before_deadline_are_current(self):
        for now in ('2026-12-13T12:00:00+00:00', '2026-12-14T16:59:59+00:00'):
            result = self.assess(now, '2026-12-11', now)
            self.assertEqual(result['status'], 'PASS')
            self.assertEqual(result['gates'][0]['details']['publication']['currency:USD']['publication_status'], 'current')

    def test_post_deadline_retrieval_cannot_rejuvenate_friday_fixing(self):
        result = self.assess('2026-12-14T17:01:00+00:00', '2026-12-11', '2026-12-14T17:00:01+00:00')
        self.assertEqual(result['status'], 'WARN')
        self.assertTrue(result['alert_required'])
        self.assertEqual(result['gates'][0]['details']['problems']['currency:USD'], 'expected_release_missing')

    def test_pre_deadline_snapshot_does_not_claim_publisher_failure(self):
        result = self.assess('2026-12-14T17:01:00+00:00', '2026-12-11', '2026-12-14T06:25:00+00:00')
        self.assertEqual(result['status'], 'PASS')
        self.assertFalse(result['alert_required'])
        details = result['gates'][0]['details']
        self.assertEqual(details['publication']['currency:USD']['publication_status'], 'snapshot_behind')
        self.assertEqual(details['publication']['currency:USD']['expected_observation_date'], '2026-12-14')

    def test_new_fixing_and_target_holiday(self):
        for now, observed in [('2026-12-14T17:01:00+00:00', '2026-12-14'),
                              ('2026-12-25T17:01:00+00:00', '2026-12-24')]:
            self.assertEqual(self.assess(now, observed, now)['status'], 'PASS')

    def test_transport_failure_stays_unavailable(self):
        result = self.assess('2026-12-14T17:01:00+00:00', '2026-12-11', '2026-12-14T17:00:01+00:00',
                             status='unavailable', error='Source request timed out')
        self.assertEqual(result['gates'][0]['details']['problems']['currency:USD'], 'unavailable')

    def test_calendar_warning_does_not_weaken_retrieval_age_budget(self):
        result = self.assess('2026-12-14T17:01:00+00:00', '2026-12-11', '2026-12-12T06:25:00+00:00',
                             status='snapshot_behind')
        self.assertEqual(result['gates'][0]['details']['problems']['currency:USD'], 'invalid or overdue retrieval')

    def test_optional_receipts_preserve_source_failure_and_allow_only_typed_evidence(self):
        now, observed, retrieved = '2026-12-14T17:01:00+00:00', '2026-12-11', '2026-12-14T17:00:01+00:00'
        baseline = self.assess(now, observed, retrieved)
        receipt = {
            'latest_raw_observation': '2026-12-14', 'latest_usd_raw_observation': '2026-12-11',
            'latest_paired_observation': observed,
            'accepted_response': {'accepted_attempt': 2, 'http_date_utc': '2026-12-14T17:00:00+00:00',
                                  'http_last_modified_utc': 'private upstream header',
                                  'http_age_seconds': 78, 'Set-Cookie': 'private upstream cookie'},
            'raw_headers': 'private upstream headers', 'status': 'current',
        }
        result = self.assess(now, observed, retrieved, ecb_receipt=receipt)
        self.assertEqual(result['status'], baseline['status'])
        self.assertEqual(result['alert_required'], baseline['alert_required'])
        self.assertEqual(result['counts'], baseline['counts'])
        details = result['gates'][0]['details']
        self.assertEqual(details['problems'], baseline['gates'][0]['details']['problems'])
        self.assertEqual(details['publication'], baseline['gates'][0]['details']['publication'])
        self.assertEqual(details['ecb_receipts']['currency:JPY'], {
            'latest_raw_observation': '2026-12-14', 'latest_usd_raw_observation': '2026-12-11',
            'latest_paired_observation': observed,
            'accepted_response': {'accepted_attempt': 2, 'http_date_utc': '2026-12-14T17:00:00+00:00',
                                  'http_last_modified_utc': None, 'http_age_seconds': 78},
        })
        self.assertEqual(len(details['ecb_receipts']), 12)
        self.assertNotIn('private upstream', json.dumps(result))

    def test_bad_or_missing_receipts_never_change_a_passing_gate(self):
        now, observed = '2026-12-14T17:01:00+00:00', '2026-12-14'
        baseline = self.assess(now, observed, now)
        for invalid in (None, [], 'private upstream receipt', {},
                        {'latest_raw_observation': 'private upstream date'},
                        {'latest_raw_observation': '2026-12-15', 'latest_paired_observation': observed},
                        {'latest_raw_observation': '2026-12-14', 'latest_usd_raw_observation': '2026-12-14',
                         'latest_paired_observation': observed, 'accepted_response': {'accepted_attempt': True}}):
            result = self.assess(now, observed, now, ecb_receipt=invalid)
            self.assertEqual(result, baseline)

    def test_rejected_response_receipt_retains_no_raw_fields(self):
        now = '2026-12-14T17:01:00+00:00'
        baseline = self.assess(now, None, now, status='unavailable', error='Source request timed out')
        receipt = {'latest_raw_observation': None, 'latest_usd_raw_observation': '2026-12-14',
                   'latest_paired_observation': None, 'accepted_response': None,
                   'error': 'private upstream text'}
        result = self.assess(now, None, now, status='unavailable', error='Source request timed out', ecb_receipt=receipt)
        details = result['gates'][0]['details']
        self.assertEqual(details['problems'], baseline['gates'][0]['details']['problems'])
        self.assertEqual(result['alert_required'], baseline['alert_required'])
        self.assertEqual(details['ecb_receipts']['currency:USD'], {
            'latest_raw_observation': None, 'latest_usd_raw_observation': '2026-12-14',
            'latest_paired_observation': None, 'accepted_response': None})
        self.assertNotIn('private upstream', json.dumps(result))

    def test_explicit_failed_retrieval_cannot_be_current(self):
        result = self.assess('2026-12-13T12:00:00+00:00', '2026-12-11', '2026-12-13T12:00:00+00:00',
                             retrieval_status='unavailable')
        self.assertEqual(result['gates'][0]['details']['problems']['currency:USD'], 'retrieval not successful')

    def test_naive_retrieval_cannot_establish_publication_coverage(self):
        for retrieved in (None, 123, '', '2026-12-13T12:00:00'):
            result = self.assess('2026-12-13T12:00:00+00:00', '2026-12-11', retrieved)
            self.assertEqual(result['status'], 'WARN')
            self.assertIn('currency:USD', result['gates'][0]['details']['problems'])

    def test_elapsed_day_cannot_clear_confirmed_missing_release(self):
        result = self.assess('2026-12-15T17:01:00+00:00', '2026-12-11', '2026-12-14T17:01:00+00:00',
                             status='expected_release_missing')
        details = result['gates'][0]['details']
        self.assertTrue(result['alert_required'])
        self.assertEqual(details['problems']['currency:USD'], 'expected_release_missing')
        self.assertEqual(details['publication']['currency:USD']['expected_observation_date'], '2026-12-15')
        self.assertEqual(details['publication']['currency:USD']['missed_observation_date'], '2026-12-14')

    def test_observation_update_clears_prior_missing_release(self):
        result = self.assess('2026-12-15T16:00:00+00:00', '2026-12-14', '2026-12-15T16:00:00+00:00')
        self.assertFalse(result['alert_required'])
        self.assertEqual(result['gates'][0]['details']['publication']['currency:USD']['publication_status'], 'current')

    def test_later_unobserved_deadline_is_unknown_after_previous_fixing_arrived(self):
        result = self.assess('2026-12-15T17:01:00+00:00', '2026-12-14', '2026-12-14T17:01:00+00:00')
        assessment = result['gates'][0]['details']['publication']['currency:USD']
        self.assertFalse(result['alert_required'])
        self.assertEqual(assessment['publication_status'], 'snapshot_behind')
        self.assertIsNone(assessment['missed_observation_date'])
