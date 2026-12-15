"""Synthetic Table 5 fixtures; never used as published observations."""
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
import requests

import macro_watch


TABLE = """Table 5: Major Foreign Holders of Treasury Securities
Holdings at end of time period
Billions of dollars

Country\t2026-10\t2026-09
Example A\t60.0\t55.0
Example B\t20.0\t21.0
All Other\t20.0\t24.0
Grand Total\t100.0\t100.0
Of Which: Foreign Official\t30.0\t31.0
Of Which: Foreign Official Treasury Bills\t5.0\t6.0
Of Which: Foreign Official T-Bonds & Notes\t25.0\t25.0

Notes:
Custody caveat.
"""


def test_parse_month_end_and_exclude_aggregates_from_rankings():
    points = macro_watch.parse_tic_holdings(TABLE)
    assert [p["date"] for p in points] == ["2026-09-30", "2026-10-31"]
    latest = points[-1]
    assert latest["grand_total_billions"] == 100
    assert latest["foreign_official_billions"] == 30
    assert latest["all_other_billions"] == 20
    assert latest["countries"] == [{"country": "Example A", "holdings_billions": 60},
                                   {"country": "Example B", "holdings_billions": 20}]


@pytest.mark.parametrize("broken", [
    TABLE.replace("Billions of dollars", "Millions of dollars"),
    TABLE.replace("2026-10", "2026-09"),
    TABLE.replace("2026-10", "2026-11"),
    TABLE.replace("60.0", ""),
    TABLE.replace("60.0", "-60.0"),
    TABLE.replace("60.0", "NaN"),
    TABLE.replace("Example B", "Example A"),
    TABLE.replace("Grand Total", "Unknown"),
    TABLE.replace("All Other", "Unknown"),
    TABLE.replace("100.0", "110.0"),
    TABLE.replace("30.0", "130.0"),
    "<html>source error</html>",
])
def test_parser_rejects_untrustworthy_tables(broken):
    with pytest.raises(ValueError):
        macro_watch.parse_tic_holdings(broken)


def test_rounding_tolerance_matches_published_precision():
    assert macro_watch.parse_tic_holdings(TABLE.replace("60.0", "60.1"))


@pytest.mark.parametrize("now,status", [
    (datetime(2026, 12, 15, tzinfo=timezone.utc), "current"),
    (datetime(2027, 1, 24, tzinfo=timezone.utc), "current"),
    (datetime(2027, 1, 25, tzinfo=timezone.utc), "late"),
    (datetime(2026, 10, 15, tzinfo=timezone.utc), "unavailable"),
])
def test_fetch_withholds_noncurrent_totals_and_rankings(monkeypatch, now, status):
    monkeypatch.setattr(macro_watch, "_get", lambda url: SimpleNamespace(text=TABLE))
    watch, source, points = macro_watch._fetch_tic_holdings(now)
    assert source["status"] == watch["data_status"] == status
    assert source["freshness_budget_days"] == 85
    assert (watch["grand_total_billions"] == 100) == (status == "current")
    assert bool(watch["top_country_holdings"]) == (status == "current")
    assert bool(points) == (status != "unavailable")


def test_source_failure_does_not_create_a_position(monkeypatch):
    def unavailable(url):
        raise requests.Timeout("private diagnostic")
    monkeypatch.setattr(macro_watch, "_get", unavailable)
    watch, source, points = macro_watch._fetch_tic_holdings(datetime(2026, 12, 15, tzinfo=timezone.utc))
    assert source["status"] == "unavailable"
    assert source["error"] == "Source request timed out"
    assert watch["grand_total_billions"] is None and watch["top_country_holdings"] == [] and not points
