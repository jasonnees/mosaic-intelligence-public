"""Damodaran's published monthly sustainable-payout ERP model output only."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
import hashlib
from http.client import HTTPException
import io
import math
import re
from urllib.request import HTTPRedirectHandler, Request, build_opener
from zipfile import BadZipFile, ZipFile

from xml.etree.ElementTree import ParseError, fromstring
from pathlib import PurePosixPath

URL = 'https://pages.stern.nyu.edu/~adamodar/pc/implprem/ERPbymonth.xlsx'
SOURCE = 'https://pages.stern.nyu.edu/~adamodar/New_Home_Page/home.htm'
RIGHTS = 'https://aswathdamodaran.blogspot.com/2026/01/data-update-1-for-2026-push-and-pull-of.html'
RULES = 'https://pages.stern.nyu.edu/adamodar/New_Home_Page/datahistory.html'
ATTRIBUTION = 'Aswath Damodaran, NYU Stern School of Business; published monthly implied equity risk premium estimates.'
REUSE = ('Author states in his January 9, 2026 data update that his data are public domain and permission is not needed; '
         'only his calculated sustainable-payout ERP values are published here, not the underlying vendor data or workbook.')
METHOD = ('S&P 500 implied equity risk premium from the author’s trailing-12-month sustainable-payout method. '
          'The estimate uses a discounted future cash-flow model incorporating dividends, buybacks, assumed growth '
          'and a Treasury risk-free rate. It is a model-implied excess required return, not an observed investment '
          'return, guaranteed premium, trading signal, or Mosaic return forecast. No alternative ERP methods are spliced.')
CADENCE = 'Monthly, start-of-month estimate; publication time not verified'
BUDGET = 40
METADATA = dict(source_url=SOURCE, download_url=URL, rights_url=RIGHTS, usage_url=RULES, attribution=ATTRIBUTION,
                reuse=REUSE, method=METHOD, cadence=CADENCE, unit='%', age_budget_days=BUDGET)
FIRST = date(2008, 9, 1)
MODEL_FIRST = date(2016, 1, 1)
SHEET = 'Historical ERP'
HEADERS = ('Start of month', 'S&P 500', 'T.Bond Rate', '$ Riskfree Rate', 'Ten-year average CF',
           'CF (Trailing 12 month)', 'Normalized CF', 'Expected growth rate', 'ERP (T12 m with sustainable payout)',
           'ERP (T12m)', 'ERP (T12m) with adj riskfree rate', 'ERP (Smoothed)', 'ERP (Normalized)',
           'ERP (Net Cash Yield)', 'ERP (Covid Adjusted)', 'Expected Return', 'Notes')
MAX_BYTES = 1024 * 1024
MONTHS = ('Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec')


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch_workbook(url):
    if url != URL:
        raise ValueError('Unapproved ERP source URL')
    req = Request(url, headers={'User-Agent': 'MosaicIncome research (https://mosaicincome.com)'})
    with build_opener(_NoRedirect()).open(req, timeout=30) as response:
        if response.status != 200 or response.geturl() != URL:
            raise ValueError('Unverified ERP source response')
        if response.headers.get_content_type() not in (
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream',
                'application/vnd.openxmlformats'):  # Exact observed NYU MIME (2026-12-16).
            raise ValueError('Unexpected ERP source format')
        raw = response.read(MAX_BYTES+1)
    if len(raw)>MAX_BYTES:
        raise ValueError('ERP source exceeds size limit')
    return raw


def _next(d):
    return date(d.year + (d.month == 12), d.month % 12 + 1, 1)


def _source_date(v):
    if isinstance(v, datetime) and v.tzinfo is None and v.hour == v.minute == v.second == v.microsecond == 0:
        d = v.date()
    elif isinstance(v, str) and (m := re.fullmatch(r'1-([A-Z][a-z]{2})-(\d{2})', v)) and m[1] in MONTHS:
        d = date(2000 + int(m[2]), MONTHS.index(m[1])+1, 1)
    else:
        raise ValueError('Unexpected ERP month date')
    if d.day != 1:
        raise ValueError('ERP month is not a start date')
    return d


def _source_value(v):
    if v is None:
        return None
    if type(v) in (int,float) and math.isfinite(v) and abs(v)<=1:
        n = Decimal(str(v))*100
    elif isinstance(v,str) and re.fullmatch(r'-?\d+(?:\.\d+)?%',v):
        n = Decimal(v[:-1])
    else:
        raise ValueError('Unexpected ERP model value')
    value = float(n)
    if not math.isfinite(value) or abs(value)>100:
        raise ValueError('ERP percentage out of range')
    return value


def _check_points(points, today):
    if not isinstance(points,list) or not points or len(points)>2000:
        raise ValueError('Invalid ERP history size')
    expected = FIRST
    for p in points:
        if not isinstance(p,dict) or set(p)!={'date','value'} or p['date']!=expected.isoformat() or expected>today:
            raise ValueError('ERP calendar gap, duplicate or future point')
        v=p['value']
        if v is not None and (expected<MODEL_FIRST or type(v) not in (int,float) or not math.isfinite(v) or abs(v)>100):
            raise ValueError('Invalid ERP model value')
        expected=_next(expected)
    if not any(p['value'] is not None for p in points):
        raise ValueError('No published ERP model values')
    return points


def parse_workbook(raw, today):
    if not isinstance(raw,bytes) or len(raw)>MAX_BYTES:
        raise ValueError('Invalid ERP workbook size')
    # Bound inflated XML and reject duplicate/encrypted/external-link members.
    with ZipFile(io.BytesIO(raw)) as z:
        infos=z.infolist()
        if (len(infos)>100 or sum(i.file_size for i in infos)>5*MAX_BYTES
                or len({i.filename for i in infos})!=len(infos)
                or any(i.flag_bits&1 or i.file_size>2*MAX_BYTES or '\\' in i.filename
                       or PurePosixPath(i.filename).is_absolute() or '..' in PurePosixPath(i.filename).parts
                       or i.filename.lower().startswith(('xl/externallinks/','xl/embeddings/'))
                       or i.filename.lower().endswith('vbaproject.bin') for i in infos)):
            raise ValueError('Unexpected ERP archive structure')
        # No XML declarations capable of expanding entities, no external workbook
        # relationships, and no network resolution by the read-only parser.
        for info in infos:
            if info.filename.lower().endswith(('.xml','.rels')):
                xml=z.read(info).decode('utf-8-sig')
                if '\x00' in xml or re.search(r'<!\s*(?:DOCTYPE|ENTITY)',xml,re.IGNORECASE):
                    raise ValueError('ERP XML entity declaration')
                if info.filename.lower().endswith('.rels') and any(
                        str(x.attrib.get('TargetMode','')).lower()=='external' for x in fromstring(xml).iter()):
                    raise ValueError('ERP external relationship')
    # The independent health workflow validates published JSON using only the
    # standard library. Workbook decoding is exclusive to live export.
    try:
        from openpyxl import load_workbook
        from openpyxl.utils.exceptions import InvalidFileException
    except ImportError as exc:
        raise ValueError('ERP workbook parser unavailable') from exc
    try:
        workbook=load_workbook(io.BytesIO(raw),read_only=True,data_only=True,keep_links=False)
        try:
            sheet=workbook[SHEET]
            if sheet.max_column!=len(HEADERS) or not 2<=sheet.max_row<=2001:
                raise ValueError('Unexpected ERP worksheet dimensions')
            rows=sheet.iter_rows(values_only=True)
            if tuple(next(rows))!=HEADERS:
                raise ValueError('Unexpected ERP worksheet schema')
            # Read only date + author's model calculation, never export other columns.
            points=[dict(date=_source_date(r[0]).isoformat(),value=_source_value(r[8])) for r in rows]
        finally:
            workbook.close()
    except InvalidFileException as exc:
        raise ValueError('Invalid ERP workbook') from exc
    return _check_points(points,today)


def build_erp(now,get=fetch_workbook,offline=False,clock=lambda:datetime.now(timezone.utc)):
    payload=dict(schema=1,generated=now.isoformat(),**METADATA,points=[],retrieved=None,source_sha256=None,error=None)
    try:
        if offline:
            raise ValueError('Offline preview')
        raw=get(URL)
        retrieved=clock()
        points=parse_workbook(raw,min(now.date(),retrieved.date()))
        payload.update(points=points,retrieved=retrieved.isoformat(),source_sha256=hashlib.sha256(raw).hexdigest())
    except (ValueError, KeyError, TypeError, OSError, HTTPException, OverflowError, BadZipFile, ParseError, InvalidOperation,
            AttributeError, IndexError, StopIteration, UnicodeError, RuntimeError):
        payload['error']='Offline preview; source not requested.' if offline else 'ERP workbook download or schema could not be verified.'
    return payload


def _stamp(v):
    if not isinstance(v,str):
        raise ValueError('Invalid ERP timestamp')
    t=datetime.fromisoformat(v.replace('Z','+00:00'))
    if t.tzinfo is None:
        raise ValueError('Unzoned ERP timestamp')
    return t


def validate_erp(payload,now,generated):
    fields={'schema','generated',*METADATA,'points','retrieved','source_sha256','error'}
    if (not isinstance(payload,dict) or set(payload)!=fields or type(payload.get('schema')) is not int
            or payload['schema']!=1 or payload['generated']!=generated
            or type(payload['age_budget_days']) is not int or any(payload[k]!=v for k,v in METADATA.items())):
        raise ValueError('ERP release or source metadata mismatch')
    start=_stamp(generated)
    if start>now+timedelta(minutes=2):
        raise ValueError('Future ERP release')
    if payload['error'] is not None:
        if (not isinstance(payload['error'],str) or not payload['error'].strip() or payload['points']!=[]
                or payload['retrieved'] is not None or payload['source_sha256'] is not None):
            raise ValueError('Inconsistent ERP source failure')
        return True
    retrieved=_stamp(payload['retrieved'])
    if retrieved<start or retrieved>now+timedelta(minutes=2):
        raise ValueError('Invalid ERP retrieval time')
    digest=payload['source_sha256']
    if not isinstance(digest,str) or not re.fullmatch(r'[0-9a-f]{64}',digest):
        raise ValueError('Unverified ERP source')
    _check_points(payload['points'],min(start.date(),retrieved.date(),now.date()))
    return True


def assess_erp(payload,now):
    points=payload['points']
    values=[p for p in points if p['value'] is not None]
    if not values:
        return dict(status='unavailable',latest=None,model_months=0,missing_model_months=0)
    latest=values[-1]['date']
    missing=sum(p['date']>=MODEL_FIRST.isoformat() and p['value'] is None for p in points)
    late=(now.date()-date.fromisoformat(latest)).days>BUDGET or now-_stamp(payload['generated'])>timedelta(hours=36)
    return dict(status='late' if late else 'partial' if missing else 'within_window',
                latest=latest,model_months=len(values),missing_model_months=missing)
