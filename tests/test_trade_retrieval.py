"""Verify the two approved trade series and the boundaries between source paths."""
from datetime import datetime, timedelta, timezone
from unittest.mock import Mock, call

import pytest
import requests

import macro_watch as watch
from macro_sources import assess_domain_health


NOW = datetime(2026, 12, 19, 12, tzinfo=timezone.utc)
START = NOW.date().replace(year=2006, day=1)
SECRET = "test-value-never-publish"


@pytest.fixture
def api(monkeypatch):
    monkeypatch.setenv("FRED_API_KEY", SECRET)
    monkeypatch.setattr(watch, "_get", Mock(side_effect=AssertionError("No second route")))
    fetch = Mock()
    monkeypatch.setattr(watch, "fetch_observations", fetch)
    yield fetch
    watch._get.assert_not_called()


def test_configured_export_uses_same_bea_series_dates_units_and_quorum(api):
    def observations(series, **kwargs):
        amount = "300000" if series == "BOPTEXP" else "340000"
        return [("2025-10-01", "250000"), ("2026-09-01", "."), ("2026-10-01", amount)]

    api.side_effect = observations
    watches, sources, histories = watch._fetch_trade(NOW)
    api.assert_has_calls([call(sid, start=START, as_of=NOW.date()) for sid in ("BOPTEXP", "BOPTIMP")],
                         any_order=True)
    assert api.call_count == 2
    assert [s["url"].split("/")[-1] for s in sources] == ["BOPTEXP", "BOPTIMP"]
    assert all(s["latest_observation"] == "2026-10-01" and s["freshness_budget_days"] == 120 for s in sources)
    assert all("FRED API" in s["note"] for s in sources)
    assert histories["exports"] == [{"date": "2025-10-01", "value_millions": 250000.0},
                                    {"date": "2026-10-01", "value_millions": 300000.0}]
    assert [w["value_millions"] for w in watches] == [300000, 340000]
    assert watches[0]["change_1y_pct"] == pytest.approx(20)
    assert all(w["same_month_trade_balance_millions"] == -40000 for w in watches)
    assert assess_domain_health(sources)["trade"]["quorum_met"]
    assert SECRET not in str((watches, sources, histories))


@pytest.mark.parametrize("failure", [
    watch.FredError("http", 403), requests.Timeout(SECRET), ValueError(SECRET),
])
def test_failure_cannot_switch_routes_leak_error_or_create_a_balance(api, failure, capsys):
    def observations(series, **kwargs):
        if series == "BOPTIMP":
            raise failure
        return [("2026-10-01", "300000")]

    api.side_effect = observations
    watches, sources, histories = watch._fetch_trade(NOW)
    assert api.call_count == 2
    assert [s["status"] for s in sources] == ["current", "unavailable"]
    if isinstance(failure, watch.FredError):
        assert "HTTP 403" in sources[1]["error"]
    assert histories["imports"] == [] and watches[1]["value_millions"] is None
    assert all(row.get("same_month_trade_balance_millions") is None for row in watches)
    assert not assess_domain_health(sources)["trade"]["quorum_met"]
    out = capsys.readouterr()
    assert SECRET not in out.out + out.err + str((watches, sources, histories))


@pytest.mark.parametrize("rows", [
    [], [("2026-10-01", ".")], [("2026-10-01", "300"), ("2026-10-01", "350")],
    [("2026-10-01", "300"), ("2026-11-01", "broken")], [("2026-10-02", "300")],
    [("2026-10-01", "NaN")], [("2027-01-01", "300")], [("2006-01-01", "300")],
])
def test_invalid_or_empty_api_rows_cannot_promote_a_partial_value(api, rows):
    api.return_value = rows
    watches, sources, histories = watch._fetch_trade(NOW)
    assert all(row["status"] == "unavailable" and row["error"] for row in sources)
    assert not any(histories.values())
    assert all(row["value_millions"] is None for row in watches)


def test_late_api_values_remain_historical(api):
    api.return_value = [("2026-03-01", "300000")]
    watches, sources, histories = watch._fetch_trade(NOW)
    assert all(row["status"] == "late" for row in sources)
    assert all(row["value_millions"] is None and row["same_month_trade_balance_millions"] is None
               for row in watches)
    assert all(histories.values())
    assert not assess_domain_health(sources)["trade"]["quorum_met"]


def test_keyless_export_still_uses_graph_csv_only(monkeypatch):
    monkeypatch.delenv("FRED_API_KEY", raising=False)
    api = Mock()
    get = Mock(return_value=Mock(text="observation_date,BOPTEXP\n2026-10-01,300000\n"))
    monkeypatch.setattr(watch, "_get", get)
    monkeypatch.setattr(watch, "fetch_observations", api)
    _, _, points = watch._fetch_trade_series("exports", "BOPTEXP", NOW)
    get.assert_called_once_with(watch.FRED_GRAPH_CSV, params={"id": "BOPTEXP", "cosd": START.isoformat()})
    api.assert_not_called()
    assert points == [{"date": "2026-10-01", "value_millions": 300000.0}]


def test_api_vintage_uses_chicago_day_before_local_midnight(api):
    api.return_value = [("2026-10-01", "300000")]
    early_utc = NOW.replace(hour=2)
    watch._fetch_trade_series("exports", "BOPTEXP", early_utc)
    day = NOW.date() - timedelta(days=1)
    api.assert_called_once_with("BOPTEXP", start=day.replace(year=2006, day=1), as_of=day)


@pytest.mark.parametrize("text", [
    "observation_date,BOPTIMP\n2026-10-01,300\n",
    "observation_date,BOPTEXP,BOPTEXP\n2026-10-01,300,350\n",
    "observation_date,BOPTEXP\n2026-10-01,300\n2026-10-01,350\n",
    "observation_date,BOPTEXP\n2026-10-01,300\n2026-11-01,garbled\n",
])
def test_graph_csv_requires_exact_series_and_valid_table(text):
    with pytest.raises(ValueError):
        watch.parse_fred_csv(text, "BOPTEXP")

def test_midmonth_request_includes_the_first_month_label(api):
    api.return_value = [("2006-12-01", "100"), ("2026-10-01", "250")]
    _, _, points = watch._fetch_trade_series("exports", "BOPTEXP", NOW)
    assert api.call_args.kwargs["start"].isoformat() == "2006-12-01"
    assert points[0]["date"] == "2006-12-01"
