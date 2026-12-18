"""Synthetic source markup follows the publisher's dated table structure."""
from datetime import date, datetime, timezone
import hashlib

import pytest
from publication_evidence import (
    Page, FHFA_PAGE, CFPB_PAGE, fhfa_listing, cfpb_listing,
    read_publisher_page, release_evidence, validate_release_evidence,
)
from research_context import (
    FHFA_BASE, CFPB_BASE, household_context, validate_context, HOUSEHOLD_METRICS,
)

TODAY=date(2026,12,15)
NOW=datetime(2026,12,15,20,tzinfo=timezone.utc)
CHECK=datetime(2026,12,15,20,1,tzinfo=timezone.utc)
NEW_URL=FHFA_BASE+'nmdb-new-mortgage-statistics-national-census-areas-quarterly.zip'
OUT_URL=FHFA_BASE+'nmdb-outstanding-mortgage-statistics-national-census-areas-quarterly.zip'
CFPB_URL=CFPB_BASE+'StateMortgagesPercent-30-89DaysLate-thru-2026-03.csv'
CFPB_90=CFPB_BASE+'StateMortgagesPercent-90-plusDaysLate-thru-2026-03.csv'


def fhfa_page(url=NEW_URL, through='2025 Q4', publish='9/30/2026'):
    return f'''<p>Page last updated: December 15, 2026</p>
    <table><thead><tr><th>New Residential Mortgage Statistics</th><th>Format</th><th>Release Date</th></tr></thead>
    <tbody><tr><td><strong>Quarterly &#8203;Data (1998 Q1 - {through})</strong></td><td>&nbsp;</td><td>&nbsp;</td></tr>
    <tr><td>All Geographic Areas</td><td><a href="/other.zip">[CSV]</a></td><td>12/15/2026</td></tr>
    <tr><td>National, Census Regions, and Census Divisions</td><td><a href="{url}">[CSV]</a></td><td>{publish}</td></tr>
    </tbody></table>'''


def cfpb_page(url=CFPB_URL, other=CFPB_90, publication='November 2026'):
    return f'''<div class="block"><table><thead><tr><th>Metric</th><th>States</th></tr></thead>
    <tbody><tr><td>30–89</td><td><a href="{url}">CSV</a></td></tr>
    <tr><td>90+</td><td><a href="{other}">CSV</a></td></tr></tbody></table>
    <p class="m-chart-footnote">Date published: {publication}</p></div>'''


def test_fhfa_file_specific_day_and_period():
    page=Page(fhfa_page().encode())
    assert fhfa_listing(page,NEW_URL,TODAY)==('2026-09-30','day','2025-12-31')
    assert fhfa_listing(page,OUT_URL,TODAY) is None
    assert fhfa_listing(Page(fhfa_page(through='2026 Q4').encode()),NEW_URL,TODAY) is None
    assert fhfa_listing(Page(fhfa_page(publish='12/31/2026').encode()),NEW_URL,TODAY) is None
    assert fhfa_listing(Page((fhfa_page()+fhfa_page()).encode()),NEW_URL,TODAY) is None
    # A malformed or ambiguous sibling URL is not evidence against the valid link.
    malformed=fhfa_page().replace('<a href="/other.zip">', '<a href="https://[">invalid</a><a href="/other.zip">')
    assert fhfa_listing(Page(malformed.encode()),NEW_URL,TODAY)==('2026-09-30','day','2025-12-31')
    ambiguous=fhfa_page().replace(f'<a href="{NEW_URL}">', f'<a href="{NEW_URL}" href="/other.zip">')
    assert fhfa_listing(Page(ambiguous.encode()),NEW_URL,TODAY) is None


def test_cfpb_preserves_month_precision_and_scoped_footnote():
    page=Page((cfpb_page()+cfpb_page(url=CFPB_URL.replace('2026-03','2025-12'),other=CFPB_90.replace('2026-03','2025-12'),publication='August 2026')).encode())
    assert cfpb_listing(page,CFPB_URL,TODAY)==('2026-11','month','2026-03-31')
    assert cfpb_listing(page,CFPB_90,TODAY)==('2026-11','month','2026-03-31')
    assert cfpb_listing(Page(cfpb_page(publication='January 2027').encode()),CFPB_URL,TODAY) is None
    assert cfpb_listing(Page(cfpb_page(publication='November 5, 2026').encode()),CFPB_URL,TODAY) is None
    # A date from another document block is not attributed to this file.
    detached=cfpb_page().replace('<p class="m-chart-footnote">','</div><div><p class="m-chart-footnote">')
    assert cfpb_listing(Page(detached.encode()),CFPB_URL,TODAY) is None


def test_release_evidence_matches_reference_period_even_when_latest_value_suppressed():
    raw=fhfa_page().encode()
    page,state,_=read_publisher_page(FHFA_PAGE,lambda _:raw,lambda:CHECK)
    assert state['page_sha256']==hashlib.sha256(raw).hexdigest()
    points=[{'date':'2025-09-30','value':8},{'date':'2025-12-31','value':None}]
    evidence=release_evidence(page,state,NEW_URL,points,TODAY)
    assert evidence['coverage_status']=='matched'
    validate_release_evidence(evidence,points,FHFA_PAGE,NOW,CHECK)
    e=release_evidence(page,state,NEW_URL,points[:1],TODAY)
    assert e['coverage_status']=='mismatch'
    validate_release_evidence(e,points[:1],FHFA_PAGE,NOW,CHECK)
    e=release_evidence(page,state,NEW_URL,[],TODAY)
    assert e['coverage_status']=='unverified_archive'
    validate_release_evidence(e,[],FHFA_PAGE,NOW,CHECK)


def test_failed_page_or_wrong_markup_explicitly_unknown():
    def failed(_):
        raise OSError('fixture access failure')
    for get in (failed,lambda _:b'<p>Last updated: December 15, 2026</p>'):
        page,state,_=read_publisher_page(FHFA_PAGE,get,lambda:CHECK)
        evidence=release_evidence(page,state,NEW_URL,[],TODAY)
        assert evidence['coverage_status']=='unknown'
        assert evidence['published'] is None and evidence['reported_through'] is None
        validate_release_evidence(evidence,[],FHFA_PAGE,NOW,CHECK)


def test_malformed_evidence_cannot_claim_coverage():
    page,state,_=read_publisher_page(CFPB_PAGE,lambda _:cfpb_page().encode(),lambda:CHECK)
    points=[{'date':'2026-03-31','value':1.8}]
    evidence=release_evidence(page,state,CFPB_URL,points,TODAY)
    for change in ({'published':'2026-11-01'}, {'precision':'day'}, {'published':'2027-01'},
                   {'coverage_status':'mismatch'}, {'reported_through':'2026-06-30'},
                   {'source_page':'https://example.test'}, {'page_sha256':None},
                   {'checked_at':'2026-12-16T20:00:00+00:00'},
                   {'coverage_status':'unknown'}):
        with pytest.raises(ValueError):
            validate_release_evidence({**evidence,**change},points,CFPB_PAGE,NOW,CHECK)


def test_integration_retains_age_and_retrieval_when_listing_matches_or_is_unknown(monkeypatch):
    import research_context
    monkeypatch.setattr(research_context,'utc_now',lambda:CHECK)
    csv=b'RegionType,Name,FIPSCode,2026-03\nNational,United States,-----,1.8\n'
    def get(url):
        if url==CFPB_PAGE:
            return cfpb_page().encode()
        if url in (CFPB_URL,CFPB_90):
            return csv
        raise OSError('fixture source unavailable')
    payload=household_context(NOW,get=get)
    assert validate_context(payload,HOUSEHOLD_METRICS,CHECK,NOW.isoformat())
    metrics={m['id']:m for m in payload['metrics']}
    cfpb=metrics['delinquency_30_89']
    assert cfpb['status']=='late'
    assert cfpb['retrieved']==CHECK.isoformat()
    assert cfpb['release_evidence']['published']=='2026-11'
    assert cfpb['release_evidence']['coverage_status']=='matched'
    assert metrics['arm_origination_share']['status']=='unavailable'
    assert metrics['arm_origination_share']['release_evidence']['coverage_status']=='unknown'
    # Missing metadata must not turn a verified compatible archive into an
    # ingestion failure or artificially refresh its date.
    raw=cfpb_page().replace('m-chart-footnote','unrecognized-markup').encode()
    unknown=household_context(NOW,get=lambda u:raw if u==CFPB_PAGE else get(u))
    current=next(m for m in unknown['metrics'] if m['id']=='delinquency_30_89')
    assert current['status']=='late' and current['retrieved']==cfpb['retrieved']
    assert current['release_evidence']['coverage_status']=='unknown'
    assert validate_context(unknown,HOUSEHOLD_METRICS,CHECK,NOW.isoformat())
    # A filename/reference-period mismatch does not leave rejected points.
    wrong=household_context(NOW,get=lambda u:csv.replace(b'2026-03',b'2026-02') if u in (CFPB_URL,CFPB_90) else get(u))
    m=next(m for m in wrong['metrics'] if m['id']=='delinquency_30_89')
    assert m['status']=='unavailable' and m['points']==[]
    assert m['release_evidence']['coverage_status']=='unverified_archive'
    assert validate_context(wrong,HOUSEHOLD_METRICS,CHECK,NOW.isoformat())


@pytest.mark.parametrize('other_anchor', [
    '',
    '<a href="https://[">malformed</a>',
    '<a href="{invalid_url}">invalid month</a>',
    '<a href="{absent_url}" href="https://evil.example/">ambiguous</a>',
    '<a href="https://evil.example/?url={absent_url}">impostor</a>',
])
@pytest.mark.parametrize('surviving_sid,surviving_url,absent_sid,absent_url', [
    ('delinquency_30_89', CFPB_URL, 'delinquency_90_plus', CFPB_90),
    ('delinquency_90_plus', CFPB_90, 'delinquency_30_89', CFPB_URL),
])
def test_cfpb_partial_listing_retains_independent_old_observation(monkeypatch,other_anchor,
        surviving_sid,surviving_url,absent_sid,absent_url):
    import research_context
    monkeypatch.setattr(research_context,'utc_now',lambda:CHECK)
    other_anchor=other_anchor.format(
        absent_url=absent_url,invalid_url=absent_url.replace('2026-03','2026-13'))
    raw=cfpb_page().replace(f'<a href="{absent_url}">CSV</a>',other_anchor).encode()
    csv=b'RegionType,Name,FIPSCode,2026-03\nNational,United States,-----,1.8\n'
    requested=[]
    def get(url):
        requested.append(url)
        if url==CFPB_PAGE:
            return raw
        if url==surviving_url:
            return csv
        raise OSError('fixture source unavailable')
    payload=household_context(NOW,get=get)
    assert validate_context(payload,HOUSEHOLD_METRICS,CHECK,NOW.isoformat())
    metrics={m['id']:m for m in payload['metrics']}
    surviving=metrics[surviving_sid]
    assert surviving_url in requested and absent_url not in requested
    assert surviving['status']=='late' and surviving['latest_observation']=='2026-03-31'
    assert surviving['points']==[{'date':'2026-03-31','value':1.8}]
    assert surviving['source_url']==surviving_url
    assert surviving['source_sha256']==hashlib.sha256(csv).hexdigest()
    assert surviving['retrieved']==CHECK.isoformat()
    assert surviving['release_evidence']=={
        'source_page':CFPB_PAGE,'page_sha256':hashlib.sha256(raw).hexdigest(),
        'checked_at':CHECK.isoformat(),'published':'2026-11','precision':'month',
        'reported_through':'2026-03-31','coverage_status':'matched',
    }
    absent=metrics[absent_sid]
    assert absent['status']=='unavailable' and absent['points']==[]
    assert absent['latest_observation'] is None and absent['source_sha256'] is None
    assert absent['retrieved'] is None and absent['source_url']==CFPB_PAGE
    assert absent['release_evidence']['coverage_status']=='unknown'


def test_cfpb_conflicting_publication_metadata_does_not_refresh_observation(monkeypatch):
    import research_context
    monkeypatch.setattr(research_context,'utc_now',lambda:CHECK)
    raw=(cfpb_page()+cfpb_page(publication='October 2026')).encode()
    csv=b'RegionType,Name,FIPSCode,2026-03\nNational,United States,-----,1.8\n'
    def get(url):
        if url==CFPB_PAGE:return raw
        if url in (CFPB_URL,CFPB_90):return csv
        raise OSError('fixture unavailable')
    payload=household_context(NOW,get=get)
    assert validate_context(payload,HOUSEHOLD_METRICS,CHECK,NOW.isoformat())
    metrics={m['id']:m for m in payload['metrics']}
    for sid in ('delinquency_30_89','delinquency_90_plus'):
        m=metrics[sid]
        assert m['status']=='late' and m['latest_observation']=='2026-03-31'
        assert m['release_evidence']['coverage_status']=='unknown'
        assert m['release_evidence']['published'] is None
        assert m['source_sha256']==hashlib.sha256(csv).hexdigest()


def test_health_keeps_age_warning_and_surfaces_confirmed_period_mismatch():
    import json
    from test_health import health, NOW as HEALTH_NOW, bundle, gate
    from research_context import make_metric, CFPB_METRICS, sovereign_context

    files=bundle()
    manifest=json.loads(files['manifest.json'])
    catalog=json.loads(files['catalog.json'])
    catalog['research_context_schema']=2
    manifest['research_context_schema']=2
    files['catalog.json']=json.dumps(catalog).encode()
    manifest['files']['catalog.json']=hashlib.sha256(files['catalog.json']).hexdigest()
    files['global-sovereign.json']=json.dumps(sovereign_context(HEALTH_NOW,offline=True)).encode()
    manifest['files']['global-sovereign.json']=hashlib.sha256(files['global-sovereign.json']).hexdigest()
    metrics=[]
    for sid,spec in HOUSEHOLD_METRICS.items():
        cfpb=sid in CFPB_METRICS
        metric=make_metric(sid,spec,[{'date':'2026-06-30','value':4}],'CFPB' if cfpb else 'FHFA NMDB',
                           HEALTH_NOW,180 if cfpb else 210,'a'*64,None,
                           CFPB_PAGE if cfpb else NEW_URL,HEALTH_NOW)
        metrics.append(metric)
    target=next(m for m in metrics if m['id']=='arm_origination_share')
    evidence={'source_page':FHFA_PAGE,'page_sha256':'b'*64,'checked_at':HEALTH_NOW.isoformat(),
              'published':'2026-11-01','precision':'day','reported_through':'2026-09-30',
              'coverage_status':'mismatch'}
    target['release_evidence']=evidence

    def report():
        payload={'schema':1,'generated':HEALTH_NOW.isoformat(),'metrics':metrics}
        files['household-stress.json']=json.dumps(payload).encode()
        manifest['files']['household-stress.json']=hashlib.sha256(files['household-stress.json']).hexdigest()
        files['manifest.json']=json.dumps(manifest).encode()
        r=health.Report(HEALTH_NOW)
        health.inspect_bundle(r,'test',files.__getitem__)
        assert gate(r,'.context.household-stress')['status']=='PASS'
        return gate(r,'.context_freshness.household-stress')

    g=report()
    assert g['status']=='WARN' and g['alert']
    assert g['details']['noncurrent']==[]
    assert g['details']['publication'][0]['coverage_status']=='mismatch'
    target['points']= [{'date':'2025-12-31','value':4}]
    target['latest_observation']='2025-12-31'
    target['status']='late'
    target['release_evidence']={**evidence,'reported_through':'2025-12-31','coverage_status':'matched'}
    g=report()
    assert g['status']=='WARN' and not g['alert']
    assert g['details']['publication'][0]['coverage_status']=='matched'
    assert g['details']['noncurrent'][0]['status']=='late'
    assert 'match publisher coverage' in g['claim']
    target['points'].append({'date':'2026-03-31','value':None})
    target['release_evidence']['reported_through']='2026-03-31'
    g=report()
    assert g['status']=='WARN'
    assert 'match publisher coverage' not in g['claim']
