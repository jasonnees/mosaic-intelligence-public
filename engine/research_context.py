"""Public context panels. Source failures are explicit and never become watch signals."""
from __future__ import annotations

import calendar
import csv
from datetime import date, datetime, timezone, timedelta
import hashlib
import io
import math
import re
import time
import zlib
from zipfile import ZipFile, BadZipFile

from publication_evidence import read_publisher_page, release_evidence, validate_release_evidence


FHFA = 'https://www.fhfa.gov/data/nmdb'
FHFA_BASE = 'https://www.fhfa.gov/document/d/nmdb/'
FHFA_DICT = FHFA_BASE + 'nmdb-aggregate-statistics-data-dictionary-technical-notes-2026q1.pdf'
CFPB = 'https://www.consumerfinance.gov/data-research/mortgage-performance-trends/download-the-data/'
CFPB_BASE = 'https://files.consumerfinance.gov/data/mortgage-performance/downloads/'
MAX_DOWNLOAD = 32 * 1024 * 1024
MAX_UNZIP = 400 * 1024 * 1024

# id, label, unit, denominator, source series (count-weighted unless otherwise noted)
OUTSTANDING = {
    'arm_count_share': ('Outstanding ARM share', '%', 'Outstanding loan count', ('PCT_TERM_ARM_1_4', 'PCT_TERM_ARM_5PL'), 'VALUE1'),
    'arm_balance_share': ('Outstanding ARM balance share', '%', 'Unpaid principal balance', ('PCT_TERM_ARM_1_4', 'PCT_TERM_ARM_5PL'), 'VALUE2'),
    'arm_recent': ('ARM originated within four years', '%', 'Outstanding loan count', ('PCT_TERM_ARM_1_4',), 'VALUE1'),
    'arm_older': ('ARM originated more than four years ago', '%', 'Outstanding loan count', ('PCT_TERM_ARM_5PL',), 'VALUE1'),
    'coupon_under4': ('Origination coupon below 4%', '%', 'Outstanding loan count', ('PCT_INTRATE_LT_3', 'PCT_INTRATE_3_4'), 'VALUE1'),
    'outstanding_loans': ('Outstanding mortgages', 'thousands of loans', 'Estimated national loan count', ('TOT_LOANS',), 'VALUE1'),
}
ORIGINATIONS = {
    'arm_origination_share': ('ARM share of new originations', '%', 'New loan count', ('PCT_ARM',), 'VALUE1'),
    'refinance_share': ('Refinance share of new originations', '%', 'New loan count', ('PCT_REFI',), 'VALUE1'),
}
PERFORMANCE = {
    'fhfa_past_due_30_89': ('FHFA mortgages 30–89 days past due', '%', 'Active loans at quarter-end (FHFA stale-account rule)', ('P3089DL',), 'VALUE1'),
    'fhfa_past_due_90_plus': ('FHFA mortgages 90+ days past due', '%', 'Active loans at quarter-end (FHFA stale-account rule)', ('P90DL',), 'VALUE1'),
}
CFPB_METRICS = {
    'delinquency_30_89': ('Mortgages 30–89 days delinquent', '%', 'National closed-end first-lien mortgage sample', '30-89DaysLate'),
    'delinquency_90_plus': ('Mortgages 90+ days delinquent', '%', 'National closed-end first-lien mortgage sample', '90-plusDaysLate'),
}

FHFA_ARCHIVES = (
    ('nmdb-outstanding-mortgage-statistics-national-census-areas-quarterly', OUTSTANDING),
    ('nmdb-new-mortgage-statistics-national-census-areas-quarterly', ORIGINATIONS),
    ('nmdb-mortgage-performance-statistics-national-census-areas-quarterly', PERFORMANCE),
)


FHFA_ZIP_URLS = frozenset(FHFA_BASE + stem + '.zip' for stem, _ in FHFA_ARCHIVES)


def cfpb_archive_period(url, suffix):
    pattern = re.escape(CFPB_BASE + 'StateMortgagesPercent-' + suffix + '-thru-')
    match = re.fullmatch(pattern + r'([0-9]{4}-(?:0[1-9]|1[0-2]))\.csv', url)
    if match:
        try:
            return period_end(match[1], step=1)
        except ValueError:
            pass
    return None


def approved_source_url(url):
    if not isinstance(url, str):
        return False
    if url in (FHFA, CFPB, BIS_URL, BIS_BULK) or url in FHFA_ZIP_URLS:
        return True
    return any(cfpb_archive_period(url, spec[3]) is not None for spec in CFPB_METRICS.values())


class _FHFAResponseError(ValueError):
    """Only local categories and HTTP status codes may reach published diagnostics."""


class _BISUnavailable(ValueError):
    """Transient gateway failure on the primary series request."""


def fetch_bytes(url, limit=MAX_DOWNLOAD):
    # The scheduled health checker imports the pure validators without installing deps.
    import requests
    if not approved_source_url(url):
        raise ValueError('Unapproved research source URL')
    archive = url in FHFA_ZIP_URLS
    attempts = 2 if archive else 1
    for attempt in range(attempts):
        if attempt:
            time.sleep(2)
        with requests.get(url, timeout=(10, 40), stream=True, allow_redirects=False) as response:
            # Even a redirect between two same-schema files can change series identity.
            if response.url != url or response.history:
                if archive:
                    raise _FHFAResponseError('FHFA archive response identity could not be verified.')
                raise ValueError('Unverified research source response')
            status = response.status_code
            if status != 200:
                if (url == BIS_URL and status in (502, 503, 504)
                        and 'Retry-After' not in response.headers and 'Location' not in response.headers):
                    raise _BISUnavailable('BIS gateway unavailable')
                if not archive:
                    raise ValueError('Unverified research source response')
                # Close the response before waiting. Defer any server-directed
                # retry to a later refresh rather than guessing when to resume.
                if (attempt == 0 and status in (502, 503, 504)
                        and 'Retry-After' not in response.headers and 'Location' not in response.headers):
                    continue
                suffix = ' after one retry' if attempt else ''
                raise _FHFAResponseError(f'FHFA archive request returned HTTP {status:d}{suffix}.')
            result = bytearray()
            for data in response.iter_content(65536):
                result.extend(data)
                if len(result) > limit:
                    if archive:
                        raise _FHFAResponseError('FHFA archive exceeded the download size limit.')
                    raise ValueError('Source exceeds bounded download size')
            return bytes(result)


def period_end(period, *, step=None):
    """Decode a source period, optionally requiring its documented frequency."""
    q = re.fullmatch(r'(\d{4})-?Q([1-4])', period)
    m = re.fullmatch(r'(\d{4})-(0[1-9]|1[0-2])', period)
    if q and step in (None, 3):
        year, month = int(q[1]), int(q[2]) * 3
    elif m and step in (None, 1):
        year, month = int(m[1]), int(m[2])
    else:
        raise ValueError('Invalid source period')
    return date(year, month, calendar.monthrange(year, month)[1])


def numeric(value, unit):
    if value is None or str(value).strip() in ('', '.', 'NA', 'N/A', 'null', '*'):
        return None
    result = float(value)
    if not math.isfinite(result) or result < 0 or (unit == '%' and result > 100):
        raise ValueError('Invalid mortgage value')
    return result


def regular_points(values, step):
    # Do not silently discard a source observation on the wrong calendar grid.
    if step not in (1, 3) or any(
        d.month % step or d.day != calendar.monthrange(d.year, d.month)[1]
        for d in values
    ):
        raise ValueError('Invalid source observation grid')
    if not values:
        return []
    first, last = min(values), max(values)
    points = []
    year, month = first.year, first.month
    while (year, month) <= (last.year, last.month):
        d = date(year, month, calendar.monthrange(year, month)[1])
        points.append({'date': d.isoformat(), 'value': values.get(d)})
        year, month = year + (month + step - 1) // 12, (month + step - 1) % 12 + 1
    return points


def parse_fhfa(raw, expected_file, metrics, today):
    needed = {code for spec in metrics.values() for code in spec[3]}
    cells, periods = {}, set()
    with ZipFile(io.BytesIO(raw)) as archive:
        members = [i for i in archive.infolist() if not i.is_dir()]
        if len(members) != 1 or members[0].filename != expected_file or members[0].file_size > MAX_UNZIP:
            raise ValueError('Unexpected FHFA archive inventory')
        with archive.open(members[0]) as member:
            reader = csv.DictReader(io.TextIOWrapper(member, encoding='utf-8-sig', newline=''))
            required = {'SOURCE','FREQUENCY','GEOLEVEL','GEOID','GEONAME','MARKET','PERIOD','YEAR','QUARTER','MONTH','SUPPRESSED','SERIESID','VALUE1'}
            # Performance statistics publish count-weighted VALUE1 only.
            required.update(spec[4] for spec in metrics.values())
            if not required <= set(reader.fieldnames or []) or len(set(reader.fieldnames)) != len(reader.fieldnames):
                raise ValueError('FHFA schema mismatch')
            for row in reader:
                if (row['GEOLEVEL'], row['GEOID'], row['GEONAME'], row['MARKET']) != ('National','USA','United States','All Mortgages'):
                    continue
                if row['SERIESID'] not in needed:
                    continue
                d = period_end(row['PERIOD'], step=3)
                if row['SOURCE'] != 'NMDB' or row['FREQUENCY'] != 'Quarterly' or d > today or int(row['YEAR']) != d.year or int(row['MONTH']) != d.month or int(row['QUARTER']) != d.month // 3:
                    raise ValueError('Invalid FHFA reference period')
                key = (d, row['SERIESID'])
                if key in cells or row['SUPPRESSED'] not in ('0','1'):
                    raise ValueError('Duplicate or malformed FHFA observation')
                cells[key] = row if row['SUPPRESSED'] == '0' else {}
                periods.add(d)
    if not periods:
        raise ValueError('No national FHFA observations')
    result = {}
    for sid, (label, unit, denominator, codes, column) in metrics.items():
        points = {}
        for d in periods:
            pieces = [numeric(cells.get((d, c), {}).get(column), unit) for c in codes]
            value = round(sum(pieces), 8) if all(x is not None for x in pieces) else None
            if value is not None and unit == '%' and value > 100:
                raise ValueError('Invalid FHFA percentage sum')
            points[d] = value
        result[sid] = regular_points(points, 3)
    return result


def cfpb_urls(page):
    # The publisher's actual HTTPS download hrefs, not filenames in text,
    # comments, scripts, query strings or other URL hosts.
    if page is None:
        return {}
    hrefs = {n.attrs['href'] for n in page.root.walk() if n.tag == 'a' and n.attrs.get('href')}
    found = {}
    for key, (_, _, _, suffix) in CFPB_METRICS.items():
        dates = {}
        for href in hrefs:
            period = cfpb_archive_period(href, suffix)
            if period is not None:
                dates[period] = href
        # Each delinquency band is independently available. Do not erase the
        # other series if this link disappears or cannot be verified.
        if dates:
            found[key] = dates[max(dates)]
    return found


def parse_cfpb(raw, today):
    reader = csv.DictReader(io.StringIO(raw.decode('utf-8-sig')))
    if not {'RegionType','Name','FIPSCode'} <= set(reader.fieldnames or []) or len(set(reader.fieldnames)) != len(reader.fieldnames):
        raise ValueError('CFPB schema mismatch')
    national = [r for r in reader if (r['RegionType'], r['Name']) == ('National','United States')]
    if len(national) != 1:
        raise ValueError('CFPB national row missing or ambiguous')
    dates = {}
    for key, value in national[0].items():
        if key in ('RegionType','Name','FIPSCode'):
            continue
        d = period_end(key, step=1)
        if d > today:
            raise ValueError('Future CFPB reference period')
        dates[d] = numeric(value, '%')
    if not dates:
        raise ValueError('CFPB history empty')
    return regular_points(dates, 1)


def utc_now():
    return datetime.now(timezone.utc)


def make_metric(sid, spec, points, source, generated, budget, digest=None, error=None, url=None, retrieved_at=None):
    latest = next((p for p in reversed(points) if p['value'] is not None), None)
    age = (generated.date() - date.fromisoformat(latest['date'])).days if latest else None
    # A suppressed latest period is not silently substituted as current.
    status = 'unavailable' if error or not latest else 'late' if age > budget or points[-1]['value'] is None else 'current'
    return {'id':sid, 'name':spec[0], 'unit':spec[1], 'denominator':spec[2],
            'publisher':source, 'source_url':url, 'retrieved':retrieved_at.isoformat() if digest and retrieved_at else None,
            'publication_date':None, 'cadence':'Monthly' if source=='CFPB' else 'Quarterly',
            'revision_policy':'Latest published vintage may revise prior observations.',
            'reuse':'Published public aggregates; cite publisher.' if source!='Bank for International Settlements (BIS)' else 'BIS Statistics permitted-use terms: cite BIS; no endorsement.',
            'source_sha256':digest, 'freshness_budget_days':budget, 'status':status, 'latest_observation':latest['date'] if latest else None,
            'error':error, 'points':points}


def household_context(now, get=fetch_bytes, offline=False):
    metrics = []
    fhfa_page, fhfa_state, _ = read_publisher_page(FHFA, get, utc_now, offline)
    for stem, specs in FHFA_ARCHIVES:
        url = FHFA_BASE + stem + '.zip'
        digest, parsed, error, retrieved = None, {}, None, None
        try:
            if offline:
                raise ValueError('Offline preview')
            raw = get(url)
        except _FHFAResponseError as exc:
            error = str(exc)
        except (ValueError, KeyError, TypeError, OSError):
            error = 'Offline preview; source not requested.' if offline else 'FHFA archive download could not be verified.'
        else:
            try:
                parsed = parse_fhfa(raw, stem + '.csv', specs, now.date())
            except (BadZipFile, zlib.error, EOFError, RuntimeError, OSError):
                error = 'FHFA ZIP archive could not be read or verified.'
            except (ValueError, KeyError, TypeError, csv.Error):
                error = 'FHFA archive contents did not pass validation.'
            else:
                digest = hashlib.sha256(raw).hexdigest()
                retrieved = utc_now()
        for sid,spec in specs.items():
            metric=make_metric(sid,spec,parsed.get(sid,[]),'FHFA NMDB',now,210,digest,error,url,retrieved)
            metric['release_evidence']=release_evidence(fhfa_page,fhfa_state,url,metric['points'],now.date())
            metrics.append(metric)
    cfpb_page, cfpb_state, _ = read_publisher_page(CFPB, get, utc_now, offline)
    links = cfpb_urls(cfpb_page)
    for sid,spec in CFPB_METRICS.items():
        url = links.get(sid,CFPB)
        digest, points, error, retrieved = None, [], None, None
        try:
            if sid not in links:
                raise ValueError('No verified download link')
            raw = get(url)
            points = parse_cfpb(raw,now.date())
            if points[-1]['date'] != period_end(re.search(r'thru-(\d{4}-\d{2})',url)[1],step=1).isoformat():
                raise ValueError('CFPB filename/reference period mismatch')
            digest = hashlib.sha256(raw).hexdigest()
            retrieved = utc_now()
        except (ValueError, TypeError, KeyError, UnicodeError, OSError, csv.Error):
            # A rejected archive must never retain apparently usable observations.
            points=[]
            error = 'Offline preview; source not requested.' if offline else 'CFPB download or schema could not be verified.'
        metric=make_metric(sid,spec,points,'CFPB',now,180,digest,error,url,retrieved)
        metric['release_evidence']=release_evidence(cfpb_page,cfpb_state,url,metric['points'],now.date())
        metrics.append(metric)
    return {'schema':1,'generated':now.isoformat(),'metrics':metrics,
            'method':'National aggregate data only. ARM age bands do not reveal actual reset dates. Origination coupon is not current contract rate. No measured reset schedule or crisis probability is supplied.'}

def validate_context(payload, expected, now, generated):
    """Reject corrupt or inconsistent context; an honestly unavailable series is valid."""
    if payload.get('schema') != 1 or payload.get('generated') != generated or not isinstance(payload.get('metrics'), list):
        raise ValueError('Invalid context release')
    rows = payload['metrics']
    if len(rows) != len(expected) or {r['id'] for r in rows} != set(expected):
        raise ValueError('Context metric inventory mismatch')
    captured = datetime.fromisoformat(generated)
    if captured.tzinfo is None or captured > now + timedelta(minutes=5):
        raise ValueError('Context generation invalid')
    for metric in rows:
        spec = expected[metric['id']]
        if (metric['name'], metric['unit'], metric['denominator']) != tuple(spec[:3]):
            raise ValueError('Context metric definition mismatch')
        points = metric['points']
        dates = [date.fromisoformat(p['date']) for p in points]
        step = 1 if metric['id'] in CFPB_METRICS else 3
        if (
            dates != sorted(set(dates))
            or any(d.isoformat() != p['date'] or d > captured.date() or d.month % step
                   or d.day != calendar.monthrange(d.year, d.month)[1]
                   for p, d in zip(points, dates))
            or any((b.year - a.year) * 12 + b.month - a.month != step
                   for a, b in zip(dates, dates[1:]))
        ):
            raise ValueError('Context dates invalid or gaps not explicit')
        for point in points:
            value = point['value']
            if value is not None and (isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value) or value < 0 or (metric['unit']=='%' and value>100)):
                raise ValueError('Context value invalid')
        digest = metric.get('source_sha256')
        if digest and not re.fullmatch('[a-f0-9]{64}',digest):
            raise ValueError('Context digest invalid')
        latest = next((p for p in reversed(points) if p['value'] is not None),None)
        if metric['latest_observation'] != (latest['date'] if latest else None):
            raise ValueError('Context latest date mismatch')
        if digest:
            retrieved = datetime.fromisoformat(metric['retrieved'])
            if retrieved.tzinfo is None or retrieved < captured or retrieved > now + timedelta(minutes=5):
                raise ValueError('Context retrieval date invalid')
        elif metric.get('retrieved') is not None:
            raise ValueError('Unverified context has a retrieval time')
        if 'release_evidence' in metric:
            if metric['id'] in BIS_COUNTRIES:
                raise ValueError('Unqualified publication evidence for BIS series')
            validate_release_evidence(metric['release_evidence'],points,CFPB if metric['id'] in CFPB_METRICS else FHFA,captured,now)
        if points and not digest:
            raise ValueError('Context points lack source evidence')
        if metric['status'] not in ('unavailable','current','late'):
            raise ValueError('Context status invalid')
        # At release generation time (not viewing time) derive status, including suppressed last period.
        budget = metric['freshness_budget_days']
        if not isinstance(budget,int) or isinstance(budget,bool) or budget != (180 if metric['id'] in CFPB_METRICS else 210):
            raise ValueError('Context budget invalid')
        status = 'unavailable' if metric['error'] or not latest else 'late' if (captured.date()-date.fromisoformat(latest['date'])).days>budget or points[-1]['value'] is None else 'current'
        if status != metric['status'] or (metric['error'] and points):
            raise ValueError('Context status inconsistent')
    return True

HOUSEHOLD_V1_METRICS = {**OUTSTANDING,**ORIGINATIONS,**CFPB_METRICS}
HOUSEHOLD_METRICS = {**HOUSEHOLD_V1_METRICS,**PERFORMANCE}

# Nominal (not market) value, percentage of GDP; all sources; general government;
# break-adjusted core gross debt. Use a single explicit comparable definition.
# BIS developer terms require the current API version; v2 exact series qualified.
BIS_COUNTRIES = {'US':'United States','JP':'Japan','GB':'United Kingdom','DE':'Germany',
                 'FR':'France','CA':'Canada','CN':'China','AU':'Australia'}
BIS_URL = ('https://stats.bis.org/api/v2/data/dataflow/BIS/WS_TC/2.0/Q.'
           + '+'.join(BIS_COUNTRIES) + '.G.A.N.770.A?format=csv')
BIS_BULK = 'https://data.bis.org/static/bulk/WS_TC_sdmx-compact-2.1.zip'
BIS_SOURCE = 'https://data.bis.org/topics/TOTAL_CREDIT'
BIS_METRICS = {code:(name,'% of GDP','General government gross core debt / GDP') for code,name in BIS_COUNTRIES.items()}

def parse_bis(raw,today):
    reader=csv.DictReader(io.StringIO(raw.decode('utf-8-sig')))
    required={'FREQ','BORROWERS_CTY','TC_BORROWERS','TC_LENDERS','VALUATION','UNIT_TYPE','TC_ADJUST','UNIT_MULT','TIME_PERIOD','OBS_VALUE','OBS_STATUS','OBS_CONF'}
    if not required<=set(reader.fieldnames or []) or len(set(reader.fieldnames))!=len(reader.fieldnames):
        raise ValueError('BIS schema mismatch')
    rows={c:{} for c in BIS_COUNTRIES}
    for row in reader:
        code=row['BORROWERS_CTY']
        if code not in rows or tuple(row[k] for k in ('FREQ','TC_BORROWERS','TC_LENDERS','VALUATION','UNIT_TYPE','TC_ADJUST','UNIT_MULT'))!=('Q','G','A','N','770','A','0'):
            raise ValueError('BIS series definition mismatch')
        d=period_end(row['TIME_PERIOD'], step=3)
        if d>today or d in rows[code]:
            raise ValueError('BIS date invalid or duplicate')
        val=numeric(row['OBS_VALUE'],'% of GDP') if row['OBS_STATUS'] == 'A' and row['OBS_CONF']=='F' else None
        rows[code][d]=val
    if not any(rows.values()):
        raise ValueError('No BIS observations')
    return {code:regular_points(values,3) for code,values in rows.items()}

def parse_bis_bulk(raw, today):
    """Select the exact WS_TC 2.0 series from the BIS compact bulk file."""
    import xml.etree.ElementTree as ET
    with ZipFile(io.BytesIO(raw)) as archive:
        member = 'WS_TC_sdmx-compact-2.1.xml'
        if archive.namelist() != [member] or archive.getinfo(member).file_size > 32 * 1024 * 1024:
            raise ValueError('Unexpected BIS archive')
        xml = archive.read(member)
    if b'<!' in xml or b'\x00' in xml:
        raise ValueError('Unexpected XML declaration')
    columns = 'FREQ BORROWERS_CTY TC_BORROWERS TC_LENDERS VALUATION UNIT_TYPE TC_ADJUST UNIT_MULT'.split()
    fields = 'TIME_PERIOD OBS_VALUE OBS_STATUS OBS_CONF'.split()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(columns + fields)
    seen = set()
    message = '{http://www.sdmx.org/resources/sdmxml/schemas/v2_1/message}'
    specific = '{http://www.sdmx.org/resources/sdmxml/schemas/v2_1/data/structurespecific}'
    dataset = False
    try:
        for _, node in ET.iterparse(io.BytesIO(xml)):
            if node.tag == message+'DataSet':
                if dataset or node.get(specific+'structureRef') != 'BIS_WS_TC_2_0':
                    raise ValueError('BIS dataflow mismatch')
                dataset = True
            if node.tag != 'Series':
                continue
            code = node.get('BORROWERS_CTY')
            identity = [node.get(k) for k in columns]
            if code in BIS_COUNTRIES and identity[:7] == ['Q',code,'G','A','N','770','A']:
                if code in seen or node.get('UNIT_MEASURE') != '367' or not len(node):
                    raise ValueError('BIS unit or coverage mismatch')
                seen.add(code)
                for obs in node:
                    if obs.tag != 'Obs':
                        raise ValueError('Unexpected BIS observation')
                    writer.writerow(identity + [obs.get(k) for k in fields])
            node.clear()
    except ET.ParseError as error:
        raise ValueError('Invalid BIS XML') from error
    if not dataset or seen != set(BIS_COUNTRIES):
        raise ValueError('Incomplete BIS file')
    return parse_bis(output.getvalue().encode(), today)



def sovereign_context(now,get=fetch_bytes,offline=False):
    bulk=False
    data,digest,error,retrieved={},None,None,None
    try:
        if offline:
            raise ValueError('Offline')
        try:
            raw=get(BIS_URL)
        except _BISUnavailable:
            raw=get(BIS_BULK)
            data=parse_bis_bulk(raw,now.date())
            bulk=True
        else:
            data=parse_bis(raw,now.date())
        digest=hashlib.sha256(raw).hexdigest()
        retrieved=utc_now()
    except (ValueError,TypeError,KeyError,UnicodeError,OSError,csv.Error,BadZipFile,zlib.error,RuntimeError,EOFError):
        error='Offline preview; source not requested.' if offline else 'BIS download or definition could not be verified.'
    return {'schema':1,'generated':now.isoformat(),'metrics':[
        make_metric(code,spec,data.get(code,[]),'Bank for International Settlements (BIS)',now,210,digest,error,
                    f'https://data.bis.org/topics/TOTAL_CREDIT/BIS%2CWS_TC%2C2.0/Q.{code}.G.A.N.770.A',retrieved)
        for code,spec in BIS_METRICS.items()],
        'transport':('BIS compact bulk' if bulk else 'BIS API v2') if digest else None,
        'method':'BIS WS_TC 2.0: nominal-value, break-adjusted consolidated gross core debt of general government, percentage of GDP. Not an auction calendar, debt service forecast, or default probability. Country definitions and coverage can differ.'}
