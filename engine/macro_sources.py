"""Governed source metadata and independent domain release quorums.

Freshness belongs to a source, while publication readiness belongs to its
domain. Adding an unavailable feed therefore cannot suppress other panels.
"""

SOURCE_REGISTRY = {
    **{
        f"currency:{code}": {
            "domain": "currencies", "publisher": "European Central Bank",
            "source_url": f"https://data-api.ecb.europa.eu/service/data/EXR/D.{code}.EUR.SP00.A",
            "cadence": "Working days", "expected_lag_days": 1,
            "freshness_budget_days": 5, "revision_policy": "Publisher revisions may replace prior values.",
            "reuse_status": "Publisher terms apply; attribution shown.",
        }
        for code in ("USD", "JPY", "GBP", "CHF", "CNY", "AUD", "TRY", "BRL", "ZAR", "INR", "MXN", "KRW")
    },
    **{
        f"portwatch:{port}": {
            "domain": "shipping", "publisher": "IMF PortWatch",
            "source_url": "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0",
            "cadence": "Daily; latest points may be revised", "expected_lag_days": 7,
            "freshness_budget_days": 14, "revision_policy": "Latest AIS-derived estimates may be revised.",
            "reuse_status": "Review publisher terms; attribution shown.",
        }
        for port in ("chokepoint1", "chokepoint2", "chokepoint3", "chokepoint4", "chokepoint5", "chokepoint6", "chokepoint7", "chokepoint11")
    },
    "climate:global": {
        "domain": "climate", "publisher": "Copernicus Climate Change Service",
        "source_url": "https://sites.ecmwf.int/data/climatepulse/data/series/era5_daily_series_2t_global.csv",
        "cadence": "Daily; typically about two days behind real time", "expected_lag_days": 2,
        "freshness_budget_days": 7, "revision_policy": "Recent observations may be preliminary or revised.",
        "reuse_status": "Copernicus attribution required; publisher terms apply.",
    },
    "debt:us": {
        "domain": "sovereign_debt", "publisher": "U.S. Treasury Fiscal Data",
        "source_url": "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny",
        "cadence": "Daily business days", "expected_lag_days": 1,
        "freshness_budget_days": 5, "revision_policy": "Latest official observations are used; corrections may replace values.",
        "reuse_status": "U.S. government public data; cite U.S. Treasury.",
    },
    "debt:auctions": {
        "domain": "sovereign_debt", "publisher": "U.S. Treasury Fiscal Data",
        "source_url": "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/treasury_securities_auctions_v2",
        "cadence": "Several auctions per week", "expected_lag_days": 1,
        "freshness_budget_days": 7, "revision_policy": "Treasury may correct published auction records.",
        "reuse_status": "U.S. government public data; cite U.S. Treasury.",
    },
    "flows:tic": {
        "domain": "capital_flows", "publisher": "U.S. Treasury TIC",
        "source_url": "https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/npr_history.txt",
        "cadence": "Monthly", "expected_lag_days": 45,
        "freshness_budget_days": 120, "revision_policy": "Monthly estimates can be revised in later releases.",
        "reuse_status": "U.S. government public data; cite U.S. Treasury.",
    },
    "flows:tic_holdings": {
        "domain": "capital_flows", "publisher": "U.S. Treasury TIC",
        "source_url": "https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/slt_table5.txt",
        "cadence": "Monthly; month-end positions", "expected_lag_days": 45,
        "freshness_budget_days": 85, "revision_policy": "Monthly data are revised; latest published vintage replaces prior values.",
        "reuse_status": "U.S. government public data; cite U.S. Treasury.",
    },
    "trade:exports": {
        "domain": "trade", "publisher": "BEA via FRED",
        "source_url": "https://fred.stlouisfed.org/series/BOPTEXP",
        "cadence": "Monthly", "expected_lag_days": 45,
        "freshness_budget_days": 120, "revision_policy": "BEA revisions replace prior values; first-release vintages are not yet stored.",
        "reuse_status": "Public-domain source data; FRED requests citation.",
    },
    "trade:imports": {
        "domain": "trade", "publisher": "BEA via FRED",
        "source_url": "https://fred.stlouisfed.org/series/BOPTIMP",
        "cadence": "Monthly", "expected_lag_days": 45,
        "freshness_budget_days": 120, "revision_policy": "BEA revisions replace prior values; first-release vintages are not yet stored.",
        "reuse_status": "Public-domain source data; FRED requests citation.",
    },
}

DOMAIN_QUORUMS = {
    "currencies": {"minimum_current": 8, "meaning": "At least eight of twelve USD-normalized currency series."},
    "shipping": {"minimum_current": 5, "meaning": "At least five of eight tracked chokepoints; Suez and Cape are separately required for the diversion screen."},
    "climate": {"minimum_current": 1, "meaning": "Global anomaly source is current."},
    "sovereign_debt": {"minimum_current": 1, "meaning": "At least one of the U.S. debt-stock and auction sources is current."},
    "capital_flows": {"minimum_current": 1, "required_current_ids": ("flows:tic",), "meaning": "TIC flow source is current; country holdings are separate context."},
    "trade": {"minimum_current": 2, "meaning": "Exports and imports sources are both current."},
}


def assess_domain_health(sources):
    """Report readiness per domain without imposing a cross-domain quorum."""
    output = {}
    for domain, rule in DOMAIN_QUORUMS.items():
        members = [source for source in sources if source.get("domain") == domain]
        current = sum(source.get("status") == "current" for source in members)
        minimum = rule["minimum_current"]
        current_ids = {source.get("id") for source in members if source.get("status") == "current"}
        met = current >= minimum and set(rule.get("required_current_ids", ())).issubset(current_ids)
        status = "current" if met and current == len(members) else "partial" if met else "degraded" if current else "unavailable"
        output[domain] = {
            "status": status, "current_sources": current, "source_count": len(members),
            "minimum_current": minimum, "quorum_met": met, "meaning": rule["meaning"],
        }
    return output
