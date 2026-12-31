import json
import unittest
from datetime import datetime, timezone
from engine.treasury_budget import build_budget, LAYOUT, SUMMARY, TOTALS

NOW = datetime(2026, 12, 30, tzinfo=timezone.utc)


def statements():
    # Synthetic amounts only. Month has a deficit, FYTD has a surplus.
    data = {9: [], 3: []}

    def add(n, code, kind, record, label, month='null', fytd='null'):
        data[n].append(dict(record_date='2026-11-30', record_fiscal_year='2027', table_nbr=str(n),
                            sequence_number_cd=code, data_type_cd=kind, record_type_cd=record,
                            classification_desc=label, current_month_rcpt_outly_amt=month,
                            current_fytd_rcpt_outly_amt=fytd, current_year_budget_est_amt='999999'))

    for code in ('1', '1.3', '2'):
        add(9, code, 'S', 'SL', 'Heading')
    for side, codes in LAYOUT.items():
        tax = side == 'receipts'
        for i, code in enumerate(codes):
            amount = '-0.25' if i == 1 else '1.00'
            add(9, code, 'D', 'RSG' if tax else 'F', 'Category ' + code,
                amount, '21.00' if tax and i == 0 else amount)
        monthly, ytd = ('7.75', '27.75') if tax else ('17.75', '17.75')
        add(9, TOTALS[side], 'T', 'SL', 'Total', monthly, ytd)
        add(3, TOTALS[side], 'T', 'SLB', SUMMARY[side], monthly, ytd)
    add(3, '2.33', 'T', 'SLB', SUMMARY['balance'], '-10.00', '10.00')
    return data


def build(data, now=NOW):
    def fetch(url):
        if '?fields=' in url:
            return b'{"data":[{"record_date":"2026-11-30"}]}'
        rows = data[9 if 'mts_table_9' in url else 3]
        return json.dumps({'data': rows, 'meta': {'count': len(rows), 'total-count': len(rows),
                                                   'total-pages': 1}}).encode()
    return build_budget(now, fetch=fetch)


class TreasuryBudget(unittest.TestCase):
    def test_signed_cents_and_periods(self):
        budget = build(statements())
        self.assertEqual(budget['fiscal_year'], 2027)
        self.assertEqual(budget['periods']['month']['totals'], {'receipts': 775, 'outlays': 1775, 'balance': -1000})
        self.assertEqual(budget['periods']['month']['receipts'][1]['cents'], -25)
        self.assertEqual(budget['periods']['fytd']['totals']['balance'], 1000)
        self.assertEqual(set(budget['sha256']), {'latest', 'mts_table_9', 'mts_table_3'})

    def test_inconsistent_or_partial_data_withholds_entire_exhibit(self):
        for field, value in [('record_date', '2026-10-31'), ('current_month_rcpt_outly_amt', '1.01'),
                             ('current_fytd_rcpt_outly_amt', 'null'), ('record_fiscal_year', '2026'),
                             ('sequence_number_cd', '1.2'), ('current_month_rcpt_outly_amt', '1.001')]:
            data = statements()
            data[9][3][field] = value
            self.assertNotIn('periods', build(data))
        data = statements()
        data[3][-1]['current_month_rcpt_outly_amt'] = '10.00'
        self.assertNotIn('periods', build(data))
        data = statements()
        data[9].pop()
        self.assertNotIn('periods', build(data))

    def test_stale_offline_or_missing_never_publishes(self):
        self.assertNotIn('periods', build(statements(), NOW.replace(year=2027)))
        self.assertNotIn('periods', build_budget(NOW, offline=True, fetch=lambda url: self.fail()))
        self.assertNotIn('periods', build_budget(NOW, fetch=lambda url: b'<html>'))

    def test_stored_statement_is_independently_checked(self):
        from engine.treasury_budget import valid_budget
        budget = build(statements())
        self.assertTrue(valid_budget(budget, NOW.isoformat()))
        budget['periods']['fytd']['outlays'][0]['cents'] += 1
        self.assertFalse(valid_budget(budget, NOW.isoformat()))
        self.assertFalse(valid_budget(budget, '2026-12-29T00:00:00+00:00'))
