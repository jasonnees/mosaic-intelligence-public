"""Small, source-attributed global macro watch for Mosaic Income.

This is an evidence monitor, not a forecast. It deliberately keeps each source's
retrieval status separate from the age and meaning of the latest observation.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
import csv
import io
import math
import statistics

import pandas as pd
import requests

from ecb_calendar import assess_publication


TIMEOUT = (5, 25)
USER_AGENT = "MosaicIncomeMacroWatch/0.1 (https://mosaicincome.com)"
ECB_BASE = "https://data-api.ecb.europa.eu/service/data/EXR"
PORTWATCH_LAYER = (
    "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/"
    "Daily_Chokepoints_Data/FeatureServer/0"
)
CLIMATE_CSV = "https://sites.ecmwf.int/data/climatepulse/data/series/era5_daily_series_2t_global.csv"

CCYS = {
    "USD": "US dollar", "JPY": "Japanese yen", "GBP": "Pound sterling",
    "CHF": "Swiss franc", "CNY": "Chinese yuan", "AUD": "Australian dollar",
}
CHOKEPOINTS = {
    "chokepoint1": "Suez Canal",
    "chokepoint2": "Panama Canal",
    "chokepoint6": "Strait of Hormuz",
}


def _get(url, *, params=None):
    # One retry only for transient transport/server failures. Never retry
    # authentication, malformed requests, or response parsing.
    for attempt in range(2):
        try:
            response = requests.get(url, params=params, timeout=TIMEOUT,
                                    headers={"User-Agent": USER_AGENT, "Accept": "application/json,text/csv,*/*"})
            response.raise_for_status()
            return response
        except (requests.Timeout, requests.ConnectionError):
            if attempt:
                raise
        except requests.HTTPError as error:
            status = error.response.status_code if error.response is not None else None
            if attempt or status not in (502, 503, 504):
                raise



def _age_status(observed, now, budget):
    if not observed:
        return None, "unavailable"
    age = (now.date() - observed).days
    if age < 0:
        return age, "invalid"
    return age, "current" if age <= budget else "late"


def _source(name, url, cadence, budget, retrieved, observed, now, note, error=None, source_id=None):
    age, status = _age_status(observed, now, budget)
    if error:
        status = "unavailable"
    return {
        "id": source_id, "name": name, "url": url, "cadence": cadence,
        "freshness_budget_days": budget, "retrieved": retrieved.isoformat(),
        "latest_observation": observed.isoformat() if observed else None,
        "age_days": age, "status": status, "note": note, "error": error,
    }


def _safe_error(error):
    # Avoid publishing request URLs, query strings, or arbitrary source payloads.
    if isinstance(error, requests.Timeout):
        return "Source request timed out"
    if isinstance(error, requests.HTTPError):
        code = error.response.status_code if error.response is not None else None
        return f"Source returned HTTP {code}" if code else "Source returned an HTTP error"
    if isinstance(error, requests.ConnectionError):
        return "Could not connect to source"
    return "Source response could not be read"


def _currency_series(currency, now):
    key = f"D.{currency}.EUR.SP00.A"
    url = f"{ECB_BASE}/{key}"
    response = _get(url, params={"startPeriod": (now.date() - timedelta(days=450)).isoformat(),
                                 "format": "csvdata"})
    rows = list(csv.DictReader(io.StringIO(response.text)))
    points = []
    for row in rows:
        try:
            row = {str(key).strip(): value.strip() if isinstance(value, str) else value
                   for key, value in row.items() if key is not None}
            day = date.fromisoformat(row["TIME_PERIOD"])
            value = float(row["OBS_VALUE"])
            if math.isfinite(value) and value > 0:
                points.append({"date": day.isoformat(), "value": value})
        except (KeyError, TypeError, ValueError):
            continue
    points.sort(key=lambda item: item["date"])
    return points


def _prior_point(points, days):
    if not points:
        return None
    target = date.fromisoformat(points[-1]["date"]) - timedelta(days=days)
    candidates = [p for p in points if date.fromisoformat(p["date"]) <= target]
    prior = candidates[-1] if candidates else None
    # Allow weekends and ordinary holidays, not an arbitrary old observation.
    if prior and (target - date.fromisoformat(prior["date"])).days <= 5:
        return prior
    return None


def _currency_watch(currency, name, result, retrieved, now):
    points = result.get("points", [])
    latest = points[-1] if points else None
    observed = date.fromisoformat(latest["date"]) if latest else None
    source = _source("ECB daily euro reference rates", result["url"], "Working days", 5,
                     retrieved, observed, now,
                     "Reference rates are quoted as foreign-currency units per euro; not live trading quotes.",
                     result.get("error"), f"currency:{currency}")
    age, fresh_status = _age_status(observed, now, 5)
    if result.get("error"):
        fresh_status = "unavailable"
    publication = assess_publication(observed, retrieved, now, result.get("error"))
    source.update(publication)
    source["observation_status"] = _age_status(observed, now, 5)[1]
    source["retrieval_status"] = "unavailable" if result.get("error") else "success"
    if fresh_status == "current":
        fresh_status = publication["publication_status"]
    source["status"] = fresh_status
    changes, comparison_dates = {}, {}
    for horizon in (30, 90):
        prior = _prior_point(points, horizon)
        comparison_dates[str(horizon)] = prior["date"] if prior else None
        changes[f"change_{horizon}d_pct"] = (
            (latest["value"] / prior["value"] - 1) * 100
            if latest and prior and prior["value"] else None
        )
    current = fresh_status == "current"
    flags = [abs(changes[k]) >= (4 if "30d" in k else 8)
             for k in ("change_30d_pct", "change_90d_pct") if changes[k] is not None]
    watch = "watch" if current and any(flags) else "no signal" if current and len(flags) == 2 else "not evaluated"
    return {
        "id": currency, "source_id": f"currency:{currency}", "name": name, "quote": f"{currency} per EUR",
        "latest": latest["value"] if latest and current else None,
        "observed_at": latest["date"] if latest else None,
        "status": watch, "data_status": fresh_status,
        "rule": "Watch if EUR reference rate moves at least 4% over 30 days or 8% over 90 days.",
        "rule_type": "Exploratory threshold; not calibrated to crisis outcomes.",
        "comparison_dates": comparison_dates,
        **publication,
        **changes,
    }, source, points


def _fetch_currencies(now):
    results = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = {pool.submit(_currency_series, code, now): code for code in CCYS}
        for future in as_completed(futures):
            code = futures[future]
            try:
                results[code] = {"points": future.result(), "url": f"{ECB_BASE}/D.{code}.EUR.SP00.A"}
                if not results[code]["points"]:
                    results[code]["error"] = "No usable observations returned"
            except Exception as error:
                results[code] = {"points": [], "url": f"{ECB_BASE}/D.{code}.EUR.SP00.A",
                                 "error": _safe_error(error)}
            results[code]["retrieved"] = datetime.now(timezone.utc)
    signals, sources, series = [], [], {}
    # Each currency is separately reported so one missing series cannot hide the others.
    for code, name in CCYS.items():
        signal, source, points = _currency_watch(code, name, results[code], results[code]["retrieved"], now)
        signals.append(signal)
        sources.append(source)
        series[code] = points
    return signals, sources, series


def _port_rows(chokepoint):
    rows, offset = [], 0
    while True:
        response = _get(f"{PORTWATCH_LAYER}/query", params={
            "where": f"portid='{chokepoint}'", "outFields": "*",
            "returnGeometry": "false", "orderByFields": "date ASC",
            "resultRecordCount": 1000, "resultOffset": offset, "f": "json",
        })
        payload = response.json()
        if not isinstance(payload, dict) or payload.get("error"):
            raise ValueError("Invalid PortWatch response")
        features = payload.get("features") or []
        rows.extend(feature.get("attributes", {}) for feature in features)
        offset += len(features)
        if not features or not payload.get("exceededTransferLimit"):
            break
        if offset > 20000:
            raise ValueError("PortWatch page limit exceeded")
    return rows


def _normalise_port_rows(rows):
    output = []
    for row in rows:
        lower = {str(k).lower(): v for k, v in row.items()}
        raw_date = lower.get("date")
        if raw_date is None:
            raw_date = lower.get("date_utc", lower.get("datetime"))
        raw_value = lower.get("n_total")
        if raw_value is None:
            raw_value = lower.get("total_calls", lower.get("portcalls"))
        try:
            if isinstance(raw_date, (int, float)):
                stamp = pd.to_datetime(raw_date, unit="ms" if abs(raw_date) > 100000000000 else "s", utc=True, errors="coerce")
            else:
                stamp = pd.to_datetime(raw_date, utc=True, errors="coerce")
            value = float(raw_value)
            if pd.notna(stamp) and math.isfinite(value) and value >= 0:
                output.append({"date": stamp.date().isoformat(), "value": value})
        except (TypeError, ValueError, OverflowError):
            continue
    dedup = {point["date"]: point for point in output}
    return sorted(dedup.values(), key=lambda item: item["date"])


def _seven_day_mean(points, end):
    """Require one finite reading on each of seven calendar dates."""
    values = {date.fromisoformat(p["date"]): p["value"] for p in points}
    window = [values.get(end - timedelta(days=offset)) for offset in range(7)]
    if any(value is None or not math.isfinite(value) for value in window):
        return None
    return statistics.mean(window)


def _seasonal_port_baseline(points, latest_date, years=5):
    """Equal-weight complete seven-day windows ending on the same prior-year date.

    A partial year contributes nothing. A February 29 endpoint has no matching
    window in a non-leap year; do not silently substitute February 28.
    """
    target = date.fromisoformat(latest_date)
    windows = []
    for year in range(target.year - years, target.year):
        try:
            end = target.replace(year=year)
        except ValueError:
            continue
        mean = _seven_day_mean(points, end)
        if mean is not None:
            windows.append({"year": year, "start": (end - timedelta(days=6)).isoformat(),
                            "end": end.isoformat(), "mean": mean})
    baseline = statistics.mean(window["mean"] for window in windows) if len(windows) >= 3 else None
    return baseline, {"contributing_years": len(windows), "candidate_years": years,
                      "minimum_years": 3, "windows": windows}


def _shipping_watch(now):
    retrieved = datetime.now(timezone.utc)
    signals, sources, series = [], [], {}
    url = PORTWATCH_LAYER
    for cp_id, label in CHOKEPOINTS.items():
        error = None
        try:
            points = _normalise_port_rows(_port_rows(cp_id))
            if not points:
                raise ValueError("No usable observations returned")
        except Exception as exception:
            points = []
            error = _safe_error(exception) if isinstance(exception, requests.RequestException) else "PortWatch response did not match the expected format"
        latest = points[-1] if points else None
        observed = date.fromisoformat(latest["date"]) if latest else None
        source = _source("IMF PortWatch daily chokepoint activity", url, "Daily; latest points may be revised", 14,
                         retrieved, observed, now,
                         "AIS-derived transit calls are a proxy for activity, not a customs trade measure.", error, f"portwatch:{cp_id}")
        age, data_status = _age_status(observed, now, 14)
        if error:
            data_status = "unavailable"
        mean7 = _seven_day_mean(points, observed) if observed else None
        baseline, coverage = (_seasonal_port_baseline(points, latest["date"]) if latest else
                              (None, {"contributing_years": 0, "candidate_years": 5,
                                      "minimum_years": 3, "windows": []}))
        drop = (1 - mean7 / baseline) * 100 if mean7 is not None and baseline else None
        fresh = data_status == "current"
        watch = "watch" if fresh and drop is not None and drop >= 25 else "no signal" if fresh and drop is not None else "not evaluated"
        signals.append({
            "id": cp_id, "source_id": f"portwatch:{cp_id}", "name": label, "latest_transits": latest["value"] if fresh and latest else None,
            "observed_at": latest["date"] if latest else None, "data_status": data_status,
            "status": watch, "seven_day_average": mean7 if fresh else None,
            "seasonal_baseline": baseline, "below_baseline_pct": drop,
            "seasonal_coverage_years": coverage["contributing_years"],
            "seasonal_candidate_years": coverage["candidate_years"],
            "seasonal_minimum_years": coverage["minimum_years"],
            "seasonal_contributing_years": [window["year"] for window in coverage["windows"]],
            "seasonal_windows": coverage["windows"],
            "rule": "Watch if the latest complete seven-day mean is at least 25% below matched complete seven-day windows from at least three of the prior five years.",
            "rule_type": "Exploratory disruption screen; only evaluated when data and seasonal history are adequate.",
        })
        sources.append(source)
        # Retain the raw dates needed to verify every candidate seasonal window,
        # including candidates omitted because observations are incomplete.
        if observed:
            try:
                earliest_end = observed.replace(year=observed.year - 5)
            except ValueError:  # February 29 has no endpoint five years earlier.
                earliest_end = observed.replace(year=observed.year - 5, day=28)
            cutoff = (earliest_end - timedelta(days=6)).isoformat()
            series[cp_id] = [point for point in points if point["date"] >= cutoff]
        else:
            series[cp_id] = []
    return signals, sources, series


def _fetch_climate(now):
    retrieved = datetime.now(timezone.utc)
    error, points = None, []
    try:
        response = _get(CLIMATE_CSV)
        frame = pd.read_csv(io.StringIO(response.text), comment="#")
        frame.columns = [str(column).strip().lower() for column in frame.columns]
        date_column = next((c for c in frame.columns if c in {"date", "time"}), None)
        anomaly_column = next((c for c in frame.columns if c in {"ano_91-20", "anomaly", "anomaly_c"}), None)
        status_column = next((c for c in frame.columns if c == "status"), None)
        if not date_column or not anomaly_column:
            raise ValueError("Unexpected Climate Pulse columns")
        for _, row in frame.iterrows():
            stamp = pd.to_datetime(row[date_column], errors="coerce", utc=True)
            try:
                value = float(row[anomaly_column])
            except (TypeError, ValueError):
                continue
            if pd.notna(stamp) and math.isfinite(value):
                points.append({"date": stamp.date().isoformat(), "value": value,
                               "source_status": str(row[status_column]) if status_column else None})
        points.sort(key=lambda item: item["date"])
        if not points:
            raise ValueError("No usable Climate Pulse observations returned")
    except Exception as exception:
        error = _safe_error(exception) if isinstance(exception, requests.RequestException) else "Climate Pulse response could not be parsed"
        points = []
    latest = points[-1] if points else None
    observed = date.fromisoformat(latest["date"]) if latest else None
    source = _source("Copernicus Climate Pulse global air-temperature anomaly", CLIMATE_CSV,
                     "Daily; typically about two days behind real time", 7, retrieved, observed, now,
                     "Global mean anomaly against 1991–2020; does not measure local insured-loss exposure.", error, "climate:global")
    age, data_status = _age_status(observed, now, 7)
    if error:
        data_status = "unavailable"
    avg7 = _seven_day_mean(points, observed) if observed else None
    # Compare recent seven-day means with historical seven-day means for the same
    # day-of-year neighborhood during the 1991–2020 reference period.
    baseline = []
    if latest:
        target = date.fromisoformat(latest["date"])
        for year in range(1991, 2021):
            try:
                center = target.replace(year=year)
            except ValueError:
                center = target.replace(year=year, day=28)
            sample = _seven_day_mean(points, center)
            if sample is not None:
                baseline.append(sample)
    p95 = float(pd.Series(baseline).quantile(.95)) if len(baseline) >= 20 else None
    fresh = data_status == "current"
    watch = "watch" if fresh and avg7 is not None and p95 is not None and avg7 > p95 else "no signal" if fresh and avg7 is not None and p95 is not None else "not evaluated"
    signal = {
        "id": "global_surface_air_temperature", "source_id": "climate:global", "name": "Global surface-air temperature anomaly",
        "latest_anomaly_c": latest["value"] if fresh and latest else None,
        "seven_day_mean_anomaly_c": avg7 if fresh else None,
        "same_season_1991_2020_p95_c": p95, "observed_at": latest["date"] if latest else None,
        "data_status": data_status, "status": watch,
        "rule": "Watch when the seven-day mean anomaly exceeds its same-season 95th percentile in the 1991–2020 reference period.",
        "rule_type": "Descriptive global climate anomaly; not a local weather or insurance-loss forecast.",
        "preliminary": bool(latest and str(latest.get("source_status", "")).upper() == "PRELIMINARY"),
    }
    return signal, source, points[-730:]


def build_macro_watch(now=None):
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    currencies, currency_sources, currency_series = _fetch_currencies(now)
    shipping, shipping_sources, shipping_series = _shipping_watch(now)
    climate, climate_source, climate_series = _fetch_climate(now)
    sources = currency_sources + shipping_sources + [climate_source]
    return {
        "schema": 1, "generated": datetime.now(timezone.utc).isoformat(),
        "sources": sources,
        "watches": {"currencies": currencies, "shipping": shipping, "climate": [climate]},
        "series": {"currencies": currency_series, "shipping": shipping_series, "climate": climate_series},
        "method_note": "Exploratory watches surface unusual observations. They are not calibrated crisis probabilities, forecasts, investment advice, or evidence of local insurance losses.",
    }
