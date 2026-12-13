from datetime import date, datetime, timezone

import pytest
from ecb_calendar import assess_publication, expected_publication, is_target_day


def stamp(text):
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


@pytest.mark.parametrize('when,expected,deadline', [
    ('2026-12-13T12:00', '2026-12-11', '2026-12-11T17:00:00+00:00'),
    ('2026-12-14T14:59', '2026-12-11', '2026-12-11T17:00:00+00:00'),
    ('2026-12-14T16:59', '2026-12-11', '2026-12-11T17:00:00+00:00'),
    ('2026-12-14T17:00', '2026-12-14', '2026-12-14T17:00:00+00:00'),
    ('2026-12-25T18:00', '2026-12-24', '2026-12-24T17:00:00+00:00'),
    ('2027-01-01T18:00', '2026-12-31', '2026-12-31T17:00:00+00:00'),
    ('2026-04-06T18:00', '2026-04-02', '2026-04-02T16:00:00+00:00'),
    ('2026-03-30T15:59', '2026-03-27', '2026-03-27T17:00:00+00:00'),
    ('2026-03-30T16:00', '2026-03-30', '2026-03-30T16:00:00+00:00'),
    ('2026-10-26T16:59', '2026-10-23', '2026-10-23T16:00:00+00:00'),
    ('2026-10-26T17:00', '2026-10-26', '2026-10-26T17:00:00+00:00'),
])
def test_latest_due_fixing_uses_frankfurt_calendar(when, expected, deadline):
    observed, due = expected_publication(stamp(when))
    assert observed.isoformat() == expected
    assert due.isoformat() == deadline


@pytest.mark.parametrize('observed,retrieved,when,status', [
    ('2026-12-11', '2026-12-13T12:00', '2026-12-13T12:00', 'current'),
    ('2026-12-11', '2026-12-14T14:00', '2026-12-14T14:00', 'current'),
    ('2026-12-11', '2026-12-14T17:00', '2026-12-14T17:01', 'expected_release_missing'),
    ('2026-12-11', '2026-12-14T06:25', '2026-12-14T17:01', 'snapshot_behind'),
    ('2026-12-14', '2026-12-14T17:00', '2026-12-14T17:01', 'current'),
    ('2026-12-24', '2026-12-25T18:00', '2026-12-25T18:00', 'current'),
    ('2026-12-25', '2026-12-25T18:00', '2026-12-25T18:00', 'invalid'),
    ('2026-12-15', '2026-12-14T17:00', '2026-12-14T17:01', 'invalid'),
    ('2026-12-14', '2026-12-11T18:00', '2026-12-14T17:01', 'invalid'),
    ('2026-12-14', '2026-12-14T17:10', '2026-12-14T17:01', 'invalid'),
])
def test_observation_and_retrieval_are_independent(observed, retrieved, when, status):
    result = assess_publication(date.fromisoformat(observed), stamp(retrieved), stamp(when))
    assert result['publication_status'] == status
    assert result['publication_timezone'] == 'Europe/Berlin'
    assert result['publication_grace_hours'] == 2


def test_error_and_missing_retrieval_are_not_current():
    now = stamp('2026-12-14T18:00')
    assert assess_publication(date(2026, 12, 14), now, now, 'timeout')['publication_status'] == 'unavailable'
    assert assess_publication(None, now, now)['publication_status'] == 'unavailable'
    assert assess_publication(date(2026, 12, 14), None, now)['publication_status'] == 'invalid'
    assert assess_publication(date(2026, 12, 14), datetime(2026, 12, 14), now)['publication_status'] == 'invalid'


def test_office_holidays_are_not_target_closures():
    assert is_target_day(date(2026, 12, 24))
    assert is_target_day(date(2026, 12, 31))
    for day in (date(2026, 1, 1), date(2026, 4, 3), date(2026, 4, 6), date(2026, 5, 1), date(2026, 12, 25), date(2026, 12, 26)):
        assert not is_target_day(day)


@pytest.mark.parametrize('assessment', ['2026-12-14T17:01', '2026-12-15T17:01', '2026-12-16T17:01'])
def test_verified_missing_fixing_cannot_recover_as_time_passes(assessment):
    result = assess_publication(date(2026, 12, 11), stamp('2026-12-14T17:01'), stamp(assessment))
    assert result['publication_status'] == 'expected_release_missing'
    assert result['missed_observation_date'] == '2026-12-14'
    assert result['missed_publication_deadline'] == '2026-12-14T17:00:00+00:00'
    assert result['expected_observation_date'] == assessment[:10]


@pytest.mark.parametrize('observed,retrieved,assessment,status,missed', [
    ('2026-12-11', '2026-12-15T06:25', '2026-12-15T06:25', 'expected_release_missing', '2026-12-14'),
    ('2026-12-14', '2026-12-15T06:25', '2026-12-15T06:25', 'current', None),
    ('2026-12-14', '2026-12-14T17:01', '2026-12-15T17:01', 'snapshot_behind', None),
    ('2026-12-15', '2026-12-15T17:01', '2026-12-15T17:01', 'current', None),
    # Retrieval two minutes ahead is tolerated, not evidence of a future deadline.
    ('2026-12-11', '2026-12-14T17:01', '2026-12-14T16:59', 'current', None),
])
def test_new_observation_can_clear_prior_omission(observed, retrieved, assessment, status, missed):
    result = assess_publication(date.fromisoformat(observed), stamp(retrieved), stamp(assessment))
    assert result['publication_status'] == status
    assert result['missed_observation_date'] == missed
    if missed is None:
        assert result['missed_publication_deadline'] is None


def test_transport_failure_does_not_claim_successful_retrieval_omission():
    result = assess_publication(date(2026, 12, 11), stamp('2026-12-14T17:01'),
                               stamp('2026-12-15T17:01'), error='timeout')
    assert result['publication_status'] == 'unavailable'
    assert result['missed_observation_date'] is None
    assert result['missed_publication_deadline'] is None
