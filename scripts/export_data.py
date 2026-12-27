"""Publish validated public data, never credentials, as static browser assets."""
import argparse
from dataclasses import asdict
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
import shutil
import tempfile
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'engine'))
from release_paths import release_companions, release_id_for
from source_rights import WITHHELD_IDS, withheld_row, withheld_series
from nyfed_reference_rights import reference_rate_rights, attach_history_reference_rights
from market_history_rights import MARKER as MARKET_HOLD_MARKER, POLICY as MARKET_HOLD_POLICY, publication_valid


def records(frame, index=False):
    if index:
        frame = frame.rename_axis('date').reset_index()
    return json.loads(frame.to_json(orient='records', date_format='iso', double_precision=15))


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',', ':')))


def export(output, offline=False):
    import pandas as pd
    from risk_catalog import INDICATORS, DOMAINS, WATCH_RULES, RULE_SOURCES
    from risk_data import RiskDataService, FetchResult, assess_result, transform_frame, result_freshness_context
    from indicator_guidance import GUIDES, direction, data_warning
    from market_history_catalog import REGIMES, SERIES
    import market_history_data as history
    import portfolio_stress as portfolio
    from macro_components import (fetch_cpi, fetch_gdp, cpi_periods,
                                  MacroData, CPI_GROUPS, CPI_DETAIL, CPI_WEIGHTS, GDP_ROWS, GDP_STACK)
    from cpi_approximation import approximate_october_2025, current_cpi_estimate, SOURCE, METHOD
    from macro_watch import build_macro_watch
    from research_context import household_context, sovereign_context, validate_context, HOUSEHOLD_METRICS, BIS_METRICS
    from treasury_curve import build_curve_context, validate_curve_context
    from corporate_valuation import valuation_context, validate_valuation
    from twse_valuation import build_twse, validate_twse
    from implied_erp import build_erp, validate_erp
    from wdi_equity_size import build_size_context, validate_size_context
    from commodity_inventory import build_inventory, validate_inventory
    from real_dollar_index import build_real_dollar, validate_real_dollar
    from boomer_cycle import build_boomer_context
    from company_research import build_company_research, validate_company_research
    from global_company import build_global_company, validate_global_company
    now = datetime.now(timezone.utc)
    generated = now.isoformat()
    release_id = release_id_for(generated)
    service = RiskDataService()
    indicators = []
    for n, item in enumerate(INDICATORS):
        # No archive, publisher request, transform, or stale fallback for rights-held data.
        if item.series_id in WITHHELD_IDS:
            indicators.append(withheld_row(item.series_id, generated))
            write(output / 'series' / f'{item.series_id}.json', withheld_series(item.series_id, generated))
            continue
        result = (FetchResult(pd.DataFrame(columns=['date', item.series_id]), 'Unavailable', generated,
                              'Live feeds have not been configured.', live_ok=False)
                  if offline else service.fetch(item, lookback_days=0, now=now))
        observation = assess_result(result, item, now)
        movement = direction(result.frame, item, now=now, observation=observation)
        timing = result_freshness_context(result, item, observation.observed_at, now)
        row = {**asdict(item), 'unit': item.unit, 'source_url': item.source_url,
               'max_age_days': item.max_age_days, 'observation': asdict(observation),
               'direction': asdict(movement), 'guide': asdict(GUIDES[item.series_id]),
               'warning': data_warning(observation, item), 'timing': timing,
               'provenance': result.provenance, 'retrieved': result.fetched_at,
               'live_ok': result.live_ok, 'error': result.error, 'warnings': list(result.warnings),
               'rule': WATCH_RULES.get(item.series_id), 'rule_source': RULE_SOURCES.get(item.series_id),
               'estimate': current_cpi_estimate(result.frame, item, observation) if result.live_ok is True else None}
        rights = reference_rate_rights(item.series_id)
        if rights is not None:
            row['reference_rate_rights'] = rights
        indicators.append(row)
        series_data = {'series_id': item.series_id, 'generated': generated,
                       'points': records(transform_frame(result.frame, item))}
        if rights is not None:
            series_data['reference_rate_rights'] = rights
        # Preserve the observed index level alongside the 12-month growth history.
        if item.series_id == 'SP500':
            series_data['raw_points'] = records(result.frame)
        write(output / 'series' / f'{item.series_id}.json', series_data)
        if not offline and (n + 1) % 10 == 0:
            print(f'Prepared {n + 1}/{len(INDICATORS)} indicators', flush=True)
    write(output / 'catalog.json', {'schema': 1, 'generated': generated, 'release_id': release_id,
          'expires': (now + timedelta(hours=36)).isoformat(),
          MARKET_HOLD_MARKER: MARKET_HOLD_POLICY,
          'mode': 'offline' if offline else 'scheduled', 'research_context_schema': 2, 'treasury_curve_schema': 1, 'corporate_valuation_schema': 1, 'twse_valuation_schema': 1, 'implied_erp_schema': 1, 'wdi_equity_size_schema': 1, 'commodity_inventory_schema': 1, 'real_dollar_schema': 1, 'boomer_cycle_schema': 1, 'company_research_schema': 1, 'global_company_research_schema': 1, 'domains': DOMAINS, 'indicators': indicators})
    data = history.load_history()
    cases = []
    for regime in REGIMES:
        variants = {}
        for pre in [False, True]:
            variants['pre' if pre else 'full'] = {
                'market': [],
                'evidence': records(history.evidence_rows(data, regime, pre)),
                'indicators': {sid: {'definition': asdict(SERIES[sid]),
                                    'points': records(history.indicator_window(data, sid, regime, pre), index=True)}
                               for sid in regime.indicators}}
        cases.append({**json.loads(json.dumps(asdict(regime))), 'variants': variants,
                      'archives': records(history.archived_rows(data, regime))})
    teaching = attach_history_reference_rights({MARKET_HOLD_MARKER: MARKET_HOLD_POLICY, 'cases': cases, 'manifest': data.manifest})
    if not publication_valid(teaching):
        raise ValueError('Historical teaching snapshot violates market publication hold.')
    write(output / 'history.json', teaching)
    returns, metadata = portfolio.load_history()
    write(output / 'portfolio.json', {'returns': records(returns.reset_index()),
                                      'manifest': metadata, 'scenarios': portfolio.SCENARIOS,
                                      'assets': portfolio.ASSETS})
    cpi = MacroData(errors=['Live CPI feed has not been configured.']) if offline else fetch_cpi()
    gdp = MacroData(errors=['Live GDP feed has not been configured.']) if offline else fetch_gdp()
    approximated, provenance = approximate_october_2025(cpi.frame)
    def period_records(periods):
        return {m: {key: records(frame, index=True) for key, frame in values.items()} for m, values in periods.items()}
    write(output / 'macro.json', {
        'generated': generated, 'expires': (now + timedelta(hours=36)).isoformat(),
        'cpi': {'source': cpi.source, 'errors': cpi.errors, 'retrieved': cpi.retrieved,
                'groups': CPI_GROUPS, 'detail': CPI_DETAIL, 'weights': CPI_WEIGHTS,
                'indexes': records(cpi.frame, index=True),
                'periods': period_records(cpi_periods(cpi.frame)),
                'approximation': {'source': SOURCE, 'method': METHOD, 'indexes': provenance,
                    'periods': period_records(cpi_periods(approximated, cpi.frame)) if provenance else {}}},
        'gdp': {'source': gdp.source, 'errors': gdp.errors, 'retrieved': gdp.retrieved,
                'rows': GDP_ROWS, 'stack': GDP_STACK, 'points': records(gdp.frame, index=True)}})
    if offline:
        macro_watch = {'schema': 1, 'generated': generated, 'sources': [],
                       'watches': {'currencies': [], 'shipping': [], 'climate': []},
                       'series': {'currencies': {}, 'shipping': {}, 'climate': {}},
                       'method_note': 'Offline preview: live global macro sources were not fetched.'}
    else:
        macro_watch = build_macro_watch(now, batch_ecb=True)
    write(output / 'macro-watch.json', macro_watch)
    household = household_context(now, offline=offline)
    validate_context(household, HOUSEHOLD_METRICS, datetime.now(timezone.utc), generated)
    write(output / 'household-stress.json', household)
    sovereign = sovereign_context(now, offline=offline)
    validate_context(sovereign, BIS_METRICS, datetime.now(timezone.utc), generated)
    write(output / 'global-sovereign.json', sovereign)
    curve = build_curve_context(now, offline=offline)
    validate_curve_context(curve, datetime.now(timezone.utc), generated)
    write(output / 'treasury-curve.json', curve)
    valuation = valuation_context(now, offline=offline)
    validate_valuation(valuation, datetime.now(timezone.utc), generated)
    write(output / 'corporate-valuation.json', valuation)
    twse = build_twse(now, offline=offline)
    validate_twse(twse, datetime.now(timezone.utc), generated)
    write(output / 'twse-valuation.json', twse)
    erp = build_erp(now, offline=offline)
    validate_erp(erp, datetime.now(timezone.utc), generated)
    write(output / 'implied-erp.json', erp)
    equity_size = build_size_context(now, offline=offline)
    validate_size_context(equity_size, datetime.now(timezone.utc), generated)
    write(output / 'wdi-equity-size.json', equity_size)
    inventory = build_inventory(now, offline=offline)
    validate_inventory(inventory, datetime.now(timezone.utc), generated)
    write(output / 'commodity-inventory.json', inventory)
    dollar = build_real_dollar(now, offline=offline)
    validate_real_dollar(dollar, datetime.now(timezone.utc), generated)
    write(output / 'real-dollar-index.json', dollar)
    write(output / 'boomer-source.json', build_boomer_context(now, offline=offline))
    companies = build_company_research(now, offline=offline)
    validate_company_research(companies, generated)
    write(output / 'company-research.json', companies)
    global_companies = build_global_company(now, offline=offline, domestic=companies)
    validate_global_company(global_companies, generated, datetime.now(timezone.utc))
    write(output / 'global-company-research.json', global_companies)
    # Keep canonical endpoints for the existing browser and independent monitor.
    # The staging directory holds only this generation; copy bytes, don't reserialize.
    canonical = {'macro.json', 'macro-watch.json', 'household-stress.json',
                 'global-sovereign.json', 'treasury-curve.json', 'corporate-valuation.json', 'twse-valuation.json', 'implied-erp.json', 'wdi-equity-size.json', 'commodity-inventory.json', 'real-dollar-index.json', 'company-research.json', 'global-company-research.json',
                 *[f'series/{item.series_id}.json' for item in INDICATORS]}
    for source, target in release_companions(canonical, release_id).items():
        destination = output / target
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(output / source, destination)
    good = sum(row['live_ok'] is True for row in indicators)
    manifest = {'schema': 1, 'generated': generated, 'release_id': release_id, 'live_feeds': good, 'total_feeds': len(indicators),
                MARKET_HOLD_MARKER: MARKET_HOLD_POLICY,
                'research_context_schema': 2,
                'treasury_curve_schema': 1,
                'corporate_valuation_schema': 1,
                'twse_valuation_schema': 1,
                'implied_erp_schema': 1,
                'wdi_equity_size_schema': 1,
                'commodity_inventory_schema': 1,
                'real_dollar_schema': 1,
                'boomer_cycle_schema': 1,
                'company_research_schema': 1,
                'global_company_research_schema': 1,
                'macro_watch_sources_current': sum(s.get('status') == 'current' for s in macro_watch['sources']),
                'macro_watch_sources_total': len(macro_watch['sources']),
                'files': {str(p.relative_to(output)): hashlib.sha256(p.read_bytes()).hexdigest()
                          for p in sorted(output.rglob('*.json')) if p.name != 'manifest.json'}}
    if not offline:
        from reading_archive import retain, fetch_previous
        retain(output, manifest, datetime.now(timezone.utc), fetch_previous)
    write(output / 'manifest.json', manifest)
    print(f'Export complete: {good}/{len(indicators)} live feeds; historical snapshots verified.', flush=True)
    return manifest


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--offline', action='store_true')
    parser.add_argument('--env-file', type=Path)
    parser.add_argument('--output', type=Path, default=ROOT / 'web/data')
    parser.add_argument('--require-live', action='store_true')
    args = parser.parse_args()
    if args.env_file:
        from dotenv import load_dotenv
        load_dotenv(args.env_file, override=False)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    # Stage first: failures never replace the last complete published snapshot.
    with tempfile.TemporaryDirectory(prefix='.mosaic-export-', dir=args.output.parent) as staging:
        candidate=Path(staging)/'data'
        result = export(candidate, args.offline)
        if args.require_live and result['live_feeds'] < 65:
            raise SystemExit('Publication stopped: fewer than 65 live feeds verified; keep the previous deployment.')
        previous=Path(staging)/'previous'
        if args.output.exists():
            args.output.rename(previous)
        try:
            candidate.rename(args.output)
        except BaseException:
            if previous.exists():previous.rename(args.output)
            raise
