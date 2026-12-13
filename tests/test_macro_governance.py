"""Parsing and per-domain release quorum tests for Macro Watch sources."""
from datetime import datetime, timezone
from unittest.mock import Mock

import macro_watch
from macro_sources import DOMAIN_QUORUMS, SOURCE_REGISTRY, assess_domain_health


def test_treasury_debt_parser_discards_invalid_values_and_sorts_rows():
    payload = {"data": [
        {"record_date": "2026-12-10", "tot_pub_debt_out_amt": "38", "debt_held_public_amt": "30"},
        {"record_date": "bad", "tot_pub_debt_out_amt": "1", "debt_held_public_amt": "1"},
        {"record_date": "2026-12-09", "tot_pub_debt_out_amt": "37", "debt_held_public_amt": "29"},
        {"record_date": "2026-12-11", "tot_pub_debt_out_amt": "NaN", "debt_held_public_amt": "31"},
    ]}
    assert [row["date"] for row in macro_watch.parse_debt_rows(payload)] == ["2026-12-09", "2026-12-10"]


def test_tic_parser_reads_total_private_and_official_monthly_flows():
    values = ["0"] * 32
    values[29], values[30], values[31] = "155318", "266964", "-5958"
    text = "TIC monthly table\n2026-Sep " + " ".join(values) + "\ninvalid row\n"
    assert macro_watch.parse_tic_history(text) == [{
        "date": "2026-09-01", "total_net_inflows_millions": 155318.0,
        "private_net_inflows_millions": 266964.0, "official_net_inflows_millions": -5958.0,
    }]


def test_tic_country_holdings_parser_keeps_months_and_excludes_non_country_totals():
    text = (
        "Table 5\nCountry\t2026-09\t2026-08\n"
        "Japan\t1063.1\t1068.3\nChina, Mainland\t563.9\t590.7\n"
        "All Other\t1800.0\t1790.0\nGrand Total\t9200.0\t9300.0\n"
        "Of Which: Foreign Official\t3700.0\t3800.0\n"
    )
    assert macro_watch.parse_tic_holdings(text) == [
        {"country": "China, Mainland", "date": "2026-08-01", "holdings_billions": 590.7},
        {"country": "China, Mainland", "date": "2026-09-01", "holdings_billions": 563.9},
        {"country": "Grand Total", "date": "2026-08-01", "holdings_billions": 9300.0},
        {"country": "Grand Total", "date": "2026-09-01", "holdings_billions": 9200.0},
        {"country": "Japan", "date": "2026-08-01", "holdings_billions": 1068.3},
        {"country": "Japan", "date": "2026-09-01", "holdings_billions": 1063.1},
    ]


def test_tic_holdings_missing_latest_grand_total_is_unavailable(monkeypatch):
    now = datetime(2026, 12, 13, tzinfo=timezone.utc)
    response = Mock()
    response.text = "Country\\t2026-09\\nJapan\\t1063.1\\n"
    monkeypatch.setattr(macro_watch, "_get", lambda *args, **kwargs: response)
    watch, source, _ = macro_watch._fetch_tic_holdings(now)
    assert source["status"] == "unavailable"
    assert "Grand Total" in source["error"]
    assert watch["top_country_holdings"] == []


def test_tic_country_holdings_fetch_is_context_and_keeps_total_separate(monkeypatch):
    now = datetime(2026, 12, 13, tzinfo=timezone.utc)
    response = Mock()
    response.text = "Country\t2026-09\t2026-08\nJapan\t1063.1\t1068.3\nGrand Total\t9241.2\t9316.7\n"
    monkeypatch.setattr(macro_watch, "_get", lambda *args, **kwargs: response)
    watch, source, series = macro_watch._fetch_tic_holdings(now)
    assert source["id"] == "flows:tic_holdings"
    assert source["status"] == "current"
    assert watch["status"] == "context"
    assert watch["grand_total_billions"] == 9241.2
    assert watch["top_country_holdings"] == [{"country": "Japan", "holdings_billions": 1063.1}]
    assert series["Japan"] == [{"date": "2026-08-01", "value": 1068.3}, {"date": "2026-09-01", "value": 1063.1}]


def test_fred_trade_parser_keeps_finite_rows_and_drops_missing_values():
    csv_text = "observation_date,BOPTEXP\n2026-10-01,331355\n2026-09-01,.\n2026-08-01,320000\n"
    assert macro_watch.parse_fred_csv(csv_text, "BOPTEXP") == [
        {"date": "2026-08-01", "value_millions": 320000.0},
        {"date": "2026-10-01", "value_millions": 331355.0},
    ]


def test_source_registry_has_policy_for_every_published_domain():
    domains = {entry["domain"] for entry in SOURCE_REGISTRY.values()}
    assert domains == set(DOMAIN_QUORUMS)
    assert all(entry.get("publisher") and entry.get("source_url") and entry.get("revision_policy") and entry.get("reuse_status")
               for entry in SOURCE_REGISTRY.values())
    assert SOURCE_REGISTRY["flows:tic_holdings"]["freshness_budget_days"] == 75


def test_domain_quorums_isolate_source_failures():
    sources = [
        {"id": f"currency:{code}", "domain": "currencies", "status": "current"}
        for code in ("USD", "JPY", "GBP", "AUD", "CHF", "CNY", "TRY", "BRL")
    ] + [
        {"id": "currency:ZAR", "domain": "currencies", "status": "unavailable"},
        {"id": "currency:INR", "domain": "currencies", "status": "late"},
        {"id": "currency:MXN", "domain": "currencies", "status": "late"},
        {"id": "currency:KRW", "domain": "currencies", "status": "late"},
        {"id": "debt:us", "domain": "sovereign_debt", "status": "unavailable"},
        {"id": "flows:tic", "domain": "capital_flows", "status": "current"},
        {"id": "trade:exports", "domain": "trade", "status": "current"},
        {"id": "trade:imports", "domain": "trade", "status": "unavailable"},
    ]
    health = assess_domain_health(sources)
    assert health["currencies"]["quorum_met"] is True
    assert health["currencies"]["status"] == "partial"
    assert health["capital_flows"]["status"] == "current"
    assert health["sovereign_debt"]["status"] == "unavailable"
    assert health["trade"]["quorum_met"] is False
    assert health["shipping"]["status"] == "unavailable"


def test_published_macro_payload_contains_registry_quorums_and_all_domains(monkeypatch):
    def source(source_id):
        return {"id": source_id, "domain": SOURCE_REGISTRY[source_id]["domain"], "status": "current"}

    currencies = [source(f"currency:{code}") for code in ("USD", "JPY", "GBP", "CHF", "CNY", "AUD", "TRY", "BRL", "ZAR", "INR", "MXN", "KRW")]
    shipping = [source(f"portwatch:{port}") for port in ("chokepoint1", "chokepoint2", "chokepoint3", "chokepoint4", "chokepoint5", "chokepoint6", "chokepoint7", "chokepoint11")]
    climate = source("climate:global")
    debt = source("debt:us")
    auctions = source("debt:auctions")
    flows = source("flows:tic")
    holdings = source("flows:tic_holdings")
    trade = [source("trade:exports"), source("trade:imports")]
    monkeypatch.setattr(macro_watch, "_fetch_currencies", lambda now: ([], currencies, {}))
    monkeypatch.setattr(macro_watch, "_shipping_watch", lambda now: ([], shipping, {}))
    monkeypatch.setattr(macro_watch, "_fetch_climate", lambda now: ({}, climate, []))
    monkeypatch.setattr(macro_watch, "_fetch_debt", lambda now: ({}, debt, []))
    monkeypatch.setattr(macro_watch, "_fetch_treasury_auctions", lambda now: ({}, auctions, []))
    monkeypatch.setattr(macro_watch, "_fetch_tic", lambda now: ({}, flows, []))
    monkeypatch.setattr(macro_watch, "_fetch_tic_holdings", lambda now: ({}, holdings, {}))
    monkeypatch.setattr(macro_watch, "_fetch_trade", lambda now: ([], trade, {}))
    payload = macro_watch.build_macro_watch()
    encoded = __import__("json").dumps(payload, allow_nan=False)
    assert '"schema": 2' in encoded
    assert set(payload["domain_health"]) == set(DOMAIN_QUORUMS)
    assert set(payload["source_registry"]) == set(SOURCE_REGISTRY)
    assert all(state["quorum_met"] for state in payload["domain_health"].values())
