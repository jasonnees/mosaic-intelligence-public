from datetime import datetime,date,timedelta,timezone
import io
import pytest
from openpyxl import Workbook
from implied_erp import (FIRST, MODEL_FIRST, HEADERS, SHEET, URL, build_erp, validate_erp, assess_erp, parse_workbook)

NOW=datetime(2026,12,16,tzinfo=timezone.utc)

def workbook(change=None):
    w=Workbook();s=w.active;s.title=SHEET;s.append(HEADERS)
    d=FIRST
    while d<=date(2026,12,1):
        row=[None]*len(HEADERS);row[0]=datetime.combine(d,datetime.min.time())
        row[8]=0.0462 if d>=MODEL_FIRST else None
        if d==date(2024,9,1):row[0]='1-Sep-24';row[8]='4.05%'
        if change:change(row,d)
        s.append(row)
        d=date(d.year+(d.month==12),d.month%12+1,1)
    out=io.BytesIO();w.save(out);w.close();return out.getvalue()

def build(raw):
    return build_erp(NOW,get=lambda url: raw if url==URL else None,clock=lambda:NOW)

def test_source_model_scope_and_mixed_cells():
    p=build(workbook())
    assert len(p['points'])==220 and p['points'][0]=={'date':'2008-09-01','value':None}
    assert p['points'][87]=={'date':'2015-12-01','value':None}
    assert p['points'][88]=={'date':'2016-01-01','value':4.62}
    assert p['points'][192]=={'date':'2024-09-01','value':4.05}
    assert p['points'][-1]=={'date':'2026-12-01','value':4.62}
    assert set(p['points'][0])=={'date','value'}
    assert validate_erp(p,NOW,NOW.isoformat())
    assert assess_erp(p,NOW)=={'status':'within_window','latest':'2026-12-01','model_months':132,'missing_model_months':0}

def test_internal_null_preserved_and_source_failures_never_claim_latest():
    p=build(workbook(lambda r,d:r.__setitem__(8,None) if d==date(2024,9,1) else None))
    assert validate_erp(p,NOW,NOW.isoformat())
    assert assess_erp(p,NOW)['status']=='partial'
    assert assess_erp(p,NOW)['missing_model_months']==1
    assert assess_erp(p,NOW+timedelta(days=41))['status']=='late'
    for p in (build(b'not a workbook'),build_erp(NOW,offline=True)):
        assert p['error'] and p['points']==[] and p['retrieved'] is None and p['source_sha256'] is None
        assert validate_erp(p,NOW,NOW.isoformat())
        assert assess_erp(p,NOW)['status']=='unavailable'

@pytest.mark.parametrize('value',[True,'4.62',1.1,'1000%'])
def test_invalid_model_numeric_value(value):
    with pytest.raises(ValueError):
        parse_workbook(workbook(lambda r,d:r.__setitem__(8,value) if d==date(2024,9,1) else None),NOW.date())

def test_calendar_and_model_start_validation():
    for change in [lambda r,d:r.__setitem__(0,'2-Sep-24') if d==date(2024,9,1) else None,
                   lambda r,d:r.__setitem__(0,datetime(2024,8,1)) if d==date(2024,9,1) else None,
                   lambda r,d:r.__setitem__(8,0.04) if d==FIRST else None]:
        with pytest.raises(ValueError):parse_workbook(workbook(change),NOW.date())
    with pytest.raises(ValueError):parse_workbook(workbook(),date(2026,11,30))

@pytest.mark.parametrize('alter',[
    lambda p:p.update(source_url='https://example.invalid'),
    lambda p:p.update(source_sha256='fake'),
    lambda p:p.update(retrieved=(NOW-timedelta(days=1)).isoformat()),
    lambda p:p['points'][120].update(value='4.62'),
    lambda p:p['points'][120].update(date='2026-01-01'),
    lambda p:p['points'][120].update(raw_price=100),
    lambda p:p.update(extra='unapproved'),
])
def test_health_rejects_bad_source_schema_and_generation(alter):
    p=build(workbook());alter(p)
    with pytest.raises(ValueError):validate_erp(p,NOW,NOW.isoformat())


def test_verified_transport_accepts_observed_nyu_mime_only(monkeypatch):
    import implied_erp as erp
    from email.message import Message
    class Response(io.BytesIO):
        status=200
        def geturl(self):return URL
        def __init__(self,mime):
            super().__init__(b'publisher bytes')
            self.headers=Message();self.headers['Content-Type']=mime
    class Opener:
        def __init__(self,mime):self.mime=mime
        def open(self,req,timeout):
            assert req.full_url==URL
            return Response(self.mime)
    monkeypatch.setattr(erp,'build_opener',lambda _:Opener('application/vnd.openxmlformats'))
    assert erp.fetch_workbook(URL)==b'publisher bytes'
    monkeypatch.setattr(erp,'build_opener',lambda _:Opener('text/html'))
    with pytest.raises(ValueError):erp.fetch_workbook(URL)
    with pytest.raises(ValueError):erp.fetch_workbook('https://example.invalid/erp.xlsx')


def test_formula_without_cached_value_is_missing_not_computed():
    p=build(workbook(lambda r,d:r.__setitem__(8,'=1+1') if d==date(2024,9,1) else None))
    assert p['points'][192]['value'] is None
    assert assess_erp(p,NOW)['status']=='partial'

@pytest.mark.parametrize('name,body',[
    ('xl/externalLinks/externalLink1.xml',b'<x/>'),
    ('xl/embeddings/object.bin',b'x'),
    ('xl/worksheets/evil.xml',b'<!DOCTYPE x [<!ENTITY a "b">]><x/>'),
    ('xl/worksheets/evil.xml','<!DOCTYPE x [<!ENTITY a "b">]><x/>'.encode('utf-16-le')),
    ('xl/_rels/evil.rels',b'<Relationships><Relationship TargetMode="External" Target="https://example.invalid"/></Relationships>'),
    ('../escape.xml',b'<x/>'),
    ('xl/too-big.xml',b' '* (2*1024*1024+1)),
])
def test_bounded_archive_rejects_unapproved_zip_entries(name,body):
    from zipfile import ZipFile,ZIP_DEFLATED
    out=io.BytesIO(workbook())
    with ZipFile(out,'a',ZIP_DEFLATED) as z:z.writestr(name,body)
    with pytest.raises(ValueError):parse_workbook(out.getvalue(),NOW.date())

def test_archive_count_total_and_duplicate_limits():
    from zipfile import ZipFile,ZIP_DEFLATED
    for entries in [
        [(f'xl/extra{i}',b'x') for i in range(101)],
        [(f'xl/extra{i}',b'x'*(2*1024*1024)) for i in range(3)],
        [('xl/workbook.xml',b'<x/>')],
    ]:
        out=io.BytesIO(workbook())
        with ZipFile(out,'a',ZIP_DEFLATED) as z:
            for name,body in entries:z.writestr(name,body)
        with pytest.raises(ValueError):parse_workbook(out.getvalue(),NOW.date())


def test_erp_validation_and_missing_workbook_dependency_with_stdlib_only(tmp_path):
    import subprocess
    import sys
    from pathlib import Path
    path = tmp_path / 'source.xlsx'
    path.write_bytes(workbook())  # synthetic fixture, never real publisher bytes
    health = Path(__file__).resolve().parents[1] / 'scripts/check_health.py'
    program = '''
import importlib.util
import runpy
import sys
from datetime import date, datetime, timezone
from pathlib import Path
assert importlib.util.find_spec('openpyxl') is None
health = runpy.run_path(sys.argv[1])
from implied_erp import build_erp, validate_erp, assess_erp, FIRST, MODEL_FIRST
now = datetime(2026, 12, 16, tzinfo=timezone.utc)
offline = build_erp(now, offline=True)
assert health['validate_erp'](offline, now, now.isoformat())
assert health['assess_erp'](offline, now)['status'] == 'unavailable'
raw = Path(sys.argv[2]).read_bytes()
p = build_erp(now, get=lambda _: raw, clock=lambda: now)
assert p['error'] == 'ERP workbook download or schema could not be verified.'
assert p['points'] == [] and p['retrieved'] is None and p['source_sha256'] is None
assert validate_erp(p, now, now.isoformat())
assert assess_erp(p, now)['status'] == 'unavailable'
# An already exported valid JSON payload can be checked independently without
# importing the workbook decoder. Values are synthetic only.
points = []
d = FIRST
while d <= date(2026,12,1):
    points.append(dict(date=d.isoformat(), value=4.62 if d >= MODEL_FIRST else None))
    d = date(d.year+(d.month==12), d.month%12+1, 1)
p.update(points=points, retrieved=now.isoformat(), source_sha256='a'*64, error=None)
assert health['validate_erp'](p, now, now.isoformat())
assert health['assess_erp'](p, now)['status'] == 'within_window'
assert 'openpyxl' not in sys.modules
'''
    result = subprocess.run([sys.executable, '-I', '-S', '-c', program, str(health), str(path)],
                            capture_output=True, text=True, timeout=15)
    assert result.returncode == 0, result.stderr


def test_invalid_file_exception_from_lazy_decoder_fails_closed(monkeypatch):
    import openpyxl
    from openpyxl.utils.exceptions import InvalidFileException
    raw = workbook()

    def invalid(*args, **kwargs):
        raise InvalidFileException('untrusted workbook details')

    monkeypatch.setattr(openpyxl, 'load_workbook', invalid)
    p = build(raw)
    assert p['error'] == 'ERP workbook download or schema could not be verified.'
    assert p['points'] == [] and p['retrieved'] is None and p['source_sha256'] is None
    assert validate_erp(p, NOW, NOW.isoformat())
    assert 'untrusted workbook details' not in repr(p)
