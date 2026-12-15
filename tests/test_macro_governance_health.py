"""Independent remote-checker validation of source registry and domain health."""
from datetime import datetime, timezone
import json

from macro_sources import SOURCE_REGISTRY, assess_domain_health
from scripts.check_health import Report, check_macro_governance


def sample_payload():
    observed = "2026-12-11"
    sources = []
    for source_id, metadata in SOURCE_REGISTRY.items():
        sources.append({"id": source_id, **metadata, "status": "current",
                        "latest_observation": observed, "retrieved": "2026-12-13T00:00:00Z"})
    holdings_day = "2026-10-31"
    holdings_countries = [{"country": "Example A", "holdings_billions": 60.0}, {"country": "Example B", "holdings_billions": 20.0}]
    next(s for s in sources if s["id"] == "flows:tic_holdings")["latest_observation"] = holdings_day
    holdings_point = {"date": holdings_day, "grand_total_billions": 100.0, "all_other_billions": 20.0, "foreign_official_billions": 30.0, "countries": holdings_countries}
    payload = {
        "sources": sources,
        "source_registry": SOURCE_REGISTRY,
        "domain_health": assess_domain_health(sources),
        "watches": {
            "sovereign_debt": [
                {"source_id": "debt:us", "data_status": "current", "observed_at": observed,
                 "total_public_debt": 38.0, "debt_held_by_public": 30.0},
                {"source_id": "debt:auctions", "data_status": "current", "observed_at": observed,
                 "latest_high_yield_pct": 4.3, "latest_bid_to_cover_ratio": 2.8},
            ],
            "capital_flows": [{"source_id": "flows:tic", "data_status": "current", "observed_at": observed,
                                "total_net_inflows_millions": 100.0, "private_net_inflows_millions": 80.0,
                                "official_net_inflows_millions": 20.0},
                              {"source_id": "flows:tic_holdings", "data_status": "current", "observed_at": holdings_day,
                               "grand_total_billions": 100.0, "all_other_billions": 20.0, "foreign_official_billions": 30.0,
                               "top_country_holdings": holdings_countries}],
            "trade": [
                {"source_id": "trade:exports", "data_status": "current", "observed_at": observed, "value_millions": 300.0},
                {"source_id": "trade:imports", "data_status": "current", "observed_at": observed, "value_millions": 320.0},
            ],
        },
        "series": {
            "sovereign_debt": [{"date": observed, "total_public_debt": 38.0, "debt_held_by_public": 30.0}],
            "treasury_auctions": [{"date": observed, "security_type": "Note", "security_term": "10-Year",
                                   "high_yield_pct": 4.3, "bid_to_cover_ratio": 2.8}],
            "capital_flows": [{"date": observed, "total_net_inflows_millions": 100.0,
                               "private_net_inflows_millions": 80.0, "official_net_inflows_millions": 20.0}],
            "treasury_holdings": [holdings_point],
            "trade": {"exports": [{"date": observed, "value_millions": 300.0}],
                      "imports": [{"date": observed, "value_millions": 320.0}]},
        },
    }
    return payload


def run(payload):
    report = Report(datetime(2026, 12, 13, tzinfo=timezone.utc))
    check_macro_governance(report, lambda _: json.dumps(payload))
    return report.payload()["gates"][0]


def test_governance_check_accepts_consistent_registry_histories_and_quorums():
    gate = run(sample_payload())
    assert gate["id"] == "remote.macro_watch.governance"
    assert gate["status"] == "PASS"


def test_governance_check_rejects_unregistered_or_mismatched_source_metadata():
    payload = sample_payload()
    payload["sources"][0]["freshness_budget_days"] = 999
    gate = run(payload)
    assert gate["status"] == "FAIL"
    assert gate["details"]["problems"]


def test_governance_check_allows_same_date_for_distinct_treasury_securities():
    payload = sample_payload()
    payload["series"]["treasury_auctions"] = [
        {"date": "2026-12-11", "security_type": "Bill", "security_term": "4-Week",
         "high_yield_pct": None, "bid_to_cover_ratio": 3.1},
        {"date": "2026-12-11", "security_type": "Note", "security_term": "10-Year",
         "high_yield_pct": 4.3, "bid_to_cover_ratio": 2.8},
    ]
    gate = run(payload)
    assert gate["status"] == "PASS"


def test_governance_check_rejects_duplicate_treasury_security_key():
    payload = sample_payload()
    record = payload["series"]["treasury_auctions"][0].copy()
    payload["series"]["treasury_auctions"].append(record)
    gate = run(payload)
    assert gate["status"] == "FAIL"
    assert gate["details"]["problems"]["debt:auctions"] == "auction history dates are invalid"


def test_governance_rejects_holdings_values_or_rank_diverging_from_history():
    for key, value in (("grand_total_billions", 101.0), ("top_country_holdings", [])):
        payload = sample_payload()
        payload["watches"]["capital_flows"][1][key] = value
        gate = run(payload)
        assert gate["status"] == "FAIL"
        assert "flows:tic_holdings" in gate["details"]["problems"]


def test_governance_rejects_non_reconciling_holdings():
    payload = sample_payload()
    payload["series"]["treasury_holdings"][0]["all_other_billions"] = 0.0
    assert run(payload)["status"] == "FAIL"


def test_governance_allows_late_holdings_without_current_values():
    payload = sample_payload()
    source = next(s for s in payload["sources"] if s["id"] == "flows:tic_holdings")
    source["status"] = "late"
    watch = payload["watches"]["capital_flows"][1]
    watch.update(data_status="late", grand_total_billions=None, all_other_billions=None, foreign_official_billions=None, top_country_holdings=[])
    payload["domain_health"] = assess_domain_health(payload["sources"])
    assert run(payload)["status"] == "PASS"
    watch["grand_total_billions"] = 100.0
    assert run(payload)["status"] == "FAIL"
