"""ECB reference-rate release calendar; grace is Mosaic policy, not an ECB SLA.

ECB publishes around 16:00 Frankfurt time on TARGET working days:
https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html
https://www.ecb.europa.eu/ecb/contacts/working-hours/html/index.en.html
"""
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

FRANKFURT = ZoneInfo('Europe/Berlin')
GRACE_HOURS = 2


def _easter(year):
    """Gregorian Easter (Meeus/Jones/Butcher)."""
    a = year % 19
    b, c = divmod(year, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    month, day = divmod(h + l - 7 * m + 114, 31)
    return date(year, month, day + 1)


def is_target_day(day):
    easter = _easter(day.year)
    return (day.weekday() < 5
            and (day.month, day.day) not in {(1, 1), (5, 1), (12, 25), (12, 26)}
            and day not in {easter - timedelta(days=2), easter + timedelta(days=1)})


def expected_publication(now):
    """Return the most recent fixing whose local publication plus grace is due."""
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError('ECB calendar requires a timezone-aware assessment time')
    local = now.astimezone(FRANKFURT)
    day = local.date()
    while True:
        deadline = datetime.combine(day, time(16), FRANKFURT) + timedelta(hours=GRACE_HOURS)
        if is_target_day(day) and deadline <= local:
            return day, deadline.astimezone(timezone.utc)
        day -= timedelta(days=1)


def assess_publication(observed, retrieved, now, error=None):
    expected, deadline = expected_publication(now)
    missed, missed_deadline = None, None
    if error or observed is None:
        status = 'unavailable'
    elif (not isinstance(retrieved, datetime) or retrieved.tzinfo is None
          or retrieved.utcoffset() is None or retrieved > now + timedelta(minutes=5)):
        status = 'invalid'
    elif (observed > now.astimezone(FRANKFURT).date()
          or observed > retrieved.astimezone(FRANKFURT).date()
          or not is_target_day(observed)):
        status = 'invalid'
    elif observed >= expected:
        status = 'current'
    else:
        # Keep a fixing already known missing at successful retrieval unresolved.
        # A later deadline cannot turn that evidence into an unknown snapshot.
        # Tolerated clock skew must not create a deadline in the future.
        due_at_retrieval, retrieval_deadline = expected_publication(min(retrieved, now))
        if observed < due_at_retrieval:
            status = 'expected_release_missing'
            missed, missed_deadline = due_at_retrieval, retrieval_deadline
        else:
            # No successful request after the unfulfilled deadline: publisher
            # availability is unknown, rather than an established omission.
            status = 'snapshot_behind'
    return {
        'publication_status': status,
        'missed_observation_date': missed.isoformat() if missed else None,
        'missed_publication_deadline': missed_deadline.isoformat() if missed_deadline else None,
        'expected_observation_date': expected.isoformat(),
        'publication_deadline': deadline.isoformat(),
        'publication_timezone': 'Europe/Berlin',
        'publication_grace_hours': GRACE_HOURS,
    }
