import sys
from pathlib import Path
from datetime import datetime, timezone
import unittest
import zipfile
import io
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'engine'))
from boomer_cycle import parse_shares, build_boomer_context, extract_archive, SOURCE

NOW = datetime(2026,12,21,tzinfo=timezone.utc)

def sample():
    rows = ['Date,Category,Net worth,Corporate equities and mutual fund shares,Real estate']
    for key in range(1989*4+2,2026*4+3):
        year, quarter = divmod(key,4)
        for group, share in [('Silent',20),('Baby Boomer',50),('Gen X',20),('Millennial',10)]:
            rows.append(f'{year}:Q{quarter+1},{group},{share},{share},{share}')
    return ('\n'.join(rows)+'\n').encode()

class BoomerSourceTests(unittest.TestCase):
    def test_valid_source(self):
        data=build_boomer_context(NOW,fetch=sample)
        self.assertEqual(data['source'],SOURCE)
        self.assertEqual(data['status'],'available')
        self.assertEqual(data['points'][0],{'year':1989,'quarter':3,'netWorth':50,'equities':50,'realEstate':50})
        self.assertEqual(data['points'][-1]['quarter'],3)
        self.assertEqual(data['generations'][-1]['genx']['netWorth'], 20)
        self.assertEqual(data['generations'][0]['boomer']['equities'], data['points'][0]['equities'])
        self.assertEqual(len(data['sha256']),64)

    def test_publisher_generation_keys(self):
        # Exact 2026 Q3 publisher categories, synthetic percentages.
        raw = sample().replace(b'Baby Boomer', b'BabyBoom').replace(b'Gen X', b'GenX')
        data = build_boomer_context(NOW, fetch=lambda: raw)
        self.assertEqual(data['status'], 'available')
        self.assertEqual(len(data['generations']), 149)
        self.assertEqual(data['generations'][-1]['boomer']['netWorth'], 50)
        self.assertEqual(data['generations'][-1]['genx']['netWorth'], 20)
        for name in [b'Unknown', b'Baby Boomer']:
            with self.assertRaises(ValueError):
                parse_shares(raw.replace(b'GenX', name, 1))

    def test_invalid_source_is_withheld(self):
        changes=[
            lambda raw: raw.replace(b'Net worth',b'Wrong column',1),
            lambda raw: raw.replace(b'Baby Boomer,50,50,50',b'Baby Boomer,NaN,50,50',1),
            lambda raw: raw.replace(b'Baby Boomer,50,50,50',b'Baby Boomer,60,50,50',1),
            lambda raw: raw.replace(b'1989:Q3,Silent,20,20,20\n',b'',1),
            lambda raw: raw+raw.splitlines()[1]+b'\n',
            lambda raw: raw.replace(b'1989:Q3',b'1989:Q2',4),
        ]
        for i,change in enumerate(changes):
            with self.subTest(case=i):
                raw=change(sample())
                with self.assertRaises(ValueError):
                    parse_shares(raw)
                data=build_boomer_context(NOW,fetch=lambda:raw)
                self.assertEqual(data['status'],'unavailable')
                self.assertEqual(data['points'],[])
                self.assertIsNone(data['sha256'])

    def test_archive_extracts_only_the_exact_generation_file(self):
        buffer=io.BytesIO()
        with zipfile.ZipFile(buffer,'w') as archive:
            archive.writestr('dfa-generation-shares.csv',sample())
            archive.writestr('dfa-unrelated.csv',b'not the intended file')
        self.assertEqual(extract_archive(buffer.getvalue()),sample())
        buffer=io.BytesIO()
        with zipfile.ZipFile(buffer,'w') as archive:
            archive.writestr('dfa-generation-levels.csv',sample())
        with self.assertRaises(ValueError):
            extract_archive(buffer.getvalue())

    def test_offline_and_failure(self):
        def fail():
            raise TimeoutError()
        for data in (build_boomer_context(NOW,offline=True,fetch=fail), build_boomer_context(NOW,fetch=fail)):
            self.assertEqual(data['status'],'unavailable')
            self.assertEqual(data['points'],[])
            self.assertIsNone(data['retrieved'])
