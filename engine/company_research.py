"""Annual issuer fundamentals from SEC Company Facts, never vendor prices."""
from datetime import date, datetime
import hashlib
import json
import math
import os
import re
import time
from urllib.request import HTTPRedirectHandler, Request, build_opener
from http.client import HTTPException
from urllib.error import HTTPError, URLError

SOURCE = 'https://data.sec.gov/api/xbrl/companyfacts/'
# Fixed illustrative U.S. nonfinancial issuers, not a benchmark or a recommendation.
UNIVERSE = (
    ('AAPL', 320193), ('ABBV', 1551152), ('AMD', 2488), ('AMZN', 1018724),
    ('CAT', 18230), ('COST', 909832), ('CRM', 1108524), ('CSCO', 858877),
    ('HD', 354950), ('IBM', 51143), ('INTC', 50863), ('JNJ', 200406),
    ('KO', 21344), ('LOW', 60667), ('MCD', 63908), ('MRK', 310158),
    ('MSFT', 789019), ('NVDA', 1045810), ('ORCL', 1341439), ('PEP', 77476),
    ('PG', 80424), ('QCOM', 804328), ('TSLA', 1318605), ('TXN', 97476), ('WMT', 104169),
)
TAGS = {
    'operating_cash_flow': ('NetCashProvidedByUsedInOperatingActivities',),
    # Broader aggregate is preferred when present; it may include purchased
    # software and other intangible capital assets. Never add it to PPE or
    # relabel it as a PPE-only cash payment.
    'capital_expenditures': ('PaymentsToAcquireProductiveAssets', 'PaymentsToAcquirePropertyPlantAndEquipment'),
    'revenue': ('RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'),
    'net_income': ('NetIncomeLoss',),
    'diluted_shares': ('WeightedAverageNumberOfDilutedSharesOutstanding',),
}
UNIT = {field: 'shares' if field == 'diluted_shares' else 'USD' for field in TAGS}
ACCESSION = re.compile(r'\d{10}-\d{2}-\d{6}')
ANNUAL_OBSERVATIONS = 11  # 10-year growth needs both endpoints
MAX_AGE_DAYS = 460  # annual fiscal period age, not price or latest filing verification
SOURCE_BUDGET_SECONDS = 150  # measured live 25-company retrieval can exceed 120s
MAX_CONSECUTIVE_FAILURES = 3
SEC_CONTACT_UNCONFIGURED = 'SEC contact identity not configured; source not requested.'
UNAVAILABLE_ERRORS = (
    'Offline preview; source not requested.',
    'SEC data unavailable or not verified.',
    'SEC access limited; remaining issuer requests paused.',
    'SEC retrieval paused after consecutive source failures.',
    'SEC retrieval time budget reached; remaining issuer requests paused.',
    SEC_CONTACT_UNCONFIGURED,
)


def numeric(value):
    try:
        return type(value) in (int, float) and math.isfinite(value)
    except OverflowError:
        return False


def source_url(cik):
    return f'{SOURCE}CIK{cik:010d}.json'


def _date(value):
    """Company Facts dates are ISO calendar days (not timestamps or week dates)."""
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        raise ValueError('Invalid SEC date')
    return date.fromisoformat(value)


def period(start, end):
    # Support calendar and 52/53-week fiscal years, not transition stub periods.
    return 350 <= (_date(end) - _date(start)).days + 1 <= 380


def _facts(gaap, key, today):
    """Index annual facts by exact period and filing; preserve conflicting keys."""
    result = {}
    conflicts = set()
    selected_capex_tag = {}
    for tag in TAGS[key]:
        for row in gaap.get(tag, {}).get('units', {}).get(UNIT[key], []):
            try:
                start, end, filed, accession, val = (row[k] for k in ('start', 'end', 'filed', 'accn', 'val'))
                if (row.get('form') not in ('10-K', '10-K/A') or not period(start, end)
                        or not _date(end) <= _date(filed) <= today or not ACCESSION.fullmatch(accession)):
                    continue
            except (KeyError, TypeError, ValueError):
                continue
            identity = (start, end, filed, accession)
            if key == 'capital_expenditures':
                # The narrower PPE amount is not a conflicting value; it is a
                # distinct scope that might form part of the broader amount.
                # Do not select it as a fallback for a present but bad aggregate.
                selected = selected_capex_tag.setdefault(identity, tag)
                if selected != tag:
                    continue
            # A newer invalid/conflicting source fact is not permission to show
            # an older presentation as if it were the newest. Keep the key.
            if (not numeric(val) or (key == 'capital_expenditures' and val < 0)
                    or (key == 'diluted_shares' and val <= 0)):
                conflicts.add(identity)
                result.setdefault(identity, None)
                continue
            item = {'tag': tag, 'value': val}
            if identity in result and (result[identity] is None or result[identity]['value'] != val):
                conflicts.add(identity)
            else:
                result.setdefault(identity, item)
    return {k: None if k in conflicts else v for k, v in result.items()}

def parse_company(raw, ticker, cik, today):
    data = json.loads(raw)
    if (type(data.get('cik')) is not int or data['cik'] != cik
            or not isinstance(data.get('entityName'), str) or not data['entityName'].strip()):
        raise ValueError('Issuer identity mismatch')
    gaap = data['facts']['us-gaap']
    normalized = {key: _facts(gaap, key, today) for key in TAGS}
    # Never pair CFO from one filing with capex or optional facts from another.
    # Prefer the most recently filed presentation for each annual period, even
    # if it only contains an optional fact. A later amended filing may omit
    # CFO or capex; in that case FCF is unknown, not a stale number or zero.
    by_period = {}
    for identity in set().union(*normalized.values()):
        start, end, filed, accession = identity
        group = (start, end)
        candidates = by_period.setdefault(group, [])
        if not candidates or filed > candidates[0][2]:
            by_period[group] = [identity]
        elif filed == candidates[0][2]:
            candidates.append(identity)
    ends = {}
    for group, candidates in by_period.items():
        ends.setdefault(group[1], []).append(candidates)
    rows = []
    for end in sorted(ends)[-ANNUAL_OBSERVATIONS:]:
        identities = ends[end]
        # No arbitrary fiscal-period selection when the same end is tagged
        # with multiple plausible annual starts. Keep the company's status
        # explicit instead of selecting a stale or mismatched fiscal year.
        if len(identities) != 1:
            raise ValueError('Ambiguous annual fiscal-period starts')
        latest = sorted(identities[0])
        identity = latest[-1]
        start, end, filed, accession = identity
        if rows and start <= rows[-1]['end']:
            raise ValueError('Overlapping annual fiscal periods')
        facts = {k: v.get(identity) for k, v in normalized.items()}
        # Company Facts supplies filing dates but not intra-day filing times.
        # If two accessions on that day disagree, don't use the accession as
        # a proxy for timestamp. Suppress metrics rather than mix accessions.
        if len(latest) > 1 and any(
                facts != {k: v.get(other) for k, v in normalized.items()}
                for other in latest[:-1]):
            facts = dict.fromkeys(TAGS)
        cfo, capex = facts['operating_cash_flow'], facts['capital_expenditures']
        free_cash_flow = cfo['value'] - capex['value'] if cfo is not None and capex is not None else None
        if free_cash_flow is not None and not numeric(free_cash_flow):
            raise ValueError('Nonfinite calculated cash flow')
        rows.append({'start': start, 'end': end, 'filed': filed, 'accession': accession,
                     'facts': facts, 'free_cash_flow': free_cash_flow})
    return {'ticker': ticker, 'cik': cik, 'name': data['entityName'], 'source_url': source_url(cik),
            'source_sha256': hashlib.sha256(raw).hexdigest(), 'error': None, 'annual': rows}


class SourceDeadline(TimeoutError):
    """The dedicated SEC acquisition time budget is exhausted."""


class _RejectSECRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # urllib's default redirect handler copies the User-Agent. Refuse
        # before any redirected request can disclose the operator identity.
        fp.close()
        raise ValueError('Unexpected SEC redirect')


_SEC_OPENER = build_opener(_RejectSECRedirect())
urlopen = _SEC_OPENER.open


def declared_sec_agent():
    # SEC's published declared-bot example contains an organization name and
    # administrative contact email. Require that format before automated
    # acquisition; a public method URL is not an administrative contact.
    # This checks syntax only; a real, monitored contact must be supplied by
    # the owner. Never log or publish an operator identity.
    raw = os.environ.get('SEC_EDGAR_USER_AGENT', '')
    if len(raw) > 256 or any(not 32 <= ord(c) <= 126 for c in raw):
        return None
    agent = raw.strip()
    parts = agent.rsplit(' ', 1)
    if len(parts) != 2:
        return None
    organization, email = parts
    if not re.search(r'[A-Za-z]', organization) or '@' in organization:
        return None
    match = re.fullmatch(
        r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@"
        r"([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+)",
        email,
    )
    if not match:
        return None
    local, domain = email.rsplit('@', 1)
    domain = domain.lower()
    if (local.startswith('.') or local.endswith('.') or '..' in local
            or any(len(label) > 63 for label in domain.split('.'))
            or domain.rsplit('.', 1)[-1] in ('example', 'invalid', 'localhost', 'test')
            or any(domain == reserved or domain.endswith('.' + reserved)
                   for reserved in ('example.com', 'example.net', 'example.org'))):
        return None
    return agent


def get_company(cik, *, timeout=12, deadline=None):
    agent = declared_sec_agent()
    if agent is None:
        raise ValueError(SEC_CONTACT_UNCONFIGURED)
    request = Request(source_url(cik), headers={'User-Agent': agent, 'Accept': 'application/json'})
    with urlopen(request, timeout=timeout) as response:
        if response.geturl() != source_url(cik):
            raise ValueError('Unexpected SEC response URL')
        chunks, size = [], 0
        while True:
            if deadline is not None and time.monotonic() >= deadline:
                raise SourceDeadline('Company research source deadline')
            chunk = response.read(65_536)
            if not chunk:
                break
            size += len(chunk)
            if size > 25_000_000:
                raise ValueError('Unexpected SEC response size')
            chunks.append(chunk)
        return b''.join(chunks)


def build_company_research(now, offline=False, get=None, *, clock=time.monotonic):
    rows = []
    # An injected test getter is not a live acquisition. A real source must
    # not be contacted until the owner-supplied contact identity is eligible.
    paused = SEC_CONTACT_UNCONFIGURED if not offline and get is None and declared_sec_agent() is None else None
    failed = 0
    deadline = clock() + SOURCE_BUDGET_SECONDS
    for ticker, cik in UNIVERSE:
        if not offline and not paused and clock() >= deadline:
            paused = UNAVAILABLE_ERRORS[4]
        error = UNAVAILABLE_ERRORS[0] if offline else (paused or UNAVAILABLE_ERRORS[1])
        if not offline and not paused:
            try:
                remaining = deadline - clock()
                if remaining <= 0:
                    raise SourceDeadline('Company research source deadline')
                raw = get(cik) if get is not None else get_company(
                    cik, timeout=min(12, remaining), deadline=deadline)
                if clock() >= deadline:
                    raise SourceDeadline('Company research source deadline')
                rows.append(parse_company(raw, ticker, cik, now.date()))
                failed = 0
                continue
            except SourceDeadline:
                paused = error = UNAVAILABLE_ERRORS[4]
            except HTTPError as exc:
                if exc.code in (403, 429):
                    paused = error = UNAVAILABLE_ERRORS[2]  # never retry/switch hosts
            except (URLError, OSError, HTTPException, ValueError, KeyError, TypeError, AttributeError, OverflowError):
                pass
            finally:
                if get is None and not paused and clock() < deadline:
                    # A serial request every 250ms at most is below SEC's
                    # published 10 requests/s limit, even for tiny responses.
                    time.sleep(min(0.25, max(0, deadline - clock())))
            failed += 1
            if not paused and failed >= MAX_CONSECUTIVE_FAILURES:
                paused = UNAVAILABLE_ERRORS[3]
        rows.append({'ticker': ticker, 'cik': cik, 'name': None, 'source_url': source_url(cik),
                     'source_sha256': None, 'error': error, 'annual': []})
    return {'schema': 1, 'generated': now.isoformat(), 'source': SOURCE, 'companies': rows}


def validate_company_research(payload, generated):
    if set(payload) != {'schema', 'generated', 'source', 'companies'} or type(payload['schema']) is not int or payload['schema'] != 1 or payload['generated'] != generated or payload['source'] != SOURCE:
        raise ValueError('Company research release mismatch')
    generated_at = datetime.fromisoformat(generated)
    if generated_at.utcoffset() is None:
        raise ValueError('Unzoned company research release')
    today = generated_at.date()
    rows = payload['companies']
    if [(r['ticker'], r['cik']) for r in rows] != list(UNIVERSE):
        raise ValueError('Company universe mismatch')
    for r in rows:
        if set(r) != {'ticker','cik','name','source_url','source_sha256','error','annual'} or type(r['cik']) is not int or r['source_url'] != source_url(r['cik']) or not isinstance(r['annual'], list):
            raise ValueError('Company source mismatch')
        if r['error'] is not None:
            if r['error'] not in UNAVAILABLE_ERRORS or r['name'] is not None or r['annual'] or r['source_sha256'] is not None:
                raise ValueError('Invalid unavailable row')
            continue
        if not isinstance(r['name'], str) or not r['name'].strip() or not re.fullmatch(r'[a-f0-9]{64}', r['source_sha256'] or '') or len(r['annual']) > ANNUAL_OBSERVATIONS:
            raise ValueError('Invalid issuer evidence')
        previous = date.min
        for a in r['annual']:
            if set(a) != {'start','end','filed','accession','facts','free_cash_flow'} or not previous < _date(a['start']) <= _date(a['end']) <= _date(a['filed']) <= today or not period(a['start'], a['end']) or not ACCESSION.fullmatch(a['accession']):
                raise ValueError('Invalid annual period')
            previous = _date(a['end'])
            if set(a['facts']) != set(TAGS):
                raise ValueError('Annual fields mismatch')
            for key, f in a['facts'].items():
                if f is None:
                    continue
                if set(f) != {'tag','value'} or f['tag'] not in TAGS[key] or not numeric(f['value']) or (key == 'capital_expenditures' and f['value'] < 0) or (key == 'diluted_shares' and f['value'] <= 0):
                    raise ValueError('Invalid fact')
            cfo, capex = a['facts']['operating_cash_flow'], a['facts']['capital_expenditures']
            fcf = a['free_cash_flow']
            expected = cfo['value'] - capex['value'] if cfo is not None and capex is not None else None
            if (fcf is not None and not numeric(fcf)) or fcf != expected:
                raise ValueError('FCF identity mismatch')


def assess_companies(payload, now):
    unavailable, late, partial = [], [], []
    for r in payload['companies']:
        annual = r['annual']
        if not annual or annual[-1]['free_cash_flow'] is None:
            unavailable.append(r['ticker'])
        if annual and (now.date() - _date(annual[-1]['end'])).days > MAX_AGE_DAYS:
            late.append(r['ticker'])
        # Do not count old, discontinuous annual observations as a full
        # 10-year history. Near-contiguous 52/53-week rows are accepted.
        if (len(annual) < ANNUAL_OBSERVATIONS or any(a['free_cash_flow'] is None for a in annual)
                or len({a['facts']['capital_expenditures']['tag'] for a in annual
                        if a['facts']['capital_expenditures'] is not None}) > 1
                or any((_date(b['start']) - _date(a['end'])).days != 1
                       for a, b in zip(annual, annual[1:]))):
            partial.append(r['ticker'])
    return {'unavailable': unavailable, 'late': late, 'partial_history': partial}
