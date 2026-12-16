"""Best-effort, file-specific publisher evidence; never changes observation freshness.

Only explicitly labelled FHFA release-date rows and CFPB table publication footnotes
are accepted. Neither HTTP timestamps nor generic webpage update dates are dates
of publication. Missing/changed page markup fails closed to unknown.
"""
from __future__ import annotations

import calendar
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
import hashlib
from html.parser import HTMLParser
import re
from urllib.parse import urljoin

FHFA_PAGE = 'https://www.fhfa.gov/data/nmdb'
CFPB_PAGE = 'https://www.consumerfinance.gov/data-research/mortgage-performance-trends/download-the-data/'
MAX_PAGE_BYTES = 4 * 1024 * 1024
VOID = frozenset(('area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'))
MONTHS = {name: i for i,name in enumerate(calendar.month_name) if i}


@dataclass
class Node:
    tag: str
    attrs: dict = field(default_factory=dict)
    children: list = field(default_factory=list)
    parent: Node | None = None

    def walk(self):
        stack = list(reversed(self.children))
        while stack:
            child = stack.pop()
            if isinstance(child, Node):
                yield child
                stack.extend(reversed(child.children))

    def text(self):
        stack, text = list(reversed(self.children)), []
        while stack:
            child = stack.pop()
            if isinstance(child, Node):
                stack.extend(reversed(child.children))
            elif isinstance(child,str):
                text.append(child)
        return ' '.join(''.join(text).replace('\u200b','').split())


class Page(HTMLParser):
    def __init__(self, raw):
        if not isinstance(raw,bytes) or not raw or len(raw)>MAX_PAGE_BYTES:
            raise ValueError('Invalid publisher page size')
        super().__init__(convert_charrefs=True)
        self.root = Node('root')
        self.stack = [self.root]
        self.feed(raw.decode('utf-8'))
        self.close()

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        # Duplicate href attributes make an anchor ambiguous; do not select one.
        if tag == 'a' and sum(key == 'href' for key, _ in attrs) > 1:
            attributes.pop('href', None)
        n = Node(tag,attributes,parent=self.stack[-1])
        n.parent.children.append(n)
        if tag not in VOID:
            self.stack.append(n)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag,attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for i in range(len(self.stack)-1,0,-1):
            if self.stack[i].tag==tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def end_month(year, month):
    return date(year,month,calendar.monthrange(year,month)[1])


def table_rows(table):
    rows = [n for n in table.walk() if n.tag=='tr']
    # Ignore nested tables rather than associate their information ambiguously.
    if any(n.tag=='table' for n in table.walk()):
        return []
    return [[c for c in row.children if isinstance(c,Node) and c.tag in ('td','th')] for row in rows]


def links(node, page):
    result = []
    for n in node.walk():
        if n.tag == 'a' and n.attrs.get('href'):
            try:
                result.append(urljoin(page, n.attrs['href']))
            except ValueError:
                # One malformed URL must not invalidate another publisher row.
                continue
    return result


def _single(items):
    return items[0] if len(items)==1 else None


def fhfa_listing(page, file_url, today):
    matches = []
    for table in (n for n in page.root.walk() if n.tag=='table'):
        rows = table_rows(table)
        if not rows or len(rows[0])!=3 or rows[0][-1].text()!='Release Date':
            continue
        through = None
        for cells in rows[1:]:
            if len(cells)!=3:
                through = None
                continue
            heading = cells[0].text()
            q = re.fullmatch(r'Quarterly Data \(\d{4} Q[1-4] - (\d{4}) Q([1-4])\)',heading)
            if q:
                through = end_month(int(q[1]),int(q[2])*3)
            elif not links(cells[1],FHFA_PAGE):
                through = None
            if file_url not in links(cells[1],FHFA_PAGE):
                continue
            # The exact file must be in a quarterly section and the associated
            # third cell must contain an actual day-precision release date.
            day = re.fullmatch(r'(\d{1,2})/(\d{1,2})/(\d{4})',cells[2].text())
            published = None
            if day:
                try:
                    published = date(int(day[3]),int(day[1]),int(day[2]))
                except ValueError:
                    pass
            matches.append((published.isoformat(),'day',through.isoformat())
                           if published and through and through<=published<=today else None)
    return _single(matches)


def cfpb_listing(page, file_url, today):
    matches = []
    m = re.search(r'-thru-(\d{4})-(0[1-9]|1[0-2])\.csv$',file_url)
    if not m:
        return None
    through = end_month(int(m[1]),int(m[2]))
    for table in (n for n in page.root.walk() if n.tag=='table'):
        rows = table_rows(table)
        if not rows or len(rows[0])<2 or rows[0][1].text()!='States':
            continue
        matched_rows = [cells for cells in rows[1:] if len(cells)>=2 and file_url in links(cells[1],CFPB_PAGE)]
        if not matched_rows:
            continue
        # Publisher uses a paragraph directly following each table: do not
        # borrow a publication date from a different archive or the webpage.
        next_node = None
        siblings = table.parent.children
        for i,sibling in enumerate(siblings):
            if sibling is table:
                next_node = next((c for c in siblings[i+1:] if isinstance(c,Node) or str(c).strip()),None)
                break
        footnote = None
        if isinstance(next_node,Node) and next_node.tag=='p' and 'm-chart-footnote' in next_node.attrs.get('class','').split():
            footnote = re.fullmatch(r'Date published: ([A-Za-z]+) (\d{4})',next_node.text())
        result=None
        if footnote and footnote[1] in MONTHS and len(matched_rows)==1:
            year, month = int(footnote[2]), MONTHS[footnote[1]]
            if 1<=year<=9999 and (through.year,through.month)<=(year,month)<=(today.year,today.month):
                result=(f'{year:04d}-{month:02d}','month',through.isoformat())
        matches.append(result)
    return _single(matches)


def read_publisher_page(url, get, now, offline=False):
    """Independent bounded retrieval. Raw bytes are deliberately never exported."""
    state={'source_page':url,'page_sha256':None,'checked_at':None}
    if offline:
        return None,state,None
    raw=None
    try:
        raw=get(url)
        if not isinstance(raw,bytes) or not raw or len(raw)>MAX_PAGE_BYTES:
            return None,state,None
        state.update(page_sha256=hashlib.sha256(raw).hexdigest(),checked_at=now().isoformat())
        return Page(raw),state,raw
    except (ValueError, KeyError, UnicodeError, OSError, TypeError, OverflowError):
        return None,state,raw


def release_evidence(page, state, file_url, points, today):
    evidence={**state,'published':None,'precision':None,'reported_through':None,'coverage_status':'unknown'}
    if page is None:
        return evidence
    try:
        record = (fhfa_listing if state['source_page']==FHFA_PAGE else cfpb_listing)(page,file_url,today)
    except (ValueError, TypeError, AttributeError, OverflowError):
        record = None
    if record is None:
        return evidence
    evidence.update(zip(('published','precision','reported_through'),record))
    evidence['coverage_status'] = ('unverified_archive' if not points else
        'matched' if points[-1]['date']==evidence['reported_through'] else 'mismatch')
    return evidence


def validate_release_evidence(evidence, points, expected_page, captured, now):
    # Additive metadata: old artifacts without this field are still readable.
    if not isinstance(evidence, dict) or set(evidence)!={'source_page','page_sha256','checked_at','published','precision','reported_through','coverage_status'}:
        raise ValueError('Invalid publication evidence fields')
    if evidence['source_page']!=expected_page:
        raise ValueError('Untrusted publication page')
    digest, checked = evidence['page_sha256'], evidence['checked_at']
    if digest is None or checked is None:
        if digest is not None or checked is not None:
            raise ValueError('Incomplete publisher page provenance')
    else:
        if not isinstance(digest,str) or not re.fullmatch('[a-f0-9]{64}',digest):
            raise ValueError('Invalid publisher page digest')
        checked=datetime.fromisoformat(checked)
        if checked.tzinfo is None or checked<captured or checked>now+timedelta(minutes=5):
            raise ValueError('Invalid publication check timestamp')
    published, precision, through, status = (evidence[k] for k in ('published','precision','reported_through','coverage_status'))
    if status=='unknown':
        if any(v is not None for v in (published,precision,through)):
            raise ValueError('Unknown release cannot have confirmed dates')
        return
    if digest is None or checked is None or status not in ('matched','mismatch','unverified_archive'):
        raise ValueError('Unverified publication claims')
    if not isinstance(through,str):
        raise ValueError('Invalid official reference period')
    period=date.fromisoformat(through)
    if through!=period.isoformat() or period.day!=calendar.monthrange(period.year,period.month)[1] or period>captured.date():
        raise ValueError('Invalid official reference period')
    if expected_page==FHFA_PAGE:
        if precision!='day' or period.month%3 or not isinstance(published,str):
            raise ValueError('Invalid FHFA release precision')
        release=date.fromisoformat(published)
        if published!=release.isoformat() or not period<=release<=captured.date():
            raise ValueError('Invalid FHFA release date')
    else:
        if precision!='month' or not isinstance(published,str) or not re.fullmatch(r'\d{4}-(0[1-9]|1[0-2])',published):
            raise ValueError('Invalid CFPB release precision')
        release=date.fromisoformat(published+'-01')
        if not (period.year,period.month)<=(release.year,release.month)<=(captured.year,captured.month):
            raise ValueError('Invalid CFPB publication month')
    expected='unverified_archive' if not points else 'matched' if points[-1]['date']==through else 'mismatch'
    if status!=expected:
        raise ValueError('Publication coverage status inconsistent')
