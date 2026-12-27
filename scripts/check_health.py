"""Deterministic data and deployment checks. No credentials or source APIs needed."""
from __future__ import annotations

import argparse
import calendar
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime, format_datetime
import hashlib
import http.client
import json
import math
import socket
import ssl
import statistics
from pathlib import Path, PurePosixPath
import re
import sys
import time
from urllib.parse import urlparse
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'engine'))
from boomer_cycle import SOURCE as DFA_SOURCE, FIELDS as DFA_FIELDS, GROUPS as DFA_GROUPS
from ecb_calendar import assess_publication, FRANKFURT, is_target_day
from macro_sources import (SOURCE_REGISTRY, assess_domain_health, PORTWATCH_IDS,
                           PORTWATCH_LAYER, PORTWATCH_HOLD_REASON, PORTWATCH_RIGHTS_POLICY,
                           PORTWATCH_LABELS, PORTWATCH_WATCH_RULE)
from research_context import validate_context, HOUSEHOLD_METRICS, HOUSEHOLD_V1_METRICS, BIS_METRICS
from treasury_curve import validate_curve_context, assess_curve_context, SPECS
from corporate_valuation import validate_valuation
from company_research import validate_company_research, assess_companies
from global_company import validate_global_company, assess_global_companies
from reading_archive import validate_archive
from wdi_equity_size import validate_size_context, assess_size
from commodity_inventory import validate_inventory, assess_inventory
from real_dollar_index import validate_real_dollar, assess_real_dollar
from release_paths import release_companions, release_id_for
from twse_valuation import validate_twse, assess_twse
from implied_erp import validate_erp, assess_erp
from source_rights import WITHHELD_IDS, withheld_row, withheld_series, unmanifested_held_histories
from nyfed_reference_rights import REFERENCE_RATE_IDS, reference_rate_rights, history_reference_rights_errors
from market_history_rights import marker_valid as market_hold_marker_valid, publication_valid as market_hold_valid, unmanifested_market_paths, MARKET_FILE
EXPECTED_FEEDS = 77
MIN_LIVE_FEEDS = 65
MAX_SNAPSHOT_HOURS = 36
MAX_FETCH_BYTES = 25 * 1024 * 1024
MAX_INTEGRITY_DIAGNOSTICS = 20


def integrity_read_diagnostic(error):
    """Classify a failed read with bounded types only, never exception text.

    The first read still fails integrity. This metadata neither retries the
    read nor certifies bytes received during a subsequent consistency check.
    """
    try:
        # HTTPError is also a URLError: check it before unwrapping the latter.
        if isinstance(error, HTTPError):
            code = error.code
            return {'failure_kind': 'http_error', **(
                {'http_status': code} if type(code) is int and 100 <= code <= 599 else {})}
        wrapped = isinstance(error, URLError)
        cause = error.reason if wrapped else error
        for kind, types in (
            ('tls', (ssl.SSLError,)),
            ('timeout', (TimeoutError,)),
            ('dns', (socket.gaierror,)),
            ('incomplete_read', (http.client.IncompleteRead,)),
            ('connection', (ConnectionError, http.client.RemoteDisconnected)),
            ('protocol', (http.client.HTTPException,)),
            ('validation', (ValueError,)),
            ('io', (OSError,)),
        ):
            if isinstance(cause, types):
                return {'failure_kind': kind}
        return {'failure_kind': 'transport' if wrapped else 'unknown'}
    except Exception:
        # A diagnostic accessor itself must not affect the integrity result.
        return {'failure_kind': 'unknown'}


def timestamp(value):
    if not isinstance(value, str):
        raise ValueError('Timestamp missing')
    parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


class Report:
    def __init__(self, now=None):
        self.now = now or datetime.now(timezone.utc)
        self.gates = []

    def add(self, gate_id, status, claim, details=None, alert=None):
        assert status in {'PASS', 'WARN', 'FAIL'}
        self.gates.append({'id': gate_id, 'status': status, 'claim': claim,
                           'details': details or {},
                           'alert': status != 'PASS' if alert is None else alert})

    def payload(self):
        statuses = [gate['status'] for gate in self.gates]
        status = 'FAIL' if 'FAIL' in statuses else 'WARN' if 'WARN' in statuses else 'PASS'
        return {'schema': 1, 'checked_at': self.now.isoformat(), 'status': status,
                'alert_required': any(g['alert'] and g['status'] != 'PASS' for g in self.gates),
                'counts': {s: statuses.count(s) for s in ['PASS', 'WARN', 'FAIL']},
                'gates': self.gates}


def check_generations(report, scope, raw):
    """An optional, manifest-verified source can fail even if its file is intact."""
    latest = None
    try:
        data = json.loads(raw)
        points = data['points']
        groups = data['generations']
        if (data['status'] != 'available' or data['schema'] != 1 or data['source'] != DFA_SOURCE
                or not re.fullmatch('[a-f0-9]{64}', data['sha256'])
                or len(points) < 80 or len(groups) != len(points)):
            raise ValueError
        retrieved = timestamp(data['retrieved'])
        if retrieved > report.now + timedelta(minutes=5):
            raise ValueError
        for i, (point, row) in enumerate(zip(points, groups)):
            year, q = divmod(1989 * 4 + 2 + i, 4)
            if any(item['year'] != year or item['quarter'] != q + 1 for item in (point, row)):
                raise ValueError
            for field in DFA_FIELDS:
                values = [row[group][field] for group in set(DFA_GROUPS.values())]
                if (any(type(v) not in (int, float) or not -100 <= v <= 200 for v in values)
                        or abs(sum(values) - 100) > .5 or point[field] != row['boomer'][field]
                        or not 0 <= point[field] <= 100):
                    raise ValueError
        index = year * 4 + q
        if index > retrieved.year * 4 + (retrieved.month - 1) // 3:
            raise ValueError
        latest = f'{year} Q{q+1}'
        current = report.now.year * 4 + (report.now.month - 1) // 3 - index <= 2
    except (KeyError, TypeError, ValueError, AttributeError, OverflowError):
        current = False
    report.add(scope + '.context_freshness.boomer-source', 'PASS' if current else 'WARN',
               'Federal Reserve generation shares verified' if current else
               'Federal Reserve generation shares unavailable, incomplete or older than two quarters',
               {'latest_observation': latest})


def check_snapshot(report, scope, payload):
    try:
        generated, expires = timestamp(payload['generated']), timestamp(payload['expires'])
        age = (report.now - generated).total_seconds() / 3600
        invalid = generated > report.now + timedelta(minutes=5) or expires <= generated
        invalid = invalid or expires > generated + timedelta(hours=MAX_SNAPSHOT_HOURS, minutes=1)
        expired = report.now > expires or age > MAX_SNAPSHOT_HOURS
        status = 'FAIL' if invalid or expired else 'WARN' if age > 26 else 'PASS'
        report.add(scope + '.snapshot', status, 'Snapshot is valid and no older than 36 hours',
                   {'generated': generated.isoformat(), 'expires': expires.isoformat(),
                    'age_hours': round(age, 2), 'invalid_timing': invalid, 'expired': expired})
    except (KeyError, ValueError, TypeError):
        report.add(scope + '.snapshot', 'FAIL', 'Snapshot has valid generation and expiry timestamps')


def check_catalog(report, scope, catalog):
    check_snapshot(report, scope, catalog)
    if 'reading_archive' in catalog:
        try:
            archive = validate_archive(catalog['reading_archive'], catalog['generated'])
            valid = catalog.get('mode') == 'scheduled' and all(
                timestamp(r['retrieved']) <= report.now + timedelta(minutes=5) for r in archive.values())
        except (ValueError, TypeError, KeyError, OverflowError):
            valid = False
        report.add(scope + '.reading_archive', 'PASS' if valid else 'FAIL',
                   'Historical context contains only qualified readings with dated evidence')
    indicators = catalog.get('indicators')
    if not isinstance(indicators, list) or any(not isinstance(i, dict) for i in indicators):
        report.add(scope + '.catalog', 'FAIL', 'Catalog contains indicator objects')
        return []
    ids = [i.get('series_id') for i in indicators]
    valid_ids = all(isinstance(s, str) and re.fullmatch(r'[A-Za-z0-9._-]+', s) for s in ids)
    complete = valid_ids and len(ids) == EXPECTED_FEEDS and len(set(ids)) == EXPECTED_FEEDS
    report.add(scope + '.catalog', 'PASS' if complete else 'FAIL', 'Catalog contains 77 unique series',
               {'actual': len(ids), 'expected': EXPECTED_FEEDS})
    live = sum(i.get('live_ok') is True for i in indicators)
    unavailable = [i.get('series_id') for i in indicators if i.get('live_ok') is not True]
    # Rights holds do not reduce the inventory or count toward successful feeds.
    # Old catalogs publishing these rows are invalid, even with valid hashes.
    withheld = {i['series_id']: i for i in indicators if isinstance(i.get('series_id'), str) and i['series_id'] in WITHHELD_IDS}
    valid_holds = {sid for sid, item in withheld.items()
                   if item == withheld_row(sid, catalog.get('generated'))}
    failed = [sid for sid in unavailable if sid not in valid_holds]
    report.add(scope + '.feeds', 'FAIL' if live < MIN_LIVE_FEEDS else 'WARN' if live < EXPECTED_FEEDS else 'PASS',
               f'{live} feeds succeeded, {len(valid_holds)} source-only series, {len(failed)} other retrieval gaps',
               {'live': live, 'minimum': MIN_LIVE_FEEDS, 'unavailable': unavailable,
                'source_only': sorted(valid_holds), 'retrieval_gaps': failed})
    report.add(scope + '.publication_rights.catalog',
               'PASS' if valid_holds == WITHHELD_IDS else 'FAIL',
               'Rights-held sources have only reviewed metadata and explicitly unavailable values',
               {'series': sorted(WITHHELD_IDS), 'invalid_holds': sorted(WITHHELD_IDS-valid_holds)})
    reference_rows = {i['series_id']: i for i in indicators if isinstance(i.get('series_id'), str) and i['series_id'] in REFERENCE_RATE_IDS}
    missing_notices = sorted(sid for sid in REFERENCE_RATE_IDS
                             if reference_rows.get(sid, {}).get('reference_rate_rights') != reference_rate_rights(sid)
                             or reference_rows.get(sid, {}).get('source_url') != 'https://fred.stlouisfed.org/series/' + sid)
    report.add(scope + '.reference_rate_rights.catalog', 'FAIL' if missing_notices else 'PASS',
               'SOFR and DFF catalog rows contain exact New York Fed notices and source lineage',
               {'invalid_series': missing_notices})
    stale, missing, invalid, known, bad_retrieval, inconsistent = [], [], [], [], [], []
    for item in indicators:
        sid = item.get('series_id', 'unknown')
        observation = item.get('observation', {})
        if not isinstance(observation, dict):
            invalid.append(sid)
            continue
        status = observation.get('status')
        if observation.get('known_limitation'):
            known.append({'series': sid, 'reason': observation['known_limitation']})
        try:
            # A verified policy hold must have a checked-at timestamp for this
            # exact generation and no publisher retrieval; other feeds retain
            # the same retrieval-time gate and deadline.
            retrieved = timestamp(item['rights_policy']['checked_at'] if isinstance(sid, str) and sid in valid_holds
                                  else item.get('retrieved'))
            if retrieved > report.now + timedelta(minutes=5) or report.now - retrieved > timedelta(hours=36):
                bad_retrieval.append(sid)
        except (ValueError, TypeError):
            bad_retrieval.append(sid)
        observed = observation.get('observed_at')
        try:
            if not observed:
                raise ValueError('Missing observation date')
            reference = timestamp(observed)
            if reference.date() > report.now.date() or status == 'invalid':
                invalid.append(sid)
                continue
            timing = item.get('timing') or {}
            if timing.get('deadline'):
                overdue = report.now.date() > timestamp(timing['deadline']).date()
            else:
                budget = item.get('max_age_days')
                if not number(budget) or budget <= 0:
                    raise ValueError('Invalid freshness budget')
                overdue = (report.now.date() - reference.date()).days > budget
            if overdue or status == 'stale':
                stale.append({'series': sid, 'observed_at': observed,
                              'deadline': timing.get('deadline'), 'age_budget_days': item.get('max_age_days')})
            elif status not in {'fresh', 'insufficient history'}:
                missing.append(sid)
            elif status == 'insufficient history' and not observation.get('known_limitation'):
                missing.append(sid)
            if status == 'fresh' and not number(observation.get('value')):
                inconsistent.append(sid)
            if (overdue or status != 'fresh' or item.get('live_ok') is not True) and observation.get('watch') in {'Watch', 'Not triggered'}:
                inconsistent.append(sid)
        except (ValueError, TypeError, OverflowError):
            missing.append(sid)
    report.add(scope + '.staleness', 'FAIL' if len(stale) > 15 else 'WARN' if stale else 'PASS',
               'Reference observations satisfy their individual publication or age budgets',
               {'stale_count': len(stale), 'series': stale})
    report.add(scope + '.availability', 'FAIL' if len(missing) > 15 else 'WARN' if missing else 'PASS',
               f'{len(set(missing)-valid_holds)} observation gaps beyond source-only series',
               {'unavailable_count': len(missing), 'series': sorted(set(missing)),
                'observation_gaps': sorted(set(missing)-valid_holds)})
    report.add(scope + '.known_gaps', 'WARN' if known else 'PASS',
               'Documented comparison gaps remain explicit and separate from feed failures',
               {'known_gaps': known}, alert=False)
    report.add(scope + '.retrieval', 'FAIL' if bad_retrieval else 'PASS',
               'Each feed has a valid retrieval or verified rights-hold timestamp within 36 hours', {'series': bad_retrieval})
    report.add(scope + '.validity', 'FAIL' if invalid or inconsistent else 'PASS',
               'Future observations and invalid watch assessments are absent',
               {'future_or_invalid': invalid, 'inconsistent': sorted(set(inconsistent))})
    return ids if valid_ids else []


def check_macro(report, scope, macro):
    check_snapshot(report, scope, macro)
    for key, budget, rows_key in [('cpi', 100, 'indexes'), ('gdp', 210, 'points')]:
        data = macro.get(key, {})
        rows = data.get(rows_key, []) if isinstance(data, dict) else []
        if not rows or not isinstance(rows, list) or any(not isinstance(r, dict) for r in rows):
            report.add(f'{scope}.{key}.coverage', 'FAIL', f'{key.upper()} observations are populated')
            continue
        try:
            latest = max(rows, key=lambda r: timestamp(r['date']))
            reference = timestamp(latest['date'])
            age = (report.now.date() - reference.date()).days
            report.add(f'{scope}.{key}.freshness', 'FAIL' if age < 0 else 'WARN' if age > budget else 'PASS',
                       f'{key.upper()} reference period is no older than {budget} days',
                       {'latest_period': latest['date'], 'age_days': age, 'budget_days': budget})
            retrieved = timestamp(data.get('retrieved'))
            valid_retrieval = -300 <= (report.now - retrieved).total_seconds() <= MAX_SNAPSHOT_HOURS * 3600
            report.add(f'{scope}.{key}.retrieval', 'PASS' if valid_retrieval else 'FAIL',
                       f'{key.upper()} retrieval is valid and no older than 36 hours')
        except (KeyError, ValueError, TypeError):
            report.add(f'{scope}.{key}.freshness', 'FAIL', f'{key.upper()} reference and retrieval timestamps are valid')
            continue
        required = list({**data.get('groups', {}), **data.get('detail', {})}) if key == 'cpi' else ['1', *data.get('stack', {})]
        if not required:
            report.add(f'{scope}.{key}.components', 'FAIL', 'Required macro component definitions are populated')
            continue
        missing = [column for column in required if not number(latest.get(column))]
        report.add(f'{scope}.{key}.components', 'WARN' if missing else 'PASS',
                   f'{key.upper()} latest common reference period includes required components',
                   {'period': latest['date'], 'missing': missing, 'expected_columns': required})
        errors = data.get('errors', [])
        report.add(f'{scope}.{key}.sources', 'WARN' if errors else 'PASS',
                   f'{key.upper()} source fetch completed without errors', {'error_count': len(errors)})
        if key == 'cpi':
            weights = data.get('weights', {})
            weight_year = reference.year - 1
            available = str(weight_year) in weights or weight_year in weights
            report.add(f'{scope}.cpi.weights', 'PASS' if available else 'WARN',
                       'A dated CPI basket covers the latest source period',
                       {'required_december_year': weight_year, 'available_years': sorted(map(str, weights))})
            for months in ['1', '12']:
                effects = data.get('periods', {}).get(months, {}).get('effects', [])
                effect_date = max((str(r.get('date', '')) for r in effects), default='')
                lag = (reference.date() - timestamp(effect_date).date()).days if effect_date else None
                report.add(f'{scope}.cpi.effects{months}', 'PASS' if lag is not None and 0 <= lag <= 62 else 'WARN',
                           f'{months}-month CPI effects exist within two months of the latest source period',
                           {'latest_effect_period': effect_date or None, 'lag_days': lag})


def safe_path(path):
    return (isinstance(path, str) and path and '\\' not in path and
            not PurePosixPath(path).is_absolute() and '..' not in PurePosixPath(path).parts and
            bool(re.fullmatch(r'[A-Za-z0-9._/-]+', path)))


def check_portwatch_hold(report, scope, payload, manifest, offline=False):
    """Independently reject values, dates, histories, receipts and watch evidence
    for the exact held PortWatch source, including otherwise coherent old data.

    Offline schema-1 previews remain empty; production schema-2 keeps all eight
    entries and a below-quorum warning rather than pretending they're current.
    """
    try:
        if not isinstance(payload, dict):
            raise ValueError
        sources, watches, histories = payload['sources'], payload['watches'], payload['series']
        shipping, series = watches['shipping'], histories['shipping']
        if not isinstance(sources, list) or not isinstance(shipping, list) or not isinstance(series, dict):
            raise ValueError
        if offline:
            if (payload.get('schema') != 1 or sources or shipping or series or watches.get('shipping_patterns')
                    or manifest.get('macro_watch_sources_current') != 0
                    or manifest.get('macro_watch_sources_total') != 0):
                raise ValueError
        else:
            if payload.get('schema') != 2 or len(sources) != len(SOURCE_REGISTRY):
                raise ValueError
            rows = [row for row in sources if row['id'].startswith('portwatch:')]
            by_source = {row['id']: row for row in rows}
            by_watch = {row['id']: row for row in shipping}
            if (len(rows) != len(PORTWATCH_IDS) or len(shipping) != len(PORTWATCH_IDS)
                    or set(by_source) != {f'portwatch:{cp}' for cp in PORTWATCH_IDS}
                    or set(by_watch) != set(PORTWATCH_IDS) or set(series) != set(PORTWATCH_IDS)):
                raise ValueError
            for cp in PORTWATCH_IDS:
                sid = f'portwatch:{cp}'
                source, watch = by_source[sid], by_watch[cp]
                # An exact allowlist also prevents an extra non-null metric or
                # source response from leaking through an otherwise valid row.
                expected_source = {
                    'id': sid, 'name': 'IMF PortWatch daily chokepoint activity',
                    'url': PORTWATCH_LAYER, 'retrieved': None, 'latest_observation': None,
                    'age_days': None, 'status': 'unavailable', 'retrieval_status': 'withheld',
                    'note': PORTWATCH_HOLD_REASON, 'error': PORTWATCH_HOLD_REASON,
                    'rights_policy': PORTWATCH_RIGHTS_POLICY, **SOURCE_REGISTRY[sid],
                }
                if source != expected_source or payload['source_registry'][sid] != SOURCE_REGISTRY[sid]:
                    raise ValueError
                expected_fields = {'id', 'source_id', 'name', 'latest_transits', 'observed_at',
                                   'data_status', 'status', 'seven_day_average', 'seasonal_baseline',
                                   'below_baseline_pct', 'seasonal_coverage_years', 'seasonal_candidate_years',
                                   'seasonal_minimum_years', 'seasonal_contributing_years', 'seasonal_windows',
                                   'rule', 'rule_type'}
                if (set(watch) != expected_fields or watch['source_id'] != sid
                        or watch['name'] != PORTWATCH_LABELS[cp] or watch['rule'] != PORTWATCH_WATCH_RULE
                        or watch['status'] != 'not evaluated' or watch['data_status'] != 'unavailable'
                        or any(watch[k] is not None for k in ('latest_transits', 'observed_at', 'seven_day_average',
                                                              'seasonal_baseline', 'below_baseline_pct'))
                        or type(watch['seasonal_coverage_years']) is not int or watch['seasonal_coverage_years'] != 0
                        or type(watch['seasonal_candidate_years']) is not int or watch['seasonal_candidate_years'] != 5
                        or type(watch['seasonal_minimum_years']) is not int or watch['seasonal_minimum_years'] != 3
                        or watch['seasonal_contributing_years'] != [] or watch['seasonal_windows'] != []
                        or watch['rule_type'] != PORTWATCH_HOLD_REASON or series[cp] != []):
                    raise ValueError
            expected_pattern = [{
                'id': 'suez_cape_rerouting', 'name': 'Suez-to-Cape rerouting pattern',
                'status': 'not evaluated',
                'rule': 'Requires current Suez and Cape seven-day averages and at least three matched seasonal years.',
            }]
            if (watches['shipping_patterns'] != expected_pattern
                    or payload['domain_health']['shipping'] != {
                        'status': 'unavailable', 'current_sources': 0, 'source_count': 8,
                        'minimum_current': 5, 'quorum_met': False,
                        'meaning': 'At least five of eight tracked chokepoints; Suez and Cape are separately required for the diversion screen.',
                    }
                    or manifest.get('macro_watch_sources_current') != sum(row['status'] == 'current' for row in sources)
                    or manifest.get('macro_watch_sources_total') != len(sources)):
                raise ValueError
        valid = True
    except (KeyError, TypeError, ValueError, AttributeError):
        valid = False
    report.add(scope + '.publication_rights.portwatch', 'PASS' if valid else 'FAIL',
               'PortWatch hold contains metadata only, no acquired values or evaluated signals',
               {'offline_preview': offline, 'shipping_sources_withheld': 0 if offline else 8} if valid else {})


def inspect_bundle(report, scope, read, parallel=False, expected_manifest_sha256=None):
    payloads = {}
    observed_manifest_sha256 = None
    manifest_response = {}
    for name in ['manifest.json', 'catalog.json', 'macro.json']:
        try:
            raw = read(name)
            if name == "manifest.json":
                observed_manifest_sha256 = hashlib.sha256(raw).hexdigest()
                manifest_response = getattr(raw, "response_metadata", {})
            parsed = json.loads(raw)
            if not isinstance(parsed, dict):
                raise ValueError('Expected object')
            payloads[name] = parsed
        except Exception:
            report.add(f'{scope}.{name}.read', 'FAIL', f'{name} is accessible valid JSON')
    if expected_manifest_sha256 is not None:
        report.add(scope + '.release.expected',
                   'PASS' if observed_manifest_sha256 == expected_manifest_sha256 else 'FAIL',
                   'Published manifest matches the intended deployment manifest',
                   {'expected_sha256': expected_manifest_sha256,
                    'actual_sha256': observed_manifest_sha256,
                    **({'manifest_response': manifest_response}
                       if manifest_response and observed_manifest_sha256 != expected_manifest_sha256 else {})})
    catalog = payloads.get('catalog.json')
    ids = []
    if catalog:
        try:
            ids = check_catalog(report, scope + '.data', catalog)
        except (ValueError, TypeError, AttributeError, KeyError, OverflowError):
            report.add(scope + '.catalog.schema', 'FAIL', 'Catalog metadata has a valid nested schema')
    if 'macro.json' in payloads:
        try:
            check_macro(report, scope + '.macro', payloads['macro.json'])
        except (ValueError, TypeError, AttributeError, KeyError, OverflowError):
            report.add(scope + '.macro.schema', 'FAIL', 'Macro metadata has a valid nested schema')
    manifest = payloads.get('manifest.json', {})
    files = manifest.get('files', {})
    expected = {'catalog.json', 'macro.json', 'history.json', 'portfolio.json', *[f'series/{sid}.json' for sid in ids]}
    versions = [obj['research_context_schema'] for obj in (manifest, catalog or {}) if 'research_context_schema' in obj]
    version = versions[0] if versions else None
    version_valid = not versions or (len(versions) == 2 and all(type(v) is int and v in (1, 2) and v == version for v in versions))
    if any(key in manifest for key in ('macro_watch_sources_current', 'macro_watch_sources_total')):
        expected.add('macro-watch.json')
    if versions:
        expected.update({'household-stress.json','global-sovereign.json'})
    curve_versions = [obj['treasury_curve_schema'] for obj in (manifest, catalog or {}) if 'treasury_curve_schema' in obj]
    curve_version_valid = (not curve_versions and (not isinstance(files, dict) or 'treasury-curve.json' not in files)) or (len(curve_versions) == 2 and all(type(v) is int and v == 1 for v in curve_versions))
    if curve_versions:
        expected.add('treasury-curve.json')
    valuation_markers = [obj.get('corporate_valuation_schema') for obj in (manifest, catalog or {})
                         if 'corporate_valuation_schema' in obj]
    valuation_valid = (not valuation_markers and (not isinstance(files, dict) or 'corporate-valuation.json' not in files)) or (len(valuation_markers) == 2 and
                       all(type(marker) is int and marker == 1 for marker in valuation_markers))
    if valuation_markers:
        expected.add('corporate-valuation.json')
    twse_markers = [obj.get('twse_valuation_schema') for obj in (manifest, catalog or {}) if 'twse_valuation_schema' in obj]
    twse_valid = (not twse_markers and (not isinstance(files, dict) or 'twse-valuation.json' not in files)) or (
        len(twse_markers) == 2 and all(type(v) is int and v == 1 for v in twse_markers))
    if twse_markers:
        expected.add('twse-valuation.json')
    erp_markers = [obj.get('implied_erp_schema') for obj in (manifest, catalog or {}) if 'implied_erp_schema' in obj]
    erp_valid = (not erp_markers and (not isinstance(files, dict) or 'implied-erp.json' not in files)) or (
        len(erp_markers) == 2 and all(type(v) is int and v == 1 for v in erp_markers))
    if erp_markers:
        expected.add('implied-erp.json')
    size_markers = [obj.get('wdi_equity_size_schema') for obj in (manifest, catalog or {})
                    if 'wdi_equity_size_schema' in obj]
    size_valid = (not size_markers and (not isinstance(files, dict) or 'wdi-equity-size.json' not in files)) or (len(size_markers) == 2 and
                  all(type(marker) is int and marker == 1 for marker in size_markers))
    if size_markers:
        expected.add('wdi-equity-size.json')
    inventory_markers = [obj.get('commodity_inventory_schema') for obj in (manifest, catalog or {})
                         if 'commodity_inventory_schema' in obj]
    inventory_valid = (not inventory_markers and (not isinstance(files, dict) or 'commodity-inventory.json' not in files)) or (len(inventory_markers) == 2 and
                       all(type(marker) is int and marker == 1 for marker in inventory_markers))
    if inventory_markers:
        expected.add('commodity-inventory.json')
    dollar_markers = [obj.get('real_dollar_schema') for obj in (manifest, catalog or {})
                      if 'real_dollar_schema' in obj]
    dollar_valid = (not dollar_markers and (not isinstance(files, dict) or 'real-dollar-index.json' not in files)) or (
        len(dollar_markers) == 2 and all(type(marker) is int and marker == 1 for marker in dollar_markers))
    if dollar_markers:
        expected.add('real-dollar-index.json')
    boomer_markers = [obj.get('boomer_cycle_schema') for obj in (manifest, catalog or {})
                      if 'boomer_cycle_schema' in obj]
    boomer_valid = (not boomer_markers and (not isinstance(files, dict) or 'boomer-source.json' not in files)) or (
        len(boomer_markers) == 2 and all(type(marker) is int and marker == 1 for marker in boomer_markers))
    if boomer_markers:
        expected.add('boomer-source.json')
    company_markers = [obj['company_research_schema'] for obj in (manifest, catalog or {}) if 'company_research_schema' in obj]
    company_valid = (not company_markers and (not isinstance(files, dict) or 'company-research.json' not in files)) or (
        len(company_markers) == 2 and all(type(v) is int and v == 1 for v in company_markers))
    if company_markers:
        expected.add('company-research.json')
    global_company_markers = [obj['global_company_research_schema'] for obj in (manifest, catalog or {}) if 'global_company_research_schema' in obj]
    global_company_valid = (not global_company_markers and (not isinstance(files, dict) or 'global-company-research.json' not in files)) or (
        len(global_company_markers) == 2 and all(type(v) is int and v == 1 for v in global_company_markers))
    if global_company_markers:
        expected.add('global-company-research.json')
    valid = isinstance(files, dict) and len(files) <= 200 and all(safe_path(p) and isinstance(h, str) and re.fullmatch(r'[0-9a-f]{64}', h) for p, h in files.items())
    valid = valid and version_valid and curve_version_valid and valuation_valid and twse_valid and erp_valid and size_valid and inventory_valid and dollar_valid and boomer_valid and company_valid and global_company_valid and expected <= set(files)
    report.add(scope + '.manifest.coverage', 'PASS' if valid else 'FAIL',
               'Manifest lists every required data file with a SHA-256 digest',
               {'expected_files': len(expected), 'listed_files': len(files) if isinstance(files, dict) else 0})
    if not valid:
        return

    # Keep the existing canonical coverage and integrity checks unchanged. A new
    # release additionally needs complete generation-addressed siblings with
    # matching digests; an invalid pointer must not suppress canonical evidence.
    advertised = 'release_id' in manifest or 'release_id' in (catalog or {})
    addressed = {name for name in files if name.startswith('releases/')}
    if advertised or addressed or dollar_markers or company_markers or global_company_markers:
        companion_valid, expected_count = False, 0
        if advertised:
            try:
                release_id = release_id_for(manifest['generated'])
                companions = release_companions(expected, release_id)
                expected_count = len(companions)
                companion_valid = (manifest.get('release_id') == (catalog or {}).get('release_id') == release_id
                                   and manifest['generated'] == (catalog or {}).get('generated')
                                   and addressed == set(companions.values())
                                   and all(files[canonical] == files[alias] for canonical, alias in companions.items()))
            except (KeyError, ValueError, TypeError):
                pass
        report.add(scope + '.release.companions', 'PASS' if companion_valid else 'FAIL',
                   'Release-addressed data inventory matches the canonical release and digests',
                   {'expected_files': expected_count, 'listed_files': len(addressed)})

    # Reuse the first digest-verified bytes for attribution checks; a second
    # request could mask a mixed-generation or stale-cache failure.
    reference_bytes = {}
    macro_paths = {name for name in files if PurePosixPath(name).name == 'macro-watch.json'}
    expected_macro_paths = {'macro-watch.json'} if 'macro-watch.json' in expected else set()
    if expected_macro_paths and advertised:
        try:
            expected_macro_paths.add('releases/' + release_id_for(manifest['generated']) + '/macro-watch.json')
        except (KeyError, ValueError, TypeError):
            pass
    report.add(scope + '.publication_rights.portwatch_paths',
               'PASS' if macro_paths == expected_macro_paths else 'FAIL',
               'Only the canonical and expected release-addressed Macro Watch payload may be listed',
               {'listed_paths': sorted(macro_paths), 'expected_paths': sorted(expected_macro_paths)})
    reference_paths = {f'series/{sid}.json' for sid in REFERENCE_RATE_IDS}
    if advertised and companion_valid:
        reference_paths |= set(release_companions(reference_paths, manifest['release_id']).values())

    def verify(entry):
        name, digest = entry
        detail = {'path': name[:240], 'expected_sha256': digest,
                  'actual_sha256': None, 'actual_bytes': None}
        try:
            raw = read(name)
            actual = hashlib.sha256(raw).hexdigest()
            if actual == digest:
                if name in ('history.json', 'boomer-source.json') or name in reference_paths or name in macro_paths:
                    reference_bytes[name] = raw
                return None
            detail.update(reason='digest_mismatch', actual_sha256=actual, actual_bytes=len(raw))
            metadata = getattr(raw, 'response_metadata', {})
            if metadata:
                detail['response'] = metadata
        except Exception as error:
            # Never include response bodies, URLs, arbitrary headers or exception text.
            detail['reason'] = 'read_failed'
            detail.update(integrity_read_diagnostic(error))
        return name, detail

    if parallel:
        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(filter(None, pool.map(verify, files.items())))
    else:
        results = list(filter(None, map(verify, files.items())))
    failures = [name for name, _ in results]
    report.add(scope + '.manifest.integrity', 'FAIL' if failures else 'PASS',
               'Every published data file matches its manifest digest',
               {'checked_files': len(files), 'failed_files': failures,
                'failure_details': [detail for _, detail in results[:MAX_INTEGRITY_DIAGNOSTICS]],
                'failure_details_omitted': max(0, len(results) - MAX_INTEGRITY_DIAGNOSTICS),
                **({'manifest_response': manifest_response} if failures and manifest_response else {})})
    if 'boomer-source.json' in reference_bytes:
        check_generations(report, scope, reference_bytes['boomer-source.json'])
    # Existing releases predate this optional context file. New exporter always
    # includes it and its digest; reject malformed content when listed.
    for filename, definitions in [('household-stress.json', HOUSEHOLD_METRICS if version == 2 else HOUSEHOLD_V1_METRICS), ('global-sovereign.json', BIS_METRICS), ('corporate-valuation.json', None)]:
        if filename in files:
            try:
                raw = read(filename)
                if hashlib.sha256(raw).hexdigest() != files[filename]:
                    raise ValueError('Context changed during integrity validation')
                payload = json.loads(raw)
                if filename == 'corporate-valuation.json':
                    validate_valuation(payload, report.now, manifest['generated'])
                else:
                    validate_context(payload, definitions, report.now, manifest['generated'])
                report.add(scope + '.context.' + filename.removesuffix('.json'), 'PASS',
                           'Published context matches its release and source schema')
                attention = []
                publication = []
                for metric in payload['metrics']:
                    evidence=metric.get('release_evidence')
                    if evidence is not None:
                        publication.append({'id':metric['id'],'coverage_status':evidence['coverage_status'],
                                            'reported_through':evidence['reported_through'],'published':evidence['published'],
                                            'precision':evidence['precision'],'checked_at':evidence['checked_at']})
                    observed = metric['latest_observation']
                    if (metric['status'] != 'current' or not observed
                        or (report.now.date() - timestamp(observed).date()).days > metric['freshness_budget_days']):
                        attention.append({'id':metric['id'],'status':'late' if metric['status']=='current' else metric['status'],
                                          'latest_observation':observed})
                mismatch=any(item['coverage_status']=='mismatch' for item in publication)
                matched_periods = {x['id']: x['reported_through'] for x in publication
                                   if x['coverage_status'] == 'matched'}
                matched_late = [x for x in attention if x['status'] == 'late' and x['latest_observation']
                                and x['latest_observation'] == matched_periods.get(x['id'])]
                report.add(scope + '.context_freshness.' + filename.removesuffix('.json'),
                           'WARN' if attention or mismatch else 'PASS',
                           (f'{len(matched_late)} late readings match publisher coverage through the dates below'
                            if matched_late and len(matched_late) == len(attention) and not mismatch else
                            'Research context freshness is separate from core indicator gates'),
                           {'noncurrent':attention, **({'publication':publication} if publication else {})},
                           alert=mismatch or any(x['status']=='unavailable' for x in attention))
            except (ValueError, TypeError, AttributeError, KeyError, OSError, IndexError, OverflowError):
                report.add(scope + '.context.' + filename.removesuffix('.json'), 'FAIL',
                           'Published context matches its release and source schema')
    if 'treasury-curve.json' in files:
        try:
            raw = read('treasury-curve.json')
            if hashlib.sha256(raw).hexdigest() != files['treasury-curve.json']:
                raise ValueError('Treasury curve changed during validation')
            payload = json.loads(raw)
            validate_curve_context(payload, report.now, manifest['generated'])
            report.add(scope + '.context.treasury-curve', 'PASS', 'Treasury par curves match release and source schema')
            states = {kind: assess_curve_context(payload, kind, report.now) for kind in SPECS}
            attention = any(s['status'] != 'current' or s['history_incomplete'] for s in states.values())
            report.add(scope + '.context_freshness.treasury-curve', 'WARN' if attention else 'PASS',
                       'Treasury par curve context is independently assessed',
                       states, alert=any(s['status'] == 'unavailable' for s in states.values()))
        except (ValueError, TypeError, AttributeError, KeyError, OSError, IndexError, OverflowError):
            report.add(scope + '.context.treasury-curve', 'FAIL', 'Treasury par curves match release and source schema')
    if 'company-research.json' in files:
        try:
            raw = read('company-research.json')
            if hashlib.sha256(raw).hexdigest() != files['company-research.json']:
                raise ValueError('Company research changed during validation')
            payload = json.loads(raw)
            validate_company_research(payload, manifest['generated'])
            report.add(scope + '.context.company-research', 'PASS', 'SEC issuer fundamentals match release and source schema')
            states = assess_companies(payload, report.now)
            report.add(scope + '.context_freshness.company-research',
                       'WARN' if any(states.values()) else 'PASS', 'Annual fiscal-period age and history coverage',
                       states, alert=bool(states['unavailable'] or states['late']))
        except (ValueError, TypeError, AttributeError, KeyError, OSError, IndexError, OverflowError):
            report.add(scope + '.context.company-research', 'FAIL', 'SEC issuer fundamentals match release and source schema')
    if 'global-company-research.json' in files:
        try:
            raw = read('global-company-research.json')
            if hashlib.sha256(raw).hexdigest() != files['global-company-research.json']:
                raise ValueError('Global company research changed during validation')
            payload = json.loads(raw)
            validate_global_company(payload, manifest['generated'], report.now)
            if (catalog or {}).get('mode') == 'offline' and payload['source_mode'] != 'offline':
                raise ValueError('Global company source mode differs from offline catalog')
            if (catalog or {}).get('mode') == 'scheduled' and payload['source_mode'] != 'live':
                raise ValueError('Global company source mode differs from scheduled catalog')
            report.add(scope + '.context.global-company-research', 'PASS',
                       'SEC foreign issuer local-currency fundamentals match release and source schema')
            states = assess_global_companies(payload, report.now)
            attention = any(states[k] for k in ('unavailable', 'incomplete', 'late', 'partial_history'))
            report.add(scope + '.context_freshness.global-company-research',
                       'WARN' if attention else 'PASS',
                       'Annual fiscal-period age, completeness and comparability; not latest filing verification',
                       states, alert=bool(states['unavailable'] or states['incomplete'] or states['late']))
        except (ValueError, TypeError, AttributeError, KeyError, OSError, IndexError, OverflowError):
            report.add(scope + '.context.global-company-research', 'FAIL',
                       'SEC foreign issuer local-currency fundamentals match release and source schema')
    if 'twse-valuation.json' in files:
        try:
            raw = read('twse-valuation.json')
            if hashlib.sha256(raw).hexdigest() != files['twse-valuation.json']:
                raise ValueError('TWSE valuation changed during validation')
            payload = json.loads(raw)
            validate_twse(payload, report.now, manifest['generated'])
            report.add(scope + '.context.twse-valuation', 'PASS', 'TWSE local listings match release and official source schema')
            state = assess_twse(payload, report.now)
            report.add(scope + '.context_freshness.twse-valuation',
                       'PASS' if state['status'] == 'within_window' else 'WARN',
                       'TWSE valuation age and coverage, not a verified latest trading session',
                       state, alert=state['status'] in ('unavailable','late') or bool(state['missing_listings']))
        except (ValueError, TypeError, AttributeError, KeyError, OSError, IndexError, OverflowError):
            report.add(scope + '.context.twse-valuation', 'FAIL', 'TWSE local listings match release and official source schema')
    if 'implied-erp.json' in files:
        try:
            raw = read('implied-erp.json')
            if hashlib.sha256(raw).hexdigest() != files['implied-erp.json']:
                raise ValueError('ERP context changed during validation')
            payload = json.loads(raw)
            validate_erp(payload, report.now, manifest['generated'])
            report.add(scope + '.context.implied-erp', 'PASS', 'Published ERP model history matches release and source schema')
            state = assess_erp(payload, report.now)
            report.add(scope + '.context_freshness.implied-erp',
                       'PASS' if state['status'] == 'within_window' else 'WARN',
                       'ERP model age and coverage; not an observed return', state,
                       alert=state['status'] != 'within_window')
        except (ValueError, TypeError, AttributeError, KeyError, OSError, IndexError, OverflowError):
            report.add(scope + '.context.implied-erp', 'FAIL', 'Published ERP model history matches release and source schema')
    if 'wdi-equity-size.json' in files:
        try:
            raw = read('wdi-equity-size.json')
            if hashlib.sha256(raw).hexdigest() != files['wdi-equity-size.json']:
                raise ValueError('Equity size context changed during validation')
            payload = json.loads(raw)
            validate_size_context(payload, report.now, manifest['generated'])
            report.add(scope + '.context.wdi-equity-size', 'PASS', 'WDI market-cap/GDP matches release and source schema')
            state = assess_size(payload, report.now)
            report.add(scope + '.context_freshness.wdi-equity-size', 'WARN' if state['missing_expected_year'] else 'PASS',
                       'Annual observation gaps are independent of collection update date',
                       {**state, 'source_collection_updated': payload['source_collection_updated']},
                       alert=state['source_unavailable'] or any(
                           not (cid == 'GBR' and state['expected_year'] == 2025 and state['latest_years']['GBR'] == 2022)
                           for cid in state['old_or_no_observations']))
        except (ValueError, TypeError, AttributeError, KeyError, OSError, IndexError, OverflowError):
            report.add(scope + '.context.wdi-equity-size', 'FAIL', 'WDI market-cap/GDP matches release and source schema')
    if 'commodity-inventory.json' in files:
        try:
            raw = read('commodity-inventory.json')
            if hashlib.sha256(raw).hexdigest() != files['commodity-inventory.json']:
                raise ValueError('Inventory changed during validation')
            payload = json.loads(raw)
            validate_inventory(payload, report.now, manifest['generated'])
            report.add(scope + '.context.commodity-inventory', 'PASS', 'EIA inventory matches release and source schema')
            state = assess_inventory(payload, report.now)
            attention = state['status'] != 'current' or state['missing_reference'] or state['history_incomplete']
            report.add(scope + '.context_freshness.commodity-inventory', 'WARN' if attention else 'PASS',
                       'EIA inventory and exact seasonal reference are independently assessed',
                       {**state, 'latest_observation': payload['points'][-1]['date'] if payload['points'] else None,
                        'published': payload['published'], 'next_release': payload['next_release']},
                       alert=state['status'] in ('unavailable', 'late', 'partial') or state['missing_reference'] or state['history_incomplete'])
        except (ValueError, TypeError, AttributeError, KeyError, OSError, IndexError, OverflowError):
            report.add(scope + '.context.commodity-inventory', 'FAIL', 'EIA inventory matches release and source schema')
    if 'real-dollar-index.json' in files:
        try:
            raw = read('real-dollar-index.json')
            if hashlib.sha256(raw).hexdigest() != files['real-dollar-index.json']:
                raise ValueError('Real dollar index changed during validation')
            payload = json.loads(raw)
            validate_real_dollar(payload, report.now, manifest['generated'])
            report.add(scope + '.context.real-dollar-index', 'PASS', 'Real broad dollar index matches release and official source schema')
            state = assess_real_dollar(payload, report.now)
            report.add(scope + '.context_freshness.real-dollar-index',
                       'PASS' if state['status'] == 'within_window' else 'WARN',
                       'Monthly real dollar index age and coverage, not verified publication calendar',
                       state, alert=state['status'] != 'within_window')
        except (ValueError, TypeError, AttributeError, KeyError, OSError, IndexError, OverflowError):
            report.add(scope + '.context.real-dollar-index', 'FAIL', 'Real broad dollar index matches release and official source schema')
    if catalog and ids:
        # Validate the actual bytes of both paths, including additional raw
        # fields. Digest consistency alone cannot prove publication eligibility.
        restricted_paths = [name for name in files
                            if name.rsplit('/', 1)[-1] in {sid+'.json' for sid in WITHHELD_IDS}]
        hold_errors = []
        expected_paths = {f'series/{sid}.json' for sid in WITHHELD_IDS}
        if advertised:
            if companion_valid:
                expected_paths |= set(release_companions(expected_paths, manifest['release_id']).values())
            else:
                hold_errors.append('unverified release companion inventory')
        for name in sorted(expected_paths | set(restricted_paths)):
            sid = name.rsplit('/', 1)[-1].removesuffix('.json')
            try:
                if name not in expected_paths or name not in files or json.loads(read(name)) != withheld_series(sid, catalog['generated']):
                    raise ValueError('Rights-held file contains unapproved payload')
            except (KeyError, ValueError, TypeError, OSError, AttributeError):
                hold_errors.append(name)
        if not WITHHELD_IDS <= set(ids):
            hold_errors.append('catalog missing rights-held series')
        report.add(scope + '.publication_rights.history',
                   'FAIL' if hold_errors else 'PASS',
                   'Canonical and release-addressed rights-held histories contain no observations',
                   {'failed_paths': hold_errors})
        # Digest integrity alone cannot prove exact publisher attribution.
        reference_errors = []
        if advertised and not companion_valid:
            reference_errors.append('unverified release companion inventory')
        for name in sorted(reference_paths):
            sid = name.rsplit('/', 1)[-1].removesuffix('.json')
            try:
                if name not in files or json.loads(reference_bytes[name]).get('reference_rate_rights') != reference_rate_rights(sid):
                    raise ValueError('Reference-rate attribution missing or malformed')
            except (KeyError, ValueError, TypeError, OSError, AttributeError):
                reference_errors.append(name)
        try:
            reference_errors.extend(history_reference_rights_errors(json.loads(reference_bytes['history.json'])))
        except (KeyError, ValueError, TypeError, OSError, AttributeError):
            reference_errors.append('history.json')
        report.add(scope + '.reference_rate_rights.histories', 'FAIL' if reference_errors else 'PASS',
                   'Canonical, release-addressed and DFF teaching histories contain exact publisher notices',
                   {'invalid_locations': sorted(set(reference_errors))})
        malformed = []
        for item in catalog['indicators']:
            sid = item['series_id']
            try:
                series = json.loads(read(f'series/{sid}.json'))
                points = series['points']
                assert series['series_id'] == sid and series['generated'] == catalog['generated']
                assert isinstance(points, list)
                dates = [timestamp(p['date']) for p in points]
                assert dates == sorted(set(dates))
                assert all(sid in p and (p[sid] is None or number(p[sid])) for p in points)
                if item.get('live_ok') is True:
                    assert points
                value = item.get('observation', {}).get('value')
                if value is not None:
                    assert points and number(points[-1][sid])
                    assert math.isclose(points[-1][sid], value, rel_tol=1e-8, abs_tol=1e-8)
            except (ValueError, TypeError, AttributeError, KeyError, AssertionError, IndexError, OverflowError):
                malformed.append(sid)
        report.add(scope + '.series.consistency', 'FAIL' if malformed else 'PASS',
                   'Every indicator history matches its catalog, release, and latest value',
                   {'failed_series': malformed})
    # Check the exact first digest-verified bytes, never a second history request.
    # The market hold is mandatory even for retained or previously legacy data.
    try:
        held = (market_hold_marker_valid(catalog) and market_hold_marker_valid(manifest)
                and market_hold_valid(json.loads(reference_bytes['history.json']))
                and {name for name in files if Path(name).name in ('history.json', MARKET_FILE)} == {'history.json'})
    except (KeyError, ValueError, TypeError, AttributeError):
        held = False
    report.add(scope + '.publication_rights.daily_market', 'PASS' if held else 'FAIL',
               'Daily academic market source is publication-held; all 24 variants contain no market observations or derived paths')
    if catalog:
        matched = manifest.get('generated') == catalog.get('generated')
        matched = matched and manifest.get('live_feeds') == sum(i.get('live_ok') is True for i in catalog.get('indicators', []))
        matched = matched and manifest.get('total_feeds') == len(catalog.get('indicators', []))
        if 'macro.json' in payloads:
            matched = matched and payloads['macro.json'].get('generated') == catalog.get('generated')
        if 'macro-watch.json' in files:
            try:
                raw = reference_bytes['macro-watch.json']
                watch = json.loads(raw)
                check_portwatch_hold(report, scope, watch, manifest, offline=catalog.get('mode') == 'offline')
                matched = (matched and hashlib.sha256(raw).hexdigest() == files['macro-watch.json']
                           and isinstance(watch, dict) and watch.get('generated') == catalog['generated'])
            except (OSError, ValueError, TypeError, KeyError):
                matched = False
                check_portwatch_hold(report, scope, None, manifest, offline=catalog.get('mode') == 'offline')
        report.add(scope + '.release.consistency', 'PASS' if matched else 'FAIL',
                   'Manifest, catalog, CPI/GDP and listed Macro Watch data belong to the same release')


def check_local(report, data_dir):
    root = Path(data_dir).resolve()

    def read(name):
        if not safe_path(name):
            raise ValueError('Unsafe path')
        path = (root / name).resolve()
        if not path.is_relative_to(root):
            raise ValueError('Path escapes data directory')
        return path.read_bytes()
    inspect_bundle(report, 'local', read)
    try:
        files = json.loads(read('manifest.json'))['files']
        if not isinstance(files, dict):
            raise ValueError('Invalid manifest files')
        extra = unmanifested_held_histories(root, files)
        market_extra = unmanifested_market_paths(root, files)
        report.add('local.publication_rights.daily_market_unmanifested', 'FAIL' if market_extra else 'PASS',
                   'No unmanifested daily market files or teaching history aliases', {'failed_paths': market_extra})
        extra_macro = sorted(path.relative_to(root).as_posix() for path in root.rglob('macro-watch.json')
                             if path.relative_to(root).as_posix() not in files)
        report.add('local.publication_rights.portwatch_unmanifested', 'FAIL' if extra_macro else 'PASS',
                   'No unmanifested Macro Watch payload can expose a held shipping history',
                   {'failed_paths': extra_macro})
        report.add('local.publication_rights.unmanifested', 'FAIL' if extra else 'PASS',
                   'No unmanifested same-name rights-held histories in local data tree',
                   {'failed_paths': extra})
    except (OSError, ValueError, TypeError, KeyError):
        report.add('local.publication_rights.unmanifested', 'FAIL',
                   'Local history inventory could not be verified')


def safe_response_metadata(headers):
    """A small typed allowlist; these observations do not establish a cache cause."""
    result = {}
    date = headers.get('Date')
    if isinstance(date, str) and len(date) == 29:
        try:
            parsed = parsedate_to_datetime(date)
            if parsed.tzinfo is not None and format_datetime(parsed, usegmt=True) == date:
                result['date'] = date
        except (ValueError, TypeError, OverflowError):
            pass
    age = headers.get('Age')
    if isinstance(age, str) and re.fullmatch(r'[0-9]{1,10}', age):
        result['age_seconds'] = int(age)
    cache_status = headers.get('CF-Cache-Status')
    if isinstance(cache_status, str) and cache_status in {'HIT', 'MISS', 'EXPIRED', 'STALE', 'BYPASS', 'REVALIDATED', 'UPDATING', 'DYNAMIC', 'NONE', 'UNKNOWN'}:
        result['cf_cache_status'] = cache_status
    return result


class ResponseBytes(bytes):
    """Keep validated metadata with the exact bytes hashed, including cached reads."""
    def __new__(cls, content, headers):
        obj = super().__new__(cls, content)
        obj.response_metadata = safe_response_metadata(headers)
        return obj


def fetch(url):
    request = Request(url, headers={'User-Agent': 'MosaicIncome-Health/1.0', 'Cache-Control': 'no-cache'})
    with urlopen(request, timeout=15) as response:
        if response.status != 200:
            raise ValueError('Unexpected status')
        if urlparse(response.url).scheme != 'https':
            raise ValueError('Insecure redirect')
        content = response.read(MAX_FETCH_BYTES + 1)
        if len(content) > MAX_FETCH_BYTES:
            raise ValueError('Oversized response')
        return ResponseBytes(content, response.headers)


MACRO_BUDGETS = {
    **{'currency:' + code: 5 for code in ('USD', 'JPY', 'GBP', 'CHF', 'CNY', 'AUD', 'TRY', 'BRL', 'ZAR', 'INR', 'MXN', 'KRW')},
    **{'portwatch:chokepoint' + n: 14 for n in ('1', '2', '3', '4', '5', '6', '7', '11')},
    'climate:global': 7,
    'debt:us': 5,
    'debt:auctions': 7,
    'flows:tic': 120,
    'flows:tic_holdings': 85,
    'trade:exports': 120,
    'trade:imports': 120,
}


def _ecb_receipt_details(row, now):
    """Optional, sanitized diagnostics only; never decide the source gate."""
    receipt = row.get('ecb_receipt')
    if not isinstance(receipt, dict):
        return None

    def observation(value):
        if isinstance(value, str) and len(value) == 10:
            try:
                day = datetime.strptime(value, '%Y-%m-%d').date()
                if day.isoformat() == value and day <= now.date():
                    return value
            except ValueError:
                pass
        return None

    def header_timestamp(value):
        if isinstance(value, str) and len(value) == 25:
            try:
                stamp = datetime.fromisoformat(value)
                if stamp.tzinfo == timezone.utc and stamp.isoformat() == value:
                    return value
            except ValueError:
                pass
        return None

    dates = {key: observation(receipt.get(key)) for key in (
        'latest_raw_observation', 'latest_usd_raw_observation', 'latest_paired_observation')}
    if any(receipt.get(key) is not None and value is None for key, value in dates.items()):
        return None
    raw, usd, paired = dates.values()
    if (paired != row.get('latest_observation')
            or paired is not None and (raw is None or usd is None or paired > min(raw, usd))):
        return None
    response = receipt.get('accepted_response')
    evidence = None
    if isinstance(response, dict) and type(response.get('accepted_attempt')) is int and 1 <= response['accepted_attempt'] <= 3:
        age = response.get('http_age_seconds')
        evidence = {
            'accepted_attempt': response['accepted_attempt'],
            'http_date_utc': header_timestamp(response.get('http_date_utc')),
            'http_age_seconds': age if type(age) is int and 0 <= age <= 2147483648 else None,
            'http_last_modified_utc': header_timestamp(response.get('http_last_modified_utc')),
        }
    elif response is not None or raw is not None:
        return None
    return {**dates, 'accepted_response': evidence}


def _ecb_acquisition_assessment(row, payload, usd_row, now):
    """Verify a declared post-acquisition UTC clock and paired-date lineage.

    This verifies local evidence, not the time a publisher released a fixing.
    The HTTP headers remain optional diagnostics, never freshness inputs.
    Legacy snapshots without the new assessment field retain their old checks.
    """
    def utc_stamp(value):
        if not isinstance(value, str):
            raise ValueError
        stamp = datetime.fromisoformat(value)
        if stamp.tzinfo != timezone.utc or stamp.isoformat() != value:
            raise ValueError
        return stamp

    def day(value):
        return datetime.strptime(value, '%Y-%m-%d').date() if value is not None else None

    try:
        generated = utc_stamp(payload['generated'])
        assessed = utc_stamp(row['ecb_assessed_at'])
        retrieved = utc_stamp(row['retrieved'])
        usd_retrieved = utc_stamp(usd_row['retrieved'])
        if (not generated <= retrieved <= assessed <= now + timedelta(minutes=5)
                or not generated <= usd_retrieved <= assessed
                or assessed - generated > timedelta(hours=MAX_SNAPSHOT_HOURS)
                or utc_stamp(usd_row['ecb_assessed_at']) != assessed):
            return None
        receipt = _ecb_receipt_details(row, assessed)
        usd_receipt = _ecb_receipt_details(usd_row, assessed)
        if (receipt is None or usd_receipt is None or receipt != row.get('ecb_receipt')
                or usd_receipt != usd_row.get('ecb_receipt')):
            return None
        raw = receipt['latest_raw_observation']
        usd = receipt['latest_usd_raw_observation']
        paired = receipt['latest_paired_observation']
        if usd != usd_receipt['latest_raw_observation'] or usd != usd_receipt['latest_usd_raw_observation']:
            return None
        # The inverted USD history preserves its validated source dates. If
        # the pair's latest raw date exists here it must survive intersection.
        usd_dates = [point['date'] for point in payload['series']['currencies']['USD']]
        if (usd_dates != sorted(set(usd_dates)) or max(usd_dates, default=None) != usd
                or paired is not None and paired not in usd_dates
                or raw is not None and raw in usd_dates and paired != raw
                or row['id'] == 'currency:USD' and not (raw == usd == paired)):
            return None
        for raw_date, receipt_clock in ((day(raw), retrieved), (day(usd), usd_retrieved)):
            if raw_date is not None and (not is_target_day(raw_date)
                                        or raw_date > receipt_clock.astimezone(FRANKFURT).date()):
                return None
        observed = day(row['latest_observation'])
        publication = assess_publication(observed, retrieved, assessed, row.get('error'))
        if any(row.get(key) != value for key, value in publication.items()):
            return None
        age = (assessed.date() - observed).days if observed is not None else None
        observation_status = ('unavailable' if age is None else 'invalid' if age < 0
                              else 'current' if age <= MACRO_BUDGETS[row['id']] else 'late')
        status = ('unavailable' if row.get('error') else publication['publication_status']
                  if observation_status == 'current' else observation_status)
        if (row.get('age_days') != age or age is not None and type(row.get('age_days')) is not int
                or row.get('observation_status') != observation_status
                or row.get('status') != status or row.get('retrieval_status') !=
                ('unavailable' if row.get('error') else 'success')):
            return None
        return assessed.isoformat()
    except (KeyError, TypeError, ValueError, AttributeError, OverflowError):
        return None


def check_macro_sources(report, read):
    """Surface domain degradation without blocking unrelated deployments."""
    problems = {}
    publication = {}
    receipts = {}
    assessment_times = {}
    try:
        payload = json.loads(read('macro-watch.json'))
        rows = payload['sources']
        if not isinstance(rows, list):
            raise ValueError
        indexed = {}
        for row in rows:
            source = row['id']
            if source in indexed:
                problems[source] = 'duplicate source'
            indexed[source] = row
        declared_assessment = any(key.startswith('currency:') and 'ecb_assessed_at' in row
                                  for key, row in indexed.items())
        for source, budget in MACRO_BUDGETS.items():
            if source in problems:
                continue
            row = indexed.get(source)
            if source.startswith('currency:') and isinstance(row, dict):
                receipt = _ecb_receipt_details(row, report.now)
                if receipt is not None:
                    receipts[source] = receipt
                if declared_assessment:
                    assessed = _ecb_acquisition_assessment(row, payload, indexed.get('currency:USD'), report.now)
                    if assessed is None:
                        problems[source] = 'invalid ECB acquisition assessment evidence'
                        continue
                    assessment_times[source] = assessed
            if row is None:
                problems[source] = 'missing'
            elif row.get('status') not in ({'current', 'expected_release_missing', 'snapshot_behind'}
                                           if source.startswith('currency:') else {'current'}):
                problems[source] = row.get('status') or 'unknown'
            else:
                try:
                    observed = datetime.strptime(row['latest_observation'], '%Y-%m-%d').date()
                    age = (report.now.date() - observed).days
                    if not 0 <= age <= budget:
                        problems[source] = 'future' if age < 0 else 'overdue'
                    else:
                        if source.startswith('currency:'):
                            if not isinstance(row.get('retrieved'), str):
                                raise ValueError('Retrieval timestamp missing')
                            raw_retrieved = datetime.fromisoformat(row['retrieved'].replace('Z', '+00:00'))
                            if raw_retrieved.tzinfo is None:
                                raise ValueError('Timezone missing')
                        retrieved = timestamp(row.get('retrieved'))
                        retrieval_age = (report.now - retrieved).total_seconds() / 3600
                        if retrieval_age < -5 / 60 or retrieval_age > MAX_SNAPSHOT_HOURS:
                            problems[source] = 'invalid or overdue retrieval'
                        elif row.get('error'):
                            problems[source] = 'current source has an error'
                        elif row.get('retrieval_status', 'success') != 'success':
                            problems[source] = 'retrieval not successful'
                        elif source.startswith('currency:'):
                            assessment = assess_publication(observed, retrieved, report.now)
                            publication[source] = assessment
                            # A pre-deadline snapshot cannot establish publisher failure.
                            # Its normal retrieval/snapshot budgets still apply.
                            if assessment['publication_status'] not in {'current', 'snapshot_behind'}:
                                problems[source] = assessment['publication_status']
                except (KeyError, TypeError, ValueError):
                    problems[source] = 'invalid observation date'
    except (OSError, ValueError, KeyError, TypeError):
        problems['payload'] = 'missing or unreadable source inventory'
    holds = next((g for g in report.gates if g['id'] == 'remote.publication_rights.portwatch'
                  and g['status'] == 'PASS' and g['details'].get('shipping_sources_withheld') == 8), None)
    shipping = {f'portwatch:{cp}' for cp in PORTWATCH_IDS}
    shipping_only = holds and set(problems) == shipping and set(problems.values()) == {'unavailable'}
    report.add('remote.macro_watch.sources', 'WARN' if problems else 'PASS',
               ('Eight shipping sources excluded pending redistribution approval. No other source problems detected.'
                if shipping_only else 'Macro Watch source availability and publication evidence assessed'),
               {'problems': problems, 'publication': publication,
                **({'ecb_receipts': receipts} if receipts else {}),
                **({'ecb_assessment_times': assessment_times} if assessment_times else {}),
                'snapshot_behind_note': 'Pre-deadline retrieval leaves publisher status unknown; existing snapshot budgets apply.'})



def check_currency_comparisons(watch, points, dates, source_status):
    """Recompute FX comparisons without relying on the exporter implementation.

    A declared denominator before the published history cannot be recomputed.
    Preserve that scope limitation instead of inferring a bad source observation.
    """
    comparison_dates = watch.get('comparison_dates')
    if not isinstance(comparison_dates, dict):
        raise ValueError('invalid currency comparison evidence')
    flags, unverified = [], []
    for horizon, threshold in ((30, 4), (90, 8)):
        key = str(horizon)
        change_key = f'change_{horizon}d_pct'
        if key not in comparison_dates or change_key not in watch:
            raise ValueError('invalid currency comparison evidence')
        declared = comparison_dates[key]
        change = watch[change_key]
        if (declared is None) != (change is None) or (change is not None and not number(change)):
            raise ValueError('invalid currency comparison evidence')
        if not points:
            if declared is not None:
                raise ValueError('currency comparison has no history')
            continue
        target = dates[-1] - timedelta(days=horizon)
        candidates = [(day, point['value']) for day, point in zip(dates, points) if day <= target]
        expected = candidates[-1] if candidates and (target - candidates[-1][0]).days <= 5 else None
        if declared is not None:
            prior_day = datetime.strptime(declared, '%Y-%m-%d').date()
            if prior_day.isoformat() != declared or not 0 <= (target - prior_day).days <= 5:
                raise ValueError('currency denominator date is outside comparison window')
            verified_change = change
            if prior_day < dates[0] and target < dates[0]:
                unverified.append(key)
            elif expected is None or prior_day != expected[0]:
                raise ValueError('currency denominator date differs from history')
            else:
                expected_change = (points[-1]['value'] / expected[1] - 1) * 100
                if not math.isfinite(expected_change) or not math.isclose(change, expected_change, rel_tol=1e-8, abs_tol=1e-8):
                    raise ValueError('currency change differs from history')
                verified_change = expected_change
            flags.append(abs(verified_change) >= threshold)
        elif expected is not None:
            raise ValueError('currency comparison omitted despite available history')
    expected_status = ('watch' if any(flags) else 'no signal' if len(flags) == 2 else 'not evaluated')
    if source_status != 'current':
        expected_status = 'not evaluated'
    if watch['status'] != expected_status:
        raise ValueError('currency evaluation differs from comparison evidence')
    return unverified


def check_shipping_comparisons(watch, points, dates, source_status):
    """Validate declared seasonal evidence and independently check retained dates.

    Published shipping history is bounded. Earlier candidate windows remain
    explicitly unverified; a valid declaration is not proof of source coverage.
    """
    windows = watch.get('seasonal_windows')
    years = watch.get('seasonal_contributing_years')
    count = watch.get('seasonal_coverage_years')
    if (not isinstance(windows, list) or not isinstance(years, list)
            or type(count) is not int or count != len(windows) or not 0 <= count <= 5
            or type(watch.get('seasonal_candidate_years')) is not int
            or watch['seasonal_candidate_years'] != 5
            or type(watch.get('seasonal_minimum_years')) is not int
            or watch['seasonal_minimum_years'] != 3
            or any(type(year) is not int for year in years)
            or years != sorted(set(years)) or len(years) != count):
        raise ValueError('invalid shipping seasonal coverage')
    values = dict(zip(dates, (point['value'] for point in points)))
    candidates, unverified, means = {}, [], []
    if dates:
        for year in range(dates[-1].year - 5, dates[-1].year):
            try:
                end = dates[-1].replace(year=year)
            except ValueError:  # February 29 has no substituted non-leap endpoint.
                continue
            start = end - timedelta(days=6)
            retained = start >= dates[0]
            window = [values.get(end - timedelta(days=offset)) for offset in range(7)]
            mean = statistics.mean(window) if all(value is not None for value in window) else None
            candidates[year] = (start, end, retained, mean)
            if not retained:
                unverified.append(year)
            elif mean is not None and year not in years:
                raise ValueError('shipping seasonal window omitted despite available history')
    for year, window in zip(years, windows):
        if (not isinstance(window, dict) or type(window.get('year')) is not int
                or window['year'] != year or year not in candidates
                or not number(window.get('mean')) or window['mean'] < 0):
            raise ValueError('invalid shipping seasonal window')
        start, end, retained, expected_mean = candidates[year]
        if window.get('start') != start.isoformat() or window.get('end') != end.isoformat():
            raise ValueError('shipping seasonal dates are not matched complete windows')
        if any(day not in values for day in (end - timedelta(days=i) for i in range(7))
               if day >= dates[0]):
            raise ValueError('shipping seasonal mean differs from history')
        if retained and (expected_mean is None or not math.isclose(
                window['mean'], expected_mean, rel_tol=1e-8, abs_tol=1e-8)):
            raise ValueError('shipping seasonal mean differs from history')
        means.append(expected_mean if retained else window['mean'])
    expected_baseline = statistics.mean(means) if count >= 3 else None
    baseline = watch.get('seasonal_baseline')
    if ('seasonal_baseline' not in watch or (baseline is None) != (expected_baseline is None)
            or baseline is not None and (not number(baseline) or baseline < 0 or not math.isclose(
                baseline, expected_baseline, rel_tol=1e-8, abs_tol=1e-8))):
        raise ValueError('shipping baseline differs from seasonal evidence')
    current_window = [values.get(dates[-1] - timedelta(days=offset)) for offset in range(7)] if dates else []
    current_mean = statistics.mean(current_window) if current_window and all(
        value is not None for value in current_window) else None
    expected_drop = (1 - current_mean / expected_baseline) * 100 if current_mean is not None and expected_baseline else None
    drop = watch.get('below_baseline_pct')
    if ('below_baseline_pct' not in watch or (drop is None) != (expected_drop is None)
            or drop is not None and (not number(drop) or not math.isfinite(expected_drop)
                                    or not math.isclose(drop, expected_drop, rel_tol=1e-8, abs_tol=1e-8))):
        raise ValueError('shipping drop differs from comparison evidence')
    expected_status = 'not evaluated'
    if source_status == 'current' and expected_drop is not None:
        expected_status = 'watch' if expected_drop >= 25 else 'no signal'
    if watch['status'] != expected_status:
        raise ValueError('shipping evaluation differs from comparison evidence')
    return unverified


def check_macro_consistency(report, read):
    """Check published evidence separately from source availability metadata."""
    problems = {}
    unverified_comparisons = {}
    unverified_shipping = {}
    try:
        payload = json.loads(read('macro-watch.json'))
        sources = payload['sources']
        watches, histories = payload['watches'], payload['series']
        if not isinstance(sources, list) or not isinstance(watches, dict) or not isinstance(histories, dict):
            raise ValueError('invalid inventory')
        by_source = {}
        for source in sources:
            if not isinstance(source, dict) or not isinstance(source.get('id'), str):
                raise ValueError('invalid source')
            if source['id'] in by_source:
                raise ValueError('duplicate source')
            by_source[source['id']] = source
        domains = (
            ('currencies', 'currency:', ('USD', 'JPY', 'GBP', 'CHF', 'CNY', 'AUD', 'TRY', 'BRL', 'ZAR', 'INR', 'MXN', 'KRW'), 'latest'),
            ('shipping', 'portwatch:', ('chokepoint1', 'chokepoint2', 'chokepoint3', 'chokepoint4', 'chokepoint5', 'chokepoint6', 'chokepoint7', 'chokepoint11'), 'latest_transits'),
            ('climate', 'climate:', ('global_surface_air_temperature',), 'latest_anomaly_c'),
        )
        for domain, prefix, expected, value_key in domains:
            rows = watches.get(domain)
            if (not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows)
                    or sorted(str(row.get('id')) for row in rows) != sorted(expected)):
                problems[domain] = 'missing, duplicate or unexpected watches'
                continue
            for watch in rows:
                item_id = watch['id']
                source_id = prefix + ('global' if domain == 'climate' else item_id)
                try:
                    source = by_source[source_id]
                    points = histories[domain] if domain == 'climate' else histories[domain][item_id]
                    if not isinstance(points, list):
                        raise ValueError('history must be a list')
                    dates = []
                    for point in points:
                        day = datetime.strptime(point['date'], '%Y-%m-%d').date()
                        value = point['value']
                        if (day.isoformat() != point['date'] or day > report.now.date()
                                or not number(value) or (domain == 'currencies' and value <= 0)
                                or (domain == 'shipping' and value < 0)):
                            raise ValueError('invalid history observation')
                        dates.append(day)
                    if dates != sorted(set(dates)):
                        raise ValueError('history dates must be unique and ascending')
                    if watch.get('source_id') != source_id or watch.get('data_status') != source.get('status'):
                        raise ValueError('watch and source status disagree')
                    allowed_states = {'current', 'late', 'invalid', 'unavailable'}
                    if domain == 'currencies':
                        allowed_states |= {'expected_release_missing', 'snapshot_behind'}
                    if source.get('status') not in allowed_states:
                        raise ValueError('unknown data status')
                    if watch.get('status') not in {'watch', 'no signal', 'not evaluated'}:
                        raise ValueError('unknown evaluation status')
                    if points:
                        if watch.get('observed_at') != points[-1]['date'] or source.get('latest_observation') != points[-1]['date']:
                            raise ValueError('latest observation dates disagree')
                    elif watch.get('observed_at') is not None or source.get('latest_observation') is not None:
                        raise ValueError('observation date has no history')
                    if source['status'] == 'current':
                        if not points or not number(watch.get(value_key)):
                            raise ValueError('current source has no displayed observation')
                        if not math.isclose(watch[value_key], points[-1]['value'], rel_tol=1e-8, abs_tol=1e-8):
                            raise ValueError('displayed latest value differs from history')
                    elif watch.get('status') != 'not evaluated' or watch.get(value_key) is not None:
                        raise ValueError('noncurrent source is displayed or evaluated as current')
                    if domain == 'currencies':
                        unverified = check_currency_comparisons(watch, points, dates, source['status'])
                        if unverified:
                            unverified_comparisons[source_id] = unverified
                    if domain in {'shipping', 'climate'}:
                        mean_key = 'seven_day_average' if domain == 'shipping' else 'seven_day_mean_anomaly_c'
                        displayed_mean = watch.get(mean_key)
                        expected_mean = None
                        if source['status'] == 'current' and points:
                            values = dict(zip(dates, (p['value'] for p in points)))
                            window = [values.get(dates[-1] - timedelta(days=offset)) for offset in range(7)]
                            if all(value is not None for value in window):
                                expected_mean = statistics.mean(window)
                        if expected_mean is None:
                            if displayed_mean is not None or watch['status'] != 'not evaluated':
                                raise ValueError('incomplete or noncurrent weekly mean is displayed or evaluated')
                        elif not number(displayed_mean) or not math.isclose(displayed_mean, expected_mean, rel_tol=1e-8, abs_tol=1e-8):
                            raise ValueError('displayed weekly mean differs from history')
                    if domain == 'shipping':
                        unverified = check_shipping_comparisons(watch, points, dates, source['status'])
                        if unverified:
                            unverified_shipping[source_id] = unverified
                    if domain == 'climate':
                        # Only recent history is published, so this validates the
                        # declared threshold and evaluation, not the 1991–2020
                        # percentile calculation itself. Negative anomalies are valid.
                        threshold = watch.get('same_season_1991_2020_p95_c')
                        if threshold is not None and not number(threshold):
                            raise ValueError('invalid climate threshold')
                        expected_status = 'not evaluated'
                        if expected_mean is not None and threshold is not None:
                            expected_status = 'watch' if expected_mean > threshold else 'no signal'
                        if watch['status'] != expected_status:
                            raise ValueError('climate evaluation differs from comparison evidence')
                except (KeyError, TypeError, ValueError, AttributeError, IndexError, OverflowError) as error:
                    # Keep diagnostics bounded and exclude arbitrary payload text.
                    problems[source_id] = str(error) if isinstance(error, ValueError) and str(error) in {
                        'history must be a list', 'invalid history observation',
                        'history dates must be unique and ascending', 'watch and source status disagree',
                        'unknown data status', 'unknown evaluation status', 'latest observation dates disagree',
                        'observation date has no history', 'current source has no displayed observation',
                        'displayed latest value differs from history',
                        'noncurrent source is displayed or evaluated as current',
                        'incomplete or noncurrent weekly mean is displayed or evaluated',
                        'displayed weekly mean differs from history',
                        'invalid shipping seasonal coverage', 'invalid shipping seasonal window',
                        'shipping seasonal window omitted despite available history',
                        'shipping seasonal dates are not matched complete windows',
                        'shipping seasonal mean differs from history',
                        'shipping baseline differs from seasonal evidence',
                        'shipping drop differs from comparison evidence',
                        'shipping evaluation differs from comparison evidence',
                        'invalid climate threshold',
                        'climate evaluation differs from comparison evidence',
                        'invalid currency comparison evidence', 'currency comparison has no history',
                        'currency denominator date is outside comparison window',
                        'currency denominator date differs from history',
                        'currency change differs from history',
                        'currency comparison omitted despite available history',
                        'currency evaluation differs from comparison evidence',
                    } else 'malformed or missing watch evidence'
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        problems['payload'] = 'missing or unreadable watch evidence'
    report.add('remote.macro_watch.consistency', 'WARN' if problems else 'PASS',
               'Macro Watch values, histories and source states agree',
               {'problems': problems, 'unverified_currency_comparisons': unverified_comparisons,
                'unverified_shipping_years': unverified_shipping})


def check_macro_governance(report, read):
    """Validate the public source contract and per-domain release quorums."""
    problems, degraded = {}, {}
    try:
        payload = json.loads(read('macro-watch.json'))
        sources = payload['sources']
        registry = payload['source_registry']
        advertised = payload['domain_health']
        if not isinstance(sources, list) or not isinstance(registry, dict) or not isinstance(advertised, dict):
            raise ValueError('invalid source-governance inventory')
        by_id = {}
        for source in sources:
            if not isinstance(source, dict) or not isinstance(source.get('id'), str):
                raise ValueError('invalid source record')
            if source['id'] in by_id:
                raise ValueError('duplicate source')
            by_id[source['id']] = source
        if set(registry) != set(SOURCE_REGISTRY) or set(by_id) != set(SOURCE_REGISTRY):
            raise ValueError('source registry and published source inventory differ')
        for source_id, expected in SOURCE_REGISTRY.items():
            registered = registry.get(source_id)
            source = by_id.get(source_id)
            if not isinstance(registered, dict) or not isinstance(source, dict):
                raise ValueError('source metadata missing')
            for field in ('domain', 'publisher', 'source_url', 'cadence', 'expected_lag_days',
                          'freshness_budget_days', 'revision_policy', 'reuse_status'):
                if registered.get(field) != expected.get(field) or source.get(field) != expected.get(field):
                    raise ValueError('source metadata differs from registry')
        calculated = assess_domain_health(sources)
        if set(advertised) != set(calculated):
            raise ValueError('domain health inventory differs from registered domains')
        for domain, result in calculated.items():
            actual = advertised.get(domain)
            if not isinstance(actual, dict) or any(actual.get(key) != value for key, value in result.items()):
                problems[domain] = 'published quorum does not match source states'
            elif not result['quorum_met']:
                degraded[domain] = {'current_sources': result['current_sources'],
                                    'source_count': result['source_count'],
                                    'minimum_current': result['minimum_current']}

        watches = payload['watches']
        histories = payload['series']
        context_domains = (
            ('sovereign_debt', 'debt:us', 'sovereign_debt', ('total_public_debt', 'debt_held_by_public')),
            ('capital_flows', 'flows:tic', 'capital_flows',
             ('total_net_inflows_millions', 'private_net_inflows_millions', 'official_net_inflows_millions')),
        )
        for domain, source_id, history_key, value_keys in context_domains:
            rows = watches.get(domain)
            points = histories.get(history_key)
            matching_rows = [row for row in rows if isinstance(row, dict) and row.get('source_id') == source_id] if isinstance(rows, list) else []
            if len(matching_rows) != 1 or not isinstance(points, list):
                problems[domain] = 'context series or history missing'
                continue
            source, watch = by_id[source_id], matching_rows[0]
            dates = [datetime.strptime(point['date'], '%Y-%m-%d').date() for point in points]
            if dates != sorted(set(dates)) or any(day > report.now.date() for day in dates):
                problems[domain] = 'history dates are invalid'
                continue
            if watch.get('source_id') != source_id or watch.get('data_status') != source.get('status'):
                problems[domain] = 'watch and source status disagree'
            elif points and (watch.get('observed_at') != points[-1]['date']
                             or source.get('latest_observation') != points[-1]['date']):
                problems[domain] = 'latest observation dates disagree'
            elif not points and (watch.get('observed_at') is not None or source.get('latest_observation') is not None):
                problems[domain] = 'observation date has no history'
            for key in value_keys:
                expected_value = points[-1].get(key) if points and source.get('status') == 'current' else None
                value = watch.get(key)
                if expected_value is None:
                    if value is not None:
                        problems[domain] = 'noncurrent source is displayed as current'
                elif not number(value) or not math.isclose(value, expected_value, rel_tol=1e-8, abs_tol=1e-8):
                    problems[domain] = 'displayed value differs from source history'

        holdings_id = 'flows:tic_holdings'
        holdings_rows = watches.get('capital_flows', [])
        holdings_watches = [row for row in holdings_rows if isinstance(row, dict) and row.get('source_id') == holdings_id]
        holdings_points = histories.get('treasury_holdings')
        if len(holdings_watches) != 1 or not isinstance(holdings_points, list):
            problems[holdings_id] = 'holdings watch or history missing'
        else:
            source, watch = by_id[holdings_id], holdings_watches[0]
            fields = ('grand_total_billions', 'all_other_billions', 'foreign_official_billions')
            dates = [datetime.strptime(point['date'], '%Y-%m-%d').date() for point in holdings_points]
            ordinals = [day.year * 12 + day.month for day in dates]
            if (dates != sorted(set(dates))
                    or any(day > report.now.date() or day.day != calendar.monthrange(day.year, day.month)[1] for day in dates)
                    or (ordinals and ordinals != list(range(ordinals[0], ordinals[-1] + 1)))):
                problems[holdings_id] = 'holdings history dates are invalid'
            for point in holdings_points:
                countries = point.get('countries')
                if (not isinstance(countries, list) or not countries
                        or any(not isinstance(p, dict) or not isinstance(p.get('country'), str)
                               or not p['country'] or p['country'] in ('Grand Total', 'All Other')
                               or p['country'].startswith('Of Which:') or not number(p.get('holdings_billions'))
                               or p['holdings_billions'] < 0 for p in countries)
                        or len({p['country'] for p in countries}) != len(countries)
                        or countries != sorted(countries, key=lambda p: (-p['holdings_billions'], p['country']))
                        or any(not number(point.get(key)) or point[key] < 0 for key in fields)):
                    problems[holdings_id] = 'holdings history values are invalid'
                    break
                total, other, official = (point[key] for key in fields)
                if (total <= 0 or not 0 <= official <= total or not 0 <= other <= total
                        or abs(sum(p['holdings_billions'] for p in countries) + other - total) > 0.05 * (len(countries) + 2) + 1e-8):
                    problems[holdings_id] = 'holdings totals do not reconcile'
                    break
            latest = holdings_points[-1] if holdings_points else None
            expected_date = latest['date'] if latest else None
            current = source.get('status') == 'current'
            if (watch.get('data_status') != source.get('status') or watch.get('observed_at') != expected_date
                    or source.get('latest_observation') != expected_date or (current and not latest)):
                problems[holdings_id] = 'holdings source, watch and history disagree'
            elif holdings_id not in problems:
                expected_rank = latest['countries'][:10] if current else []
                if watch.get('top_country_holdings') != expected_rank:
                    problems[holdings_id] = 'holdings ranking differs from current source history'
                for key in fields:
                    expected = latest[key] if current else None
                    value = watch.get(key)
                    if expected is None and value is not None or expected is not None and (not number(value) or value != expected):
                        problems[holdings_id] = 'holdings summary differs from current source history'

        debt_rows = watches.get('sovereign_debt')
        auction_watch = [row for row in debt_rows if isinstance(row, dict) and row.get('source_id') == 'debt:auctions'] if isinstance(debt_rows, list) else []
        auction_history = histories.get('treasury_auctions')
        if len(auction_watch) != 1 or not isinstance(auction_history, list):
            problems['debt:auctions'] = 'auction results or history missing'
        else:
            source, watch = by_id['debt:auctions'], auction_watch[0]
            keys = [(datetime.strptime(point['date'], '%Y-%m-%d').date(),
                     str(point.get('security_type', '')), str(point.get('security_term', '')))
                    for point in auction_history]
            if keys != sorted(set(keys)) or any(day > report.now.date() for day, _, _ in keys):
                problems['debt:auctions'] = 'auction history dates are invalid'
            elif watch.get('data_status') != source.get('status'):
                problems['debt:auctions'] = 'auction watch and source status disagree'
            elif auction_history and (watch.get('observed_at') != max(point['date'] for point in auction_history)
                                      or source.get('latest_observation') != watch.get('observed_at')):
                problems['debt:auctions'] = 'auction observation dates disagree'
            elif not auction_history and (watch.get('observed_at') is not None or source.get('latest_observation') is not None):
                problems['debt:auctions'] = 'auction observation date has no history'
            elif source.get('status') != 'current' and any(watch.get(key) is not None for key in ('latest_high_yield_pct', 'latest_bid_to_cover_ratio')):
                problems['debt:auctions'] = 'noncurrent auction source is displayed as current'
            elif source.get('status') == 'current' and auction_history:
                latest = max(auction_history, key=lambda point: (point['date'], point.get('security_type', ''), point.get('security_term', '')))
                for target, field in (('latest_high_yield_pct', 'high_yield_pct'), ('latest_bid_to_cover_ratio', 'bid_to_cover_ratio')):
                    expected = latest.get(field)
                    value = watch.get(target)
                    if expected is None and value is not None or expected is not None and (not number(value) or not math.isclose(value, expected, rel_tol=1e-8, abs_tol=1e-8)):
                        problems['debt:auctions'] = 'displayed auction result differs from source history'

        trade_rows = watches.get('trade')
        trade_histories = histories.get('trade')
        if not isinstance(trade_rows, list) or not isinstance(trade_histories, dict):
            problems['trade'] = 'trade context or history missing'
        else:
            if sorted(row.get('source_id') for row in trade_rows if isinstance(row, dict)) != ['trade:exports', 'trade:imports']:
                problems['trade'] = 'missing, duplicate or unexpected trade watches'
            for kind in ('exports', 'imports'):
                source_id, points = f'trade:{kind}', trade_histories.get(kind)
                matching = [row for row in trade_rows if isinstance(row, dict) and row.get('source_id') == source_id]
                if len(matching) != 1 or not isinstance(points, list):
                    problems['trade'] = 'trade series or history missing'
                    continue
                source, watch = by_id[source_id], matching[0]
                dates = [datetime.strptime(point['date'], '%Y-%m-%d').date() for point in points]
                if dates != sorted(set(dates)) or any(day > report.now.date() for day in dates):
                    problems['trade'] = 'trade history dates are invalid'
                    continue
                if watch.get('data_status') != source.get('status'):
                    problems['trade'] = 'trade watch and source status disagree'
                elif points and (watch.get('observed_at') != points[-1]['date']
                                 or source.get('latest_observation') != points[-1]['date']):
                    problems['trade'] = 'trade observation dates disagree'
                else:
                    expected_value = points[-1].get('value_millions') if points and source.get('status') == 'current' else None
                    value = watch.get('value_millions')
                    if expected_value is None and value is not None:
                        problems['trade'] = 'noncurrent trade source is displayed as current'
                    elif expected_value is not None and (not number(value) or not math.isclose(value, expected_value, rel_tol=1e-8, abs_tol=1e-8)):
                        problems['trade'] = 'trade value differs from source history'
    except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError, OverflowError):
        problems['payload'] = 'invalid or missing source-governance payload'
    report.add('remote.macro_watch.governance', 'FAIL' if problems else 'WARN' if degraded else 'PASS',
               'Source registry and domain-specific release quorums are internally consistent',
               {'problems': problems, 'domains_below_quorum': degraded})

def check_remote(report, site_url, get=fetch, required=False, expected_manifest_sha256=None):
    if not site_url:
        report.add('remote.config', 'FAIL' if required else 'WARN',
                   'Published-site monitoring is configured',
                   {'monitored': False, 'reason': 'SITE_URL is unset'}, alert=required)
        return
    parsed = urlparse(site_url)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        report.add('remote.config', 'FAIL', 'SITE_URL is an HTTPS URL without credentials, query, or fragment')
        return
    base = site_url.rstrip('/')
    report.add('remote.config', 'PASS', 'Published-site monitoring is configured', {'site_url': base, 'monitored': True})
    started = time.monotonic()
    try:
        page = get(base + '/').decode('utf-8')
        valid = all(marker in page for marker in ['Mosaic Income', '/js/app.js', '/styles.css', 'id="content"'])
        latency = round(time.monotonic() - started, 3)
        report.add('remote.uptime', 'FAIL' if not valid else 'WARN' if latency > 10 else 'PASS',
                   'Homepage responds with the Mosaic Income application shell', {'seconds': latency})
    except Exception:
        report.add('remote.uptime', 'FAIL', 'Homepage is reachable over verified HTTPS')
        return
    assets = {'js/app.js': b'effectiveObservation', 'js/model.js': b'function simulate',
              'js/ecb-calendar.js': b'function assessPublication',
              'styles.css': b'.masthead', 'assets/plotly.min.js': b'plotly',
              'assets/mosaic-income-wordmark.png': b'\x89PNG\r\n\x1a\n'}
    failed = []
    for name, marker in assets.items():
        try:
            if marker not in get(base + '/' + name):
                failed.append(name)
        except Exception:
            failed.append(name)
    report.add('remote.assets', 'FAIL' if failed else 'PASS',
               'Core scripts, styles, charts, and logo return their expected content', {'failed': failed})
    cached = {}

    def read(name):
        if name not in cached:
            cached[name] = get(base + '/data/' + name)
        return cached[name]
    inspect_bundle(report, 'remote', read, parallel=True,
                   expected_manifest_sha256=expected_manifest_sha256)
    check_macro_sources(report, read)
    check_macro_consistency(report, read)
    check_macro_governance(report, read)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data-dir', type=Path, default=ROOT / 'web/data')
    parser.add_argument('--site-url', default='')
    parser.add_argument('--require-site', action='store_true')
    parser.add_argument('--remote-only', action='store_true')
    parser.add_argument('--expected-manifest', type=Path,
                        help='Local manifest from this deployment; require exact remote SHA-256 match')
    parser.add_argument('--report', type=Path, default=ROOT / 'test-results/health.json')
    args = parser.parse_args(argv)
    report = Report()
    expected_digest = None
    if args.expected_manifest is not None:
        try:
            raw = args.expected_manifest.read_bytes()
            manifest = json.loads(raw)
            if not isinstance(manifest, dict) or not isinstance(manifest.get('files'), dict) or not manifest['files']:
                raise ValueError('Invalid intended manifest')
            expected_digest = hashlib.sha256(raw).hexdigest()
        except (OSError, ValueError, TypeError):
            report.add('remote.release.expected_input', 'FAIL',
                       'Intended deployment manifest is readable valid JSON with a nonempty file inventory')
    if not args.remote_only:
        check_local(report, args.data_dir)
    check_remote(report, args.site_url,
                 required=args.require_site or args.expected_manifest is not None,
                 expected_manifest_sha256=expected_digest)
    payload = report.payload()
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(payload, indent=2) + '\n')
    print(json.dumps({'status': payload['status'], 'counts': payload['counts'],
                      'alert_required': payload['alert_required'], 'report': str(args.report)}))
    return 1 if payload['status'] == 'FAIL' else 0


if __name__ == '__main__':
    sys.exit(main())
