from dataclasses import replace
from unittest.mock import Mock
import pandas as pd
import pytest
from risk_catalog import BY_ID, INDICATORS, DOMAINS
from risk_data import RiskDataService, assess, transform_frame, clean_frame


def frame(sid, dates, values):
    return pd.DataFrame({'date': dates, sid: values})


def test_catalog_is_unique_and_bounded():
    assert 75 <= len(INDICATORS) <= 125
    assert len(BY_ID) == len(INDICATORS)
    assert {i.domain for i in INDICATORS} == set(DOMAINS)
    assert not {'TEDRATE', 'MICH', 'FRBKCLMCILA'} & BY_ID.keys()
    for i in INDICATORS:
        assert i.raw_unit and i.source_url.startswith('https://')
        assert i.frequency in {'daily', 'weekly', 'monthly', 'quarterly'}
        assert i.transform in {'level', 'yoy'}


def test_mapping_meaning():
    assert 'All bank loan' in BY_ID['DRALACBS'].name
    assert 'four-week' in BY_ID['IC4WSA'].name
    assert 'option-adjusted' in BY_ID['BAMLC0A0CM'].name
    assert BY_ID['T10Y2Y'].unit == 'percentage points'


@pytest.mark.parametrize('sid,age,status', [('DGS10',10,'fresh'),('DGS10',11,'stale'),('IC4WSA',21,'fresh'),('IC4WSA',22,'stale'),('UNRATE',100,'fresh'),('UNRATE',101,'stale'),('A191RL1Q225SBEA',210,'fresh'),('A191RL1Q225SBEA',211,'stale')])
def test_frequency_specific_freshness(sid, age, status):
    now = pd.Timestamp('2026-10-08')
    result = assess(frame(sid,[now-pd.Timedelta(days=age)],[2]), BY_ID[sid], now)
    assert result.status == status
    if status == 'stale':
        assert result.watch == 'Unavailable'


@pytest.mark.parametrize('values', [[None], ['.'], [float('inf')], ['bad']])
def test_unusable_is_missing_not_neutral(values):
    sid = 'T10Y2Y'
    result = assess(frame(sid,['2026-10-07'],values), BY_ID[sid],'2026-10-08')
    assert result.status == 'missing'
    assert result.value is None
    assert result.watch == 'Unavailable'


def test_future_observation_is_invalid():
    sid = 'T10Y2Y'
    result = assess(frame(sid,['2026-10-09'],[10]), BY_ID[sid],'2026-10-08')
    assert result.status == 'invalid'
    assert result.value is None


@pytest.mark.parametrize('value,watch', [(29,'Not triggered'),(30,'Not triggered'),(31,'Watch')])
def test_watch_threshold(value, watch, monkeypatch):
    # Preserve strict-greater-than boundary coverage without re-enabling a
    # rights-held production series or attaching a synthetic rule to live data.
    import risk_data
    sid = 'SYNTHETIC_DAILY_WATCH'
    indicator = replace(BY_ID['DGS10'], series_id=sid, name='Synthetic test index')
    monkeypatch.setitem(risk_data.WATCH_RULES, sid, ('gt', 30, 'Synthetic test threshold'))
    result = assess(frame(sid,['2026-10-07'],[value]), indicator,'2026-10-08')
    assert result.watch == watch


def test_stale_watch_cannot_trigger():
    # An inverted eligible Treasury spread would trigger if freshly observed.
    sid = 'T10Y2Y'
    assert assess(frame(sid,['2026-10-07'],[-1]), BY_ID[sid],'2026-10-08').watch == 'Watch'
    result = assess(frame(sid,['2020-01-01'],[-1]), BY_ID[sid],'2026-10-08')
    assert (result.status, result.watch) == ('stale', 'Unavailable')


@pytest.mark.parametrize('value', [29, 30, 31])
def test_vix_never_reports_observation_or_threshold_even_with_a_synthetic_fresh_value(value):
    result = assess(frame('VIXCLS',['2026-10-07'],[value]), BY_ID['VIXCLS'],'2026-10-08')
    assert (result.status, result.value, result.observed_at, result.watch) == (
        'rights-withheld', None, None, 'Unavailable')


def test_zero_is_valid():
    result = assess(frame('T10Y2Y',['2026-10-07'],[0]), BY_ID['T10Y2Y'],'2026-10-08')
    assert result.value == 0
    assert result.status == 'fresh'


def test_yoy_leap_day_and_daily_holiday_tolerance():
    values = frame('SYNTHETIC_DAILY',['2023-02-28','2024-02-29'],[100,110])
    assert transform_frame(values,replace(BY_ID['SP500'], series_id='SYNTHETIC_DAILY')).iloc[-1]['SYNTHETIC_DAILY'] == pytest.approx(10)
    values = frame('SYNTHETIC_DAILY',['2025-10-03','2026-10-05'],[100,110])
    assert transform_frame(values,replace(BY_ID['SP500'], series_id='SYNTHETIC_DAILY')).iloc[-1]['SYNTHETIC_DAILY'] == pytest.approx(10)


@pytest.mark.parametrize('prior_date,prior', [('2025-08-01',100),('2025-09-01',0),('2025-09-01',-1)])
def test_yoy_missing_or_invalid_base(prior_date, prior):
    values = frame('CPIAUCSL',[prior_date,'2026-09-01'],[prior,110])
    result = assess(values,BY_ID['CPIAUCSL'],'2026-10-08')
    assert result.status == 'insufficient history'
    assert result.value is None


def test_quarterly_yoy():
    values = frame('USSTHPI',['2025-04-01','2026-04-01'],[200,210])
    assert transform_frame(values,BY_ID['USSTHPI']).iloc[-1]['USSTHPI'] == pytest.approx(5)


def test_no_old_transformed_value_substituted_for_missing_latest_base():
    values = frame('CPIAUCSL',['2025-08-01','2026-08-01','2026-09-01'],[100,105,106])
    assert assess(values,BY_ID['CPIAUCSL'],'2026-10-08').value is None


def test_clean_orders_deduplicates_and_discards_bad_dates():
    values = frame('DGS10',['2026-10-07','bad','2026-10-06','2026-10-07'],[1,4,2,3])
    assert clean_frame(values,'DGS10')['DGS10'].tolist() == [2,3]


def test_service_requests_extra_prior_year():
    client = Mock()
    client.get_series.return_value = pd.DataFrame()
    RiskDataService(fred=client).fetch(replace(BY_ID['SP500'], series_id='SYNTHETIC_DAILY'),365,'2026-10-08')
    assert pd.Timestamp(client.get_series.call_args.kwargs['start_date']) < pd.Timestamp('2024-10-08')


def test_eia_routed_to_eia_with_requested_history():
    fred, eia = Mock(), Mock()
    eia.get_series.return_value = pd.DataFrame()
    RiskDataService(fred=fred,eia=eia).fetch(BY_ID['ELEC.PRICE.US-RES.M'],7300,'2026-10-08')
    assert eia.get_series.call_args.kwargs['days'] == 7305
    fred.get_series.assert_not_called()


def test_api_revisions_override_archive_and_history_preserved():
    archive, fred = Mock(), Mock()
    archive.get_fred_series.return_value = frame('DGS10',['2026-10-01','2026-10-06'],[2,3])
    fred.get_series.return_value = frame('DGS10',['2026-10-06','2026-10-07'],[4,5])
    result = RiskDataService(fred=fred,archive=archive).fetch(BY_ID['DGS10'],30,'2026-10-08')
    assert result.frame['DGS10'].tolist() == [2,4,5]
    assert result.provenance == 'FRED API + S3 history'


def test_failed_api_can_use_stale_archive_but_not_signal():
    archive, fred = Mock(), Mock()
    sid = 'T10Y2Y'
    archive.get_fred_series.return_value = frame(sid,['2026-09-01'],[-1])
    fred.get_series.side_effect = RuntimeError('api_key=secret')
    result = RiskDataService(fred=fred,archive=archive).fetch(BY_ID[sid],365,'2026-10-08')
    assert result.provenance == 'S3 archive'
    assert 'secret' not in result.error
    obs = assess(result.frame,BY_ID[sid],'2026-10-08')
    assert (obs.status, obs.watch) == ('stale', 'Unavailable')


def test_api_failure_without_archive_remains_missing():
    fred = Mock()
    fred.get_series.side_effect = RuntimeError('offline')
    result = RiskDataService(fred=fred).fetch(BY_ID['DGS10'],365,'2026-10-08')
    assert result.frame.empty
    assert result.provenance == 'Unavailable'


def test_static_data_service_has_no_aws_dependency():
    assert RiskDataService().archive is None


def test_leap_day_transform_restores_chronological_order():
    from risk_data import transform_frame
    values=frame('SYNTHETIC_DAILY',['2023-02-28','2024-02-28','2024-02-29','2024-03-01'],[100,110,111,112])
    transformed=transform_frame(values,replace(BY_ID['SP500'], series_id='SYNTHETIC_DAILY'))
    assert transformed.date.is_monotonic_increasing
    assert transformed.date.iloc[-1]==pd.Timestamp('2024-03-01')


def test_case_shiller_current_release_is_not_mistaken_for_a_stale_feed(monkeypatch):
    import risk_data
    import indicator_guidance
    # Synthetic cadence fixtures only: exercise independent calendar logic
    # beneath the publication guard, which remains separately tested.
    monkeypatch.setattr(risk_data, 'WITHHELD_IDS', risk_data.WITHHELD_IDS - {'CSUSHPINSA'})
    monkeypatch.setattr(indicator_guidance, 'WITHHELD_IDS', indicator_guidance.WITHHELD_IDS - {'CSUSHPINSA'})
    from risk_data import freshness_context
    from indicator_guidance import data_warning, direction
    sid = 'CSUSHPINSA'
    values = frame(sid, ['2025-07-01','2026-07-01'], [100.,102.])
    timing = freshness_context(BY_ID[sid], '2026-07-01')
    # Published schedule: July released Sep 29; August next due Oct 27, 2026.
    assert timing['next_update_expected'] == '2026-10-27'
    assert timing['deadline'] == '2026-11-03'
    assert timing['grace_calendar_days'] == 7
    assert assess(values, BY_ID[sid], '2026-10-23').status == 'fresh'
    assert assess(values, BY_ID[sid], '2026-11-03').status == 'fresh'
    overdue = assess(values, BY_ID[sid], '2026-11-04')
    assert overdue.status == 'stale' and overdue.watch == 'Unavailable'
    assert '2026-11-03' in data_warning(overdue, BY_ID[sid])
    assert 'days beyond' not in data_warning(overdue, BY_ID[sid])
    assert direction(values, BY_ID[sid], '2026-11-04').label == 'Not evaluated'
    # Generic monthly series still fail at their original 100-day boundary.
    assert BY_ID['UNRATE'].max_age_days == 100
    assert assess(frame('UNRATE', ['2026-07-01'], [4.]), BY_ID['UNRATE'], '2026-10-23').status == 'stale'


def test_case_shiller_release_rollovers_and_missing_data_fail_closed(monkeypatch):
    import risk_data
    monkeypatch.setattr(risk_data, 'WITHHELD_IDS', risk_data.WITHHELD_IDS - {'CSUSHPINSA'})
    from risk_data import freshness_context
    sid = 'CSUSHPINSA'
    # October's successor is November, released the following January.
    assert freshness_context(BY_ID[sid], '2025-10-01')['next_update_expected'] == '2026-01-27'
    for reference in pd.date_range('2020-01-01','2030-12-01',freq='MS'):
        rule = freshness_context(BY_ID[sid], reference)
        release = pd.Timestamp(rule['next_update_expected'])
        assert release.weekday() == 1 and (release + pd.Timedelta(days=7)).month != release.month
        assert (pd.Timestamp(rule['deadline']) - reference).days <= BY_ID[sid].max_age_days
    assert assess(frame(sid, [], []), BY_ID[sid], '2026-10-23').status == 'missing'
    assert assess(frame(sid, ['2026-11-01'], [100.]), BY_ID[sid], '2026-10-23').status == 'invalid'
    assert assess(frame(sid, ['2026-07-01'], [100.]), BY_ID[sid], '2026-10-23').status == 'insufficient history'


def test_quarterly_publication_budgets_do_not_expire_before_next_cycle():
    from risk_catalog import QUARTERLY_RELEASE_LAGS
    from risk_data import freshness_context
    for sid in QUARTERLY_RELEASE_LAGS:
        indicator = BY_ID[sid]
        values = frame(sid, ['2025-04-01', '2026-04-01'], [100., 102.])
        timing = freshness_context(indicator, '2026-04-01')
        assert timing['method'] == 'quarterly publication budget'
        assert assess(values, indicator, '2026-10-31').status == 'fresh'
        assert assess(values, indicator, timing['deadline']).status == 'fresh'
        overdue = pd.Timestamp(timing['deadline']) + pd.Timedelta(days=1)
        result = assess(values, indicator, overdue)
        assert result.status == 'stale' and result.watch == 'Unavailable'
        from indicator_guidance import data_warning
        assert timing['deadline'] in data_warning(result, indicator)
        assert assess(frame(sid, [], []), indicator, '2026-10-31').status == 'missing'
        assert assess(frame(sid, ['2027-01-01'], [102.]), indicator, '2026-10-31').status == 'invalid'
    assert freshness_context(BY_ID['OPHPBS'], '2026-04-01')['deadline'] == '2026-11-21'
    assert freshness_context(BY_ID['TDSP'], '2026-04-01')['deadline'] == '2027-01-10'
    # Calendar rollovers (including leap years) follow quarter ends.
    assert freshness_context(BY_ID['OPHPBS'], '2023-10-01')['deadline'] == '2024-05-22'
    assert freshness_context(BY_ID['A191RL1Q225SBEA'], '2026-04-01')['method'] == 'observation age'


def census_release():
    from release_timing import CENSUS_RELEASE_URL, CENSUS_SCHEDULE_URL
    return {'period': '2026-10-01', 'published_at': '2026-12-16',
            'next_release': '2027-01-15', 'source_url': CENSUS_RELEASE_URL,
            'schedule_url': CENSUS_SCHEDULE_URL}


def test_census_publisher_ahead_preserves_real_stale_fred_observation(monkeypatch):
    from risk_data import assess_result, result_freshness_context
    from indicator_guidance import direction
    monkeypatch.setattr('release_timing.get_census_release_calendar', census_release)
    indicator = BY_ID['ISRATIO']
    fred = Mock()
    fred.get_series.return_value = frame('ISRATIO', ['2026-09-01'], [1.33])
    now = '2026-12-16'
    result = RiskDataService(fred=fred).fetch(indicator, 365, now)
    obs = assess_result(result, indicator, now)
    assert (obs.observed_at, obs.value, obs.age_days, obs.status, obs.watch) == (
        '2026-09-01', 1.33, 106, 'stale', 'Unavailable')
    assert direction(result.frame, indicator, now=now, observation=obs).label == 'Not evaluated'
    assert result_freshness_context(result, indicator, obs.observed_at, now) == {
        'method': 'observation age', 'max_age_days': 100}
    assert result.warnings == (
        'Census published observations for the 2026-10-01 reference period on 2026-12-16; '
        'the latest usable observation in this FRED retrieval is from 2026-09-01. '
        'Using observation-age budget; no newer usable observation was returned in this retrieval.',)


def test_census_matching_fred_period_keeps_verified_calendar(monkeypatch):
    from risk_data import assess_result, result_freshness_context
    monkeypatch.setattr('release_timing.get_census_release_calendar', census_release)
    indicator = BY_ID['ISRATIO']
    fred = Mock()
    fred.get_series.return_value = frame('ISRATIO', ['2026-10-01'], [1.33])
    now = '2026-12-16'
    result = RiskDataService(fred=fred).fetch(indicator, 365, now)
    obs = assess_result(result, indicator, now)
    assert obs.status == 'fresh'
    assert obs.observed_at == '2026-10-01'
    timing = result_freshness_context(result, indicator, obs.observed_at, now)
    assert timing['method'] == 'publisher release calendar'
    assert timing['deadline'] == '2027-01-22'
    assert result.warnings == ()


@pytest.mark.parametrize('changes,observed', [
    ({'source_url': 'https://example.com'}, '2026-09-01'),
    ({'schedule_url': 'https://example.com'}, '2026-09-01'),
    ({'published_at': '2026-12-17'}, '2026-09-01'),
    ({'published_at': 'not a date'}, '2026-09-01'),
    ({'published_at': '2026-12-16T00:00:00'}, '2026-09-01'),
    ({'next_release': '2026-12-16'}, '2026-09-01'),
    ({'period': '2026-10-02'}, '2026-09-01'),
    ({}, '2026-08-01'),
    ({}, '2026-09-02'),
])
def test_unverified_publisher_ahead_evidence_keeps_generic_warning(monkeypatch, changes, observed):
    monkeypatch.setattr('release_timing.get_census_release_calendar',
                        lambda: {**census_release(), **changes})
    fred = Mock()
    fred.get_series.return_value = frame('ISRATIO', [observed], [1.33])
    result = RiskDataService(fred=fred).fetch(BY_ID['ISRATIO'], 365, '2026-12-16')
    assert result.warnings == (
        'Publisher release evidence invalid or mismatched; using observation-age budget',)


def test_census_release_parser_and_lag_diagnostic():
    from release_timing import parse_census_release, publisher_ahead_warning
    current = ('<h1>Manufacturing and Trade Inventories and Sales: October 2026</h1>'
               '<p>FOR IMMEDIATE RELEASE: Wednesday, December 16, 2026</p>')
    schedule = '<table><tr><td>November 2026</td><td>January 15, 2027</td></tr></table>'
    release = parse_census_release(current, schedule)
    assert release == census_release()
    assert publisher_ahead_warning(BY_ID['ISRATIO'], '2026-09-01', release,
                                   '2026-12-16') is not None


def test_census_calendar_unavailable_keeps_age_fallback(monkeypatch):
    from risk_data import assess_result
    def unavailable():
        raise RuntimeError('unavailable')
    monkeypatch.setattr('release_timing.get_census_release_calendar', unavailable)
    fred = Mock()
    fred.get_series.return_value = frame('ISRATIO', ['2026-09-01'], [1.33])
    indicator = BY_ID['ISRATIO']
    result = RiskDataService(fred=fred).fetch(indicator, 365, '2026-12-16')
    assert result.warnings == ('Census release calendar unavailable; using observation-age budget',)
    assert assess_result(result, indicator, '2026-12-16').status == 'stale'
