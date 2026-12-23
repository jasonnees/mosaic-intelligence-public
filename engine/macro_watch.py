"""Small, source-attributed global macro watch for Mosaic Income.

This is an evidence monitor, not a forecast. It deliberately keeps each source's
retrieval status separate from the age and meaning of the latest observation.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
from email.utils import format_datetime, parsedate_to_datetime
import calendar
import csv
import io
import math
import os
import re
import statistics
import time

import pandas as pd
import requests

from ecb_calendar import assess_publication
from fred_observations import FRED_ZONE, FredError, fetch_observations
from macro_sources import (SOURCE_REGISTRY, assess_domain_health, PORTWATCH_LAYER,
                           PORTWATCH_HOLD_REASON, PORTWATCH_RIGHTS_POLICY, PORTWATCH_LABELS,
                           PORTWATCH_WATCH_RULE)


TIMEOUT = (5, 25)
USER_AGENT = "MosaicIncomeMacroWatch/0.1 (https://mosaicincome.com)"
ECB_BASE = "https://data-api.ecb.europa.eu/service/data/EXR"
CLIMATE_CSV = "https://sites.ecmwf.int/data/climatepulse/data/series/era5_daily_series_2t_global.csv"
TREASURY_DEBT_API = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny"
TIC_HISTORY = "https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/npr_history.txt"
TIC_HOLDINGS = SOURCE_REGISTRY["flows:tic_holdings"]["source_url"]
FRED_GRAPH_CSV = "https://fred.stlouisfed.org/graph/fredgraph.csv"
TREASURY_AUCTIONS_API = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/treasury_securities_auctions_v2"
TRADE_SERIES = {"exports": "BOPTEXP", "imports": "BOPTIMP"}

CCYS = {
    "USD": "US dollar", "JPY": "Japanese yen", "GBP": "Pound sterling",
    "CHF": "Swiss franc", "CNY": "Chinese yuan", "AUD": "Australian dollar",
    "TRY": "Turkish lira", "BRL": "Brazilian real", "ZAR": "South African rand",
    "INR": "Indian rupee", "MXN": "Mexican peso", "KRW": "South Korean won",
}
CHOKEPOINTS = PORTWATCH_LABELS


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
    profile = SOURCE_REGISTRY.get(source_id, {})
    return {
        "id": source_id, "name": name, "url": url, "cadence": cadence,
        "freshness_budget_days": budget, "retrieved": retrieved.isoformat(),
        "latest_observation": observed.isoformat() if observed else None,
        "age_days": age, "status": status, "note": note, "error": error,
        **profile,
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


class ECBSourceError(ValueError):
    """Fixed diagnostic for an ECB request or CSV that was not verified."""

    def __init__(self, category, code=None, retry=False):
        self.category, self.code, self.retry = category, code, retry
        super().__init__(category)

    @property
    def public_message(self):
        if self.category == "source_timeout":
            return "Source request timed out"
        if self.category == "source_connection":
            return "Could not connect to source"
        if self.category == "http_status" and type(self.code) is int:
            return f"Source returned HTTP {self.code}"
        if self.category == "source_identity":
            return "ECB source identity could not be verified"
        if self.category == "transport_security":
            return "ECB source transport could not be verified"
        return "ECB source response could not be verified"


def _parse_ecb_csv(raw, currency, start, end):
    return _parse_ecb_panel(raw, (currency,), start, end)[currency]


def _parse_ecb_panel(raw, currencies, start, end):
    # The SDMX CSV provides the full EXR key and explicit units for each row.
    # An HTTP 200 response alone is not evidence of the requested series.
    if len(raw) > 2_000_000:
        raise ECBSourceError("source_schema")
    identity = {"FREQ": "D", "CURRENCY_DENOM": "EUR", "EXR_TYPE": "SP00",
                "EXR_SUFFIX": "A", "UNIT_MULT": "0"}
    dates, points = set(), {ccy: [] for ccy in currencies}
    try:
        reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")), strict=True)
        fields = reader.fieldnames or []
        names = [name.strip() for name in fields]
        if len(names) != len(set(names)) or not {*identity, "KEY", "UNIT", "CURRENCY", "TIME_PERIOD", "OBS_VALUE"} <= set(names):
            raise ECBSourceError("source_schema")
        reader.fieldnames = names
        for row in reader:
            if None in row or any(value is None for value in row.values()):
                raise ECBSourceError("source_schema")
            row = {key: value.strip() for key, value in row.items()}
            currency = row["CURRENCY"]
            if (currency not in points or row["UNIT"] != currency
                    or row["KEY"] != f"EXR.D.{currency}.EUR.SP00.A"
                    or any(row[key] != value for key, value in identity.items())):
                raise ECBSourceError("source_identity")
            day = date.fromisoformat(row["TIME_PERIOD"])
            if day.isoformat() != row["TIME_PERIOD"] or not start <= day <= end or (currency, day) in dates:
                raise ECBSourceError("source_schema")
            dates.add((currency, day))
            # Explicitly missing observations remain gaps; never supply a zero or old rate.
            if row["OBS_VALUE"] == "":
                continue
            value = float(row["OBS_VALUE"])
            if not math.isfinite(value) or value <= 0:
                raise ECBSourceError("source_schema")
            points[currency].append({"date": day.isoformat(), "value": value})
    except ECBSourceError:
        raise
    except (UnicodeError, csv.Error, ValueError, TypeError, OverflowError):
        raise ECBSourceError("source_schema") from None
    return {k: sorted(v, key=lambda item: item["date"]) for k, v in points.items()}


def _ecb_http_date(value):
    """Normalize an IMF-fixdate header; never retain unrecognized header text."""
    if not isinstance(value, str) or len(value) != 29 or not re.fullmatch(
        r"[A-Za-z]{3}, [0-9]{2} [A-Za-z]{3} [0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} GMT", value
    ):
        return None
    try:
        stamp = parsedate_to_datetime(value)
        if stamp.tzinfo != timezone.utc or format_datetime(stamp, usegmt=True) != value:
            return None
        return stamp.isoformat()
    except (ValueError, TypeError, OverflowError):
        return None


def _ecb_http_age(value):
    # HTTP Age is a nonnegative integer in seconds. Reject oversized/malformed
    # fields rather than retaining arbitrary header text or deriving an age.
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,10}", value):
        seconds = int(value)
        if seconds <= 2147483648:
            return seconds
    return None


def _ecb_response_evidence(headers, attempt):
    # The only headers retained from a response that passed identity, transport
    # and CSV validation. Optional metadata is not proof of cache behavior,
    # origin availability, or publication time and never affects freshness.
    return {
        "accepted_attempt": attempt,
        "http_date_utc": _ecb_http_date(headers.get("Date")),
        "http_age_seconds": _ecb_http_age(headers.get("Age")),
        "http_last_modified_utc": _ecb_http_date(headers.get("Last-Modified")),
    }


def _currency_series(currency, now):
    batch = currency == "+".join(CCYS)
    if not batch and currency not in CCYS:
        raise ECBSourceError("source_identity")
    key = f"D.{currency}.EUR.SP00.A"
    url = f"{ECB_BASE}/{key}"
    start = now.date() - timedelta(days=450)
    params = {"startPeriod": start.isoformat(), "format": "csvdata"}
    expected_url = requests.Request("GET", url, params=params).prepare().url
    # ECB only: at most three requests, with backoff and a slightly longer
    # read timeout after a failed request. Never retry identity or schema errors,
    # authorization, rate limits, TLS/proxy failures, or empty successful data.
    for attempt, read_timeout in enumerate((60, 75, 75) if batch else (25, 55, 55), 1):
        try:
            response = requests.get(url, params=params, timeout=(5, read_timeout), allow_redirects=False,
                                    headers={"User-Agent": USER_AGENT, "Accept": "text/csv"})
            if response.url != expected_url or response.history or 300 <= response.status_code < 400:
                raise ECBSourceError("source_identity")
            if response.status_code != 200:
                code = response.status_code
                raise ECBSourceError("http_status", code, code in (502, 503, 504))
            if response.headers.get("Content-Type", "").split(";")[0].strip().lower() != "text/csv":
                raise ECBSourceError("source_mime")
            if batch:
                points = _parse_ecb_panel(response.content, CCYS, start, now.date())
            else:
                points = _parse_ecb_csv(response.content, currency, start, now.date())
            return points, _ecb_response_evidence(response.headers, attempt)
        except ECBSourceError as error:
            category, code, retry = error.category, error.code, error.retry
        except (requests.exceptions.SSLError, requests.exceptions.ProxyError):
            category, code, retry = "transport_security", None, False
        except requests.Timeout:
            category, code, retry = "source_timeout", None, True
        except requests.ConnectionError:
            category, code, retry = "source_connection", None, True
        except requests.RequestException:
            category, code, retry = "rejected_transport", None, False
        safe_code = str(code) if type(code) is int and 100 <= code <= 599 else "none"
        print(f"ECB request failure: currency={currency} attempt={attempt}/3 category={category} code={safe_code}",
              flush=True)
        if not retry or attempt == 3:
            raise ECBSourceError(category, code if safe_code != "none" else None) from None
        time.sleep(1 if attempt == 1 else 3)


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
                     "ECB euro-base observations are cross-calculated into currency units per U.S. dollar (USD itself is EUR per USD); these are reference rates, not live trading quotes.",
                     result.get("error"), f"currency:{currency}")
    age, fresh_status = _age_status(observed, now, 5)
    if result.get("error"):
        fresh_status = "unavailable"
    publication = assess_publication(observed, retrieved, now, result.get("error"))
    source.update(publication)
    # This is the local assessment clock, not a publisher publication time.
    source["ecb_assessed_at"] = now.astimezone(timezone.utc).isoformat()
    source["observation_status"] = _age_status(observed, now, 5)[1]
    source["retrieval_status"] = "unavailable" if result.get("error") else "success"
    if fresh_status == "current":
        fresh_status = publication["publication_status"]
    source["status"] = fresh_status
    if "ecb_receipt" in result:
        source["ecb_receipt"] = result["ecb_receipt"]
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
        "id": currency, "source_id": f"currency:{currency}", "name": name, "quote": "EUR per USD" if currency == "USD" else f"{currency} per USD",
        "latest": latest["value"] if latest and current else None,
        "observed_at": latest["date"] if latest else None,
        "status": watch, "data_status": fresh_status,
        "rule": "Watch if the USD-normalized reference rate moves at least 4% over 30 days or 8% over 90 days.",
        "rule_type": "Exploratory threshold; not calibrated to crisis outcomes. USD normalization removes the shared EUR-base move, but broad USD moves can still affect several pairs at once.",
        "comparison_dates": comparison_dates,
        **publication,
        **changes,
    }, source, points


def _fetch_ecb_panel(now):
    """Use one SDMX key to avoid repeated requests for the same fixing."""
    error = None
    try:
        panel, evidence = _currency_series("+".join(CCYS), now)
    except Exception as exc:
        panel, evidence = {}, None
        error = exc.public_message if isinstance(exc, ECBSourceError) else _safe_error(exc)
    retrieved = datetime.now(timezone.utc)
    results = {}
    for code in CCYS:
        points = panel.get(code, [])
        results[code] = {"points": points, "url": f"{ECB_BASE}/D.{code}.EUR.SP00.A",
                         "accepted_response": evidence, "retrieved": retrieved}
        if not points:
            results[code]["error"] = error or "No usable observations returned"
    return _assess_currencies(results, now)


def _fetch_currencies(now):
    results = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = {pool.submit(_currency_series, code, now): code for code in CCYS}
        for future in as_completed(futures):
            code = futures[future]
            try:
                points, evidence = future.result()
                results[code] = {"points": points, "url": f"{ECB_BASE}/D.{code}.EUR.SP00.A",
                                 "accepted_response": evidence}
                if not results[code]["points"]:
                    results[code]["error"] = "No usable observations returned"
            except Exception as error:
                results[code] = {"points": [], "url": f"{ECB_BASE}/D.{code}.EUR.SP00.A",
                                 "accepted_response": None, "error": error.public_message if isinstance(error, ECBSourceError) else _safe_error(error)}
            results[code]["retrieved"] = datetime.now(timezone.utc)
    return _assess_currencies(results, now)


def _assess_currencies(results, now):
    # The shared release generation identifies bytes, not a post-fetch clock.
    # Assess all currency observations once acquisition is complete. Otherwise
    # crossing a publication deadline can make an old fixing look current,
    # and a legitimate slow retrieval may look ahead of the generation clock.
    assessed = datetime.now(timezone.utc)
    signals, sources, series = [], [], {}
    # Remove the common euro-base movement by deriving bilateral USD crosses
    # from same-day ECB rates. USD itself is shown as EUR per USD.
    usd_points = {point["date"]: point["value"] for point in results["USD"]["points"] if point["value"] > 0}
    latest_usd_raw = max(usd_points, default=None)
    for code, result in results.items():
        raw_points = result["points"]
        latest_raw = raw_points[-1]["date"] if raw_points else None
        if code == "USD":
            result["points"] = [{"date": p["date"], "value": 1 / p["value"]}
                                for p in raw_points if p["value"] > 0]
        else:
            result["points"] = [{"date": p["date"], "value": p["value"] / usd_points[p["date"]]}
                                for p in raw_points if p["date"] in usd_points]
            if raw_points and not result["points"] and not result.get("error"):
                result["error"] = "No same-day USD reference observations available"
        # Report the last usable (nonmissing) observation before/after the
        # existing same-day intersection, not raw observations or any inferred
        # publication/cache status. US dollar itself is the inverted reference.
        result["ecb_receipt"] = {
            "latest_raw_observation": latest_raw,
            "latest_usd_raw_observation": latest_usd_raw,
            "latest_paired_observation": result["points"][-1]["date"] if result["points"] else None,
            "accepted_response": result["accepted_response"],
        }
    # Each currency is separately reported so one missing series cannot hide the others.
    for code, name in CCYS.items():
        result = results[code]
        if (not now <= result["retrieved"] <= assessed
                or not now <= results["USD"]["retrieved"] <= assessed):
            # A regressed/inconsistent acquisition clock cannot qualify a
            # currency (or a USD-dependent pair) as a current reading.
            if not result.get("error"):
                result["error"] = "Currency acquisition clock could not be verified"
        signal, source, points = _currency_watch(code, name, result, result["retrieved"], assessed)
        signals.append(signal)
        sources.append(source)
        series[code] = points
    return signals, sources, series


class PortWatchPageError(ValueError):
    """A rejected PortWatch page, with only a fixed diagnostic category."""

    def __init__(self, category, code=None, retry=False):
        super().__init__(category)
        self.category, self.code, self.retry = category, code, retry


def _port_page(chokepoint, offset, *, request_get=None):
    """Synthetic transport only during the hold; retain existing page checks."""
    if request_get is None:
        raise PortWatchPageError("acquisition_withheld")
    url = f"{PORTWATCH_LAYER}/query"
    params = {
        "where": f"portid='{chokepoint}'", "outFields": "*",
        "returnGeometry": "false", "orderByFields": "date ASC",
        "resultRecordCount": 1000, "resultOffset": offset, "f": "json",
    }
    expected_url = requests.Request("GET", url, params=params).prepare().url
    for attempt in (1, 2):
        try:
            response = request_get(url, params=params, timeout=TIMEOUT, allow_redirects=False,
                                    headers={"User-Agent": USER_AGENT, "Accept": "application/json,text/csv,*/*"})
            if response.url != expected_url or response.history or 300 <= response.status_code < 400:
                raise PortWatchPageError("source_identity")
            response.raise_for_status()
            if response.status_code != 200:
                raise PortWatchPageError("unexpected_http_status", response.status_code)
            if response.headers.get("Content-Type", "").split(";")[0].strip().lower() != "application/json":
                raise PortWatchPageError("source_mime")
            try:
                payload = response.json()
            except ValueError:
                raise PortWatchPageError("malformed_json") from None
            if not isinstance(payload, dict):
                raise PortWatchPageError("invalid_envelope")
            if "error" in payload:
                error = payload["error"]
                code = error.get("code") if isinstance(error, dict) else None
                if type(code) is not int or not 100 <= code <= 599 or "features" in payload:
                    raise PortWatchPageError("invalid_error_envelope")
                # A known server-side ArcGIS error in HTTP 200 may be transient.
                # No automatic retry for rate limits, authorization or schema errors.
                raise PortWatchPageError("arcgis_error", code, code in (500, 502, 503, 504))
            features = payload.get("features")
            more = payload.get("exceededTransferLimit", False)
            if (not isinstance(features, list) or not features or len(features) > 1000
                    or type(more) is not bool
                    or any(not isinstance(feature, dict) or not isinstance(feature.get("attributes"), dict)
                           or feature["attributes"].get("portid") != chokepoint for feature in features)):
                raise PortWatchPageError("invalid_page")
            return [feature["attributes"] for feature in features], more
        except PortWatchPageError as error:
            category, code, retry = error.category, error.code, error.retry
        except (requests.exceptions.SSLError, requests.exceptions.ProxyError):
            category, code, retry = "transport_security", None, False
        except requests.Timeout:
            category, code, retry = "source_timeout", None, True
        except requests.ConnectionError:
            category, code, retry = "source_connection", None, True
        except requests.HTTPError as error:
            code = error.response.status_code if error.response is not None else None
            category, retry = "http_status", code in (502, 503, 504)
        except requests.RequestException:
            category, code, retry = "rejected_transport", None, False
        # Never include a URL, exception string, headers or upstream body.
        safe_code = str(code) if type(code) is int and 100 <= code <= 599 else "none"
        print(f"PortWatch page failure: chokepoint={chokepoint} offset={offset} attempt={attempt}/2 category={category} code={safe_code}",
              flush=True)
        if not retry or attempt == 2:
            raise PortWatchPageError(category, code if safe_code != "none" else None) from None


def _port_rows(chokepoint, *, request_get=None):
    if request_get is None:
        raise PortWatchPageError("acquisition_withheld")
    if chokepoint not in CHOKEPOINTS:
        raise ValueError("Unknown PortWatch chokepoint")
    rows, offset = [], 0
    while True:
        page, more = _port_page(chokepoint, offset, request_get=request_get)
        rows.extend(page)
        offset += len(page)
        if not more:
            break
        if offset > 20000:
            print(f"PortWatch page failure: chokepoint={chokepoint} offset={offset} category=page_limit code=none", flush=True)
            raise ValueError("PortWatch page limit exceeded")
    return rows


class ConflictingPortWatchDate(ValueError):
    """The upstream response contains contradictory valid values for a date."""


def _normalise_port_rows(rows):
    # ArcGIS pages can overlap. Identical duplicates add no information, but
    # last-row-wins for different observations makes the signal order-dependent.
    output = {}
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
            if pd.isna(stamp) or not math.isfinite(value) or value < 0:
                continue
        except (TypeError, ValueError, OverflowError):
            continue
        day = stamp.date().isoformat()
        if day in output and output[day]["value"] != value:
            raise ConflictingPortWatchDate("Conflicting PortWatch observations for a single date")
        output[day] = {"date": day, "value": value}
    return sorted(output.values(), key=lambda item: item["date"])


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
    """Metadata-only hold. Never call the source or reuse a prior capture."""
    signals, sources, series = [], [], {}
    for cp_id, label in CHOKEPOINTS.items():
        source_id = f"portwatch:{cp_id}"
        sources.append({
            "id": source_id, "name": "IMF PortWatch daily chokepoint activity",
            "url": PORTWATCH_LAYER, "retrieved": None, "latest_observation": None,
            "age_days": None, "status": "unavailable", "retrieval_status": "withheld",
            "note": PORTWATCH_HOLD_REASON, "error": PORTWATCH_HOLD_REASON,
            "rights_policy": dict(PORTWATCH_RIGHTS_POLICY), **SOURCE_REGISTRY[source_id],
        })
        signals.append({
            "id": cp_id, "source_id": source_id, "name": label,
            "latest_transits": None, "observed_at": None, "data_status": "unavailable",
            "status": "not evaluated", "seven_day_average": None,
            "seasonal_baseline": None, "below_baseline_pct": None,
            "seasonal_coverage_years": 0, "seasonal_candidate_years": 5,
            "seasonal_minimum_years": 3, "seasonal_contributing_years": [],
            "seasonal_windows": [],
            "rule": PORTWATCH_WATCH_RULE,
            "rule_type": PORTWATCH_HOLD_REASON,
        })
        series[cp_id] = []
    return signals, sources, series


def _shipping_watch_from_source(now, rows_for_chokepoint):
    """Preserved comparison logic for synthetic tests only while source is held.

    No default transport: production build_macro_watch calls the metadata-only
    hold above. Re-enablement requires independently reviewed written permission.
    """
    retrieved = datetime.now(timezone.utc)
    signals, sources, series = [], [], {}
    url = PORTWATCH_LAYER
    for cp_id, label in CHOKEPOINTS.items():
        error = None
        try:
            points = _normalise_port_rows(rows_for_chokepoint(cp_id))
            if not points:
                raise ValueError("No usable observations returned")
        except Exception as exception:
            points = []
            if isinstance(exception, ConflictingPortWatchDate):
                error = "PortWatch returned conflicting transit counts for the same date"
            elif isinstance(exception, PortWatchPageError):
                error = {
                    "source_timeout": "Source request timed out",
                    "source_connection": "Could not connect to source",
                    "http_status": f"Source returned HTTP {exception.code}" if exception.code else "Source returned an HTTP error",
                    "transport_security": "Source transport security check failed",
                    "rejected_transport": "Source response could not be read",
                }.get(exception.category, "PortWatch response did not match the expected format")
            else:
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
            "rule": PORTWATCH_WATCH_RULE,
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


def _shipping_route_patterns(signals):
    """Treat concurrent Suez weakness and Cape strength as possible rerouting, not proof."""
    by_id = {signal.get("id"): signal for signal in signals}
    suez, cape = by_id.get("chokepoint1"), by_id.get("chokepoint7")
    ready = all(signal and signal.get("data_status") == "current"
                and signal.get("seasonal_baseline") not in (None, 0)
                and signal.get("seven_day_average") is not None for signal in (suez, cape))
    if not ready:
        return [{"id": "suez_cape_rerouting", "name": "Suez-to-Cape rerouting pattern",
                 "status": "not evaluated", "rule": "Requires current Suez and Cape seven-day averages and at least three matched seasonal years."}]
    cape_change = (cape["seven_day_average"] / cape["seasonal_baseline"] - 1) * 100
    suez_decline = suez.get("below_baseline_pct")
    indicated = suez_decline is not None and suez_decline >= 25 and cape_change >= 25
    return [{"id": "suez_cape_rerouting", "name": "Suez-to-Cape rerouting pattern",
             "status": "possible rerouting pattern" if indicated else "not indicated",
             "suez_below_baseline_pct": suez_decline, "cape_above_baseline_pct": cape_change,
             "rule": "Possible pattern when Suez is at least 25% below and Cape is at least 25% above matched seasonal baselines. Co-movement suggests rerouting; it does not prove the cause."}]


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


def parse_debt_rows(payload):
    """Normalize the Treasury Debt to the Penny API response."""
    rows = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(rows, list):
        raise ValueError("Treasury debt response has no data rows")
    output = []
    for row in rows:
        try:
            day = date.fromisoformat(str(row["record_date"]))
            total = float(row["tot_pub_debt_out_amt"])
            held = float(row["debt_held_public_amt"])
            if math.isfinite(total) and math.isfinite(held) and total > 0 and held >= 0:
                output.append({"date": day.isoformat(), "total_public_debt": total,
                               "debt_held_by_public": held})
        except (KeyError, TypeError, ValueError):
            continue
    points = {point["date"]: point for point in output}
    return sorted(points.values(), key=lambda point: point["date"])


def parse_auction_rows(payload, as_of=None):
    """Parse recent Treasury auction records without assigning stress thresholds."""
    rows = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(rows, list):
        raise ValueError("Treasury auction response has no data rows")
    output = []
    as_of = as_of or datetime.now(timezone.utc).date()
    for row in rows:
        if not isinstance(row, dict):
            continue
        raw_date = row.get("comp_auction_close_date") or row.get("record_date")
        try:
            day = date.fromisoformat(str(raw_date)[:10])
        except (TypeError, ValueError):
            continue
        if day > as_of:
            continue
        def numeric(key):
            try:
                value = float(row.get(key))
                return value if math.isfinite(value) and value >= 0 else None
            except (TypeError, ValueError):
                return None
        high_yield = numeric("high_yield")
        bid_to_cover = numeric("bid_to_cover_ratio")
        if high_yield is None and bid_to_cover is None:
            continue
        output.append({
            "date": day.isoformat(),
            "security_type": str(row.get("security_type") or "Unknown"),
            "security_term": str(row.get("security_term") or row.get("security_desc") or "Unspecified"),
            "high_yield_pct": high_yield,
            "bid_to_cover_ratio": bid_to_cover,
        })
    by_key = {(row["date"], row["security_type"], row["security_term"]): row for row in output}
    return sorted(by_key.values(), key=lambda row: (row["date"], row["security_type"], row["security_term"]))[-100:]


def _fetch_treasury_auctions(now):
    retrieved = datetime.now(timezone.utc)
    points, error = [], None
    try:
        response = _get(TREASURY_AUCTIONS_API, params={
            "sort": "-record_date", "page[size]": 300,
            "fields": "record_date,security_type,security_term,security_desc,comp_auction_close_date,high_yield,bid_to_cover_ratio",
        })
        points = parse_auction_rows(response.json())
        if not points:
            raise ValueError("No usable Treasury auction results returned")
    except Exception as exception:
        error = _safe_error(exception) if isinstance(exception, requests.RequestException) else "Treasury auction response could not be parsed"
        points = []
    latest = max((date.fromisoformat(point["date"]) for point in points), default=None)
    source = _source("U.S. Treasury marketable securities auction results", TREASURY_AUCTIONS_API,
                     "Several auctions per week", 7, retrieved, latest, now,
                     "Published high yields and bid-to-cover ratios are context, not calibrated funding-stress alerts.",
                     error, "debt:auctions")
    current = source["status"] == "current"
    latest_point = max(points, key=lambda point: (point["date"], point["security_type"], point["security_term"])) if points else None
    watch = {
        "id": "treasury_auction_results", "source_id": "debt:auctions",
        "name": "U.S. Treasury auction results", "observed_at": latest.isoformat() if latest else None,
        "data_status": source["status"], "status": "context",
        "latest_high_yield_pct": latest_point["high_yield_pct"] if current and latest_point else None,
        "latest_bid_to_cover_ratio": latest_point["bid_to_cover_ratio"] if current and latest_point else None,
        "rule": "Context series only; no auction-stress threshold is calibrated yet.",
        "rule_type": "U.S. marketable Treasury auctions; these figures are not sovereign-debt measures for other countries.",
    }
    return watch, source, points


def parse_tic_history(text):
    """Read the Treasury monthly TIC text table (values are USD millions)."""
    output = []
    for line in str(text).splitlines():
        fields = line.split()
        if len(fields) < 33:
            continue
        try:
            month = datetime.strptime(fields[0], "%Y-%b").date().replace(day=1)
            total, private, official = (float(fields[index]) for index in (30, 31, 32))
            if all(math.isfinite(value) for value in (total, private, official)):
                output.append({"date": month.isoformat(), "total_net_inflows_millions": total,
                               "private_net_inflows_millions": private,
                               "official_net_inflows_millions": official})
        except (ValueError, OverflowError):
            continue
    points = {point["date"]: point for point in output}
    return sorted(points.values(), key=lambda point: point["date"])


def _trade_points(rows, start, end):
    """Apply identical monthly observation checks to the API and public CSV."""
    dates, points = set(), []
    for label, raw in rows:
        day = date.fromisoformat(label)
        if day.isoformat() != label or day.day != 1 or not start <= day <= end or day in dates:
            raise ValueError("Invalid BEA trade month")
        dates.add(day)
        if raw in ("", "."):
            continue
        value = float(raw)
        if not math.isfinite(value) or value < 0:
            raise ValueError("Invalid BEA trade value")
        points.append({"date": label, "value_millions": value})
    if not points:
        raise ValueError("No usable BEA trade observations returned")
    return sorted(points, key=lambda point: point["date"])


def parse_fred_csv(text, series_id, start=date.min, end=date.max):
    rows = csv.reader(io.StringIO(text.lstrip("\ufeff")), strict=True)
    if next(rows, None) not in (["observation_date", series_id], ["DATE", series_id]):
        raise ValueError("Unexpected BEA trade CSV columns")
    return _trade_points(rows, start, end)


def _fetch_debt(now):
    retrieved = datetime.now(timezone.utc)
    error, points = None, []
    try:
        start = (now.date() - timedelta(days=365 * 12)).isoformat()
        response = _get(TREASURY_DEBT_API, params={
            "fields": "record_date,tot_pub_debt_out_amt,debt_held_public_amt",
            "filter": f"record_date:gte:{start}", "sort": "record_date",
            "page[size]": 5000,
        })
        points = parse_debt_rows(response.json())
        if not points:
            raise ValueError("No usable Treasury debt observations returned")
    except Exception as exception:
        error = _safe_error(exception) if isinstance(exception, requests.RequestException) else "Treasury debt response could not be parsed"
    latest = points[-1] if points else None
    observed = date.fromisoformat(latest["date"]) if latest else None
    source = _source("U.S. public debt outstanding", TREASURY_DEBT_API, "Daily business days", 5,
                     retrieved, observed, now, "Total public debt and debt held by the public; U.S. federal debt only.",
                     error, "debt:us")
    age, status = _age_status(observed, now, 5)
    if error:
        status = "unavailable"
    prior = _prior_point(points, 365)
    yoy = ((latest["total_public_debt"] / prior["total_public_debt"] - 1) * 100
           if latest and prior and prior["total_public_debt"] else None)
    watch = {
        "id": "us_federal_debt", "source_id": "debt:us", "name": "U.S. federal debt",
        "observed_at": latest["date"] if latest else None, "data_status": status,
        "status": "context", "total_public_debt": latest["total_public_debt"] if status == "current" else None,
        "debt_held_by_public": latest["debt_held_by_public"] if status == "current" else None,
        "change_1y_pct": yoy if status == "current" else None,
        "rule": "Context series only; no debt-stress threshold is calibrated yet.",
        "rule_type": "U.S. federal debt stock; not a global sovereign-debt measure.",
    }
    return watch, source, points[-3000:]


def _fetch_tic(now):
    retrieved = datetime.now(timezone.utc)
    error, points = None, []
    try:
        response = _get(TIC_HISTORY)
        points = parse_tic_history(response.text)
        if not points:
            raise ValueError("No usable Treasury TIC rows returned")
    except Exception as exception:
        error = _safe_error(exception) if isinstance(exception, requests.RequestException) else "Treasury TIC response could not be parsed"
    latest = points[-1] if points else None
    observed = date.fromisoformat(latest["date"]) if latest else None
    source = _source("Treasury TIC cross-border portfolio flows", TIC_HISTORY, "Monthly release", 120,
                     retrieved, observed, now,
                     "Total TIC net foreign inflows; millions of dollars, not seasonally adjusted. Excludes direct investment.",
                     error, "flows:tic")
    if error:
        source["status"] = "unavailable"
    watch = {
        "id": "us_tic_flows", "source_id": "flows:tic", "name": "U.S. cross-border portfolio flows",
        "observed_at": latest["date"] if latest else None, "data_status": source["status"],
        "status": "context", "total_net_inflows_millions": latest["total_net_inflows_millions"] if source["status"] == "current" else None,
        "private_net_inflows_millions": latest["private_net_inflows_millions"] if source["status"] == "current" else None,
        "official_net_inflows_millions": latest["official_net_inflows_millions"] if source["status"] == "current" else None,
        "rule": "Context series only; monthly flows can be volatile and revised.",
        "rule_type": "U.S. cross-border portfolio flow estimate; excludes direct investment.",
    }
    return watch, source, points[-240:]


def parse_tic_holdings(text):
    """Parse Treasury Table 5 as coherent month-end stock snapshots.

    Fail closed if a month/row is incomplete, inconsistent or duplicated.
    The residual and official subtotal are not individual country positions.
    """
    rows = [[cell.strip() for cell in row] for row in csv.reader(io.StringIO(text.lstrip("\ufeff")), delimiter="\t")]
    headers = [i for i, row in enumerate(rows) if row and row[0] == "Country"]
    if len(headers) != 1 or not any(row and row[0] == "Billions of dollars" for row in rows[:headers[0]]):
        raise ValueError("Unexpected TIC holdings table header or unit")
    start = headers[0]
    months = rows[start][1:]
    while months and not months[-1]:
        months.pop()
    if not months or any(not re.fullmatch(r"\d{4}-\d{2}", month) for month in months):
        raise ValueError("Invalid TIC holdings dates")
    dates = [date(int(m[:4]), int(m[5:]), calendar.monthrange(int(m[:4]), int(m[5:]))[1]) for m in months]
    ordinals = sorted(day.year * 12 + day.month for day in dates)
    if ordinals != list(range(ordinals[0], ordinals[-1] + 1)):
        raise ValueError("Duplicate or missing TIC holdings month")
    values = {}
    for row in rows[start + 1:]:
        if not row or not row[0] or row[0] == "Notes:":
            break
        name = row[0]
        if name in values or len(row) < len(months) + 1 or any(row[len(months) + 1:]):
            raise ValueError("Duplicate or malformed TIC holdings row")
        raw = row[1:len(months) + 1]
        if any(not re.fullmatch(r"\d+(?:\.\d+)?", cell) for cell in raw):
            raise ValueError("Missing or invalid TIC holdings value")
        positions = [float(cell) for cell in raw]
        if not all(math.isfinite(value) for value in positions):
            raise ValueError("Nonfinite TIC holdings value")
        values[name] = positions
    required = {"Grand Total", "All Other", "Of Which: Foreign Official"}
    if not required.issubset(values):
        raise ValueError("Required TIC holdings aggregates missing")
    countries = [name for name in values if name not in required and not name.startswith("Of Which:")]
    if not countries:
        raise ValueError("No individual TIC holdings rows")
    points = []
    for i, day in enumerate(dates):
        total = values["Grand Total"][i]
        residual = values["All Other"][i]
        official = values["Of Which: Foreign Official"][i]
        positions = [{"country": country, "holdings_billions": values[country][i]} for country in countries]
        # Each published number is rounded to one decimal billion.
        tolerance = 0.05 * (len(countries) + 2) + 1e-8
        if total <= 0 or official > total or residual > total or abs(sum(p["holdings_billions"] for p in positions) + residual - total) > tolerance:
            raise ValueError("TIC holdings totals do not reconcile")
        points.append({
            "date": day.isoformat(), "grand_total_billions": total,
            "all_other_billions": residual, "foreign_official_billions": official,
            "countries": sorted(positions, key=lambda p: (-p["holdings_billions"], p["country"])),
        })
    return sorted(points, key=lambda p: p["date"])


def _fetch_tic_holdings(now):
    retrieved = datetime.now(timezone.utc)
    points, error = [], None
    try:
        points = parse_tic_holdings(_get(TIC_HOLDINGS).text)
        if date.fromisoformat(points[-1]["date"]) > now.date():
            points = []
            raise ValueError("Future TIC holdings date")
    except (requests.RequestException, ValueError, OverflowError, csv.Error) as exception:
        error = _safe_error(exception) if isinstance(exception, requests.RequestException) else "Treasury TIC holdings table is incomplete or invalid"
    latest = points[-1] if points else None
    observed = date.fromisoformat(latest["date"]) if latest else None
    budget = SOURCE_REGISTRY["flows:tic_holdings"]["freshness_budget_days"]
    source = _source("Treasury TIC major foreign holdings", TIC_HOLDINGS, "Monthly; month-end positions", budget,
                     retrieved, observed, now,
                     "Table 5: month-end holdings in billions of U.S. dollars; custody location may differ from beneficial ownership.", error, "flows:tic_holdings")
    current = source["status"] == "current"
    watch = {
        "id": "us_tic_country_holdings", "source_id": "flows:tic_holdings",
        "name": "Foreign holdings of U.S. Treasury securities",
        "observed_at": latest["date"] if latest else None, "data_status": source["status"], "status": "context",
        **{key: latest[key] if current else None for key in ("grand_total_billions", "all_other_billions", "foreign_official_billions")},
        "top_country_holdings": latest["countries"][:10] if current else [],
        "rule": "Month-end positions, not purchases or sales. No stress threshold is assigned.",
        "rule_type": "Reported by country or jurisdiction of custody/residence; not necessarily ultimate beneficial ownership.",
    }
    return watch, source, points


def _fetch_trade_series(kind, series_id, now):
    url = f"https://fred.stlouisfed.org/series/{series_id}"
    # Monthly FRED observations are labelled on the first of the requested
    # month, even when the query starts later that month.
    configured = bool(os.environ.get("FRED_API_KEY"))
    end = now.astimezone(FRED_ZONE).date() if configured else now.date()
    start = end.replace(year=end.year - 20, day=1)
    if configured:
        # Select one transport before requesting data. Never try a second route
        # on access denial, a malformed table, or any other source failure.
        rows = fetch_observations(series_id, as_of=end, start=start)
        points = _trade_points(rows, start, end)
    else:
        response = _get(FRED_GRAPH_CSV, params={"id": series_id, "cosd": start.isoformat()})
        points = parse_fred_csv(response.text, series_id, start, now.date())
    return kind, url, points


def _fetch_trade(now):
    retrieved = datetime.now(timezone.utc)
    transport = "FRED API" if os.environ.get("FRED_API_KEY") else "FRED graph CSV"
    results, errors = {}, {}
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {pool.submit(_fetch_trade_series, kind, series_id, now): kind
                   for kind, series_id in TRADE_SERIES.items()}
        for future in as_completed(futures):
            kind = futures[future]
            try:
                results[kind] = future.result()
            except FredError as error:
                if error.status is not None:
                    errors[kind] = f"FRED API returned HTTP {error.status}"
                else:
                    errors[kind] = {
                        "timeout": "FRED API request timed out",
                        "transport": "Could not connect to the FRED API",
                    }.get(error.category, "FRED API response could not be verified")
            except Exception as exception:
                errors[kind] = _safe_error(exception) if isinstance(exception, requests.RequestException) else "BEA trade response could not be parsed"
    sources, watches, series = [], [], {}
    names = {"exports": "U.S. exports of goods and services", "imports": "U.S. imports of goods and services"}
    for kind, series_id in TRADE_SERIES.items():
        result = results.get(kind)
        points = result[2] if result else []
        url = result[1] if result else f"https://fred.stlouisfed.org/series/{series_id}"
        latest = points[-1] if points else None
        observed = date.fromisoformat(latest["date"]) if latest else None
        source_id = f"trade:{kind}"
        source = _source(names[kind], url, "Monthly", 120, retrieved, observed, now,
                         f"BEA balance-of-payments series {series_id} via {transport}, millions of current dollars, seasonally adjusted.",
                         errors.get(kind), source_id)
        sources.append(source)
        if errors.get(kind):
            source["status"] = "unavailable"
        prior = _prior_point(points, 365)
        yoy = ((latest["value_millions"] / prior["value_millions"] - 1) * 100
               if latest and prior and prior["value_millions"] else None)
        watches.append({
            "id": f"us_{kind}", "source_id": source_id, "name": names[kind],
            "observed_at": latest["date"] if latest else None, "data_status": source["status"],
            "status": "context", "value_millions": latest["value_millions"] if source["status"] == "current" else None,
            "change_1y_pct": yoy if source["status"] == "current" else None,
            "rule": "Context series only; no trade-stress threshold is calibrated yet.",
            "rule_type": "Monthly U.S. balance-of-payments data; not a global trade total.",
        })
        series[kind] = points[-300:]
    if (len(series.get("exports", [])) and len(series.get("imports", []))
            and series["exports"][-1]["date"] == series["imports"][-1]["date"]):
        balance = series["exports"][-1]["value_millions"] - series["imports"][-1]["value_millions"]
        for watch in watches:
            watch["same_month_trade_balance_millions"] = balance if watch["data_status"] == "current" else None
    return watches, sources, series


def build_macro_watch(now=None, *, batch_ecb=False):
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    currencies, currency_sources, currency_series = _fetch_ecb_panel(now) if batch_ecb else _fetch_currencies(now)
    shipping, shipping_sources, shipping_series = _shipping_watch(now)
    climate, climate_source, climate_series = _fetch_climate(now)
    with ThreadPoolExecutor(max_workers=5) as pool:
        debt_future = pool.submit(_fetch_debt, now)
        auctions_future = pool.submit(_fetch_treasury_auctions, now)
        flows_future = pool.submit(_fetch_tic, now)
        holdings_future = pool.submit(_fetch_tic_holdings, now)
        trade_future = pool.submit(_fetch_trade, now)
        debt, debt_source, debt_series = debt_future.result()
        auctions, auctions_source, auctions_series = auctions_future.result()
        flows, flows_source, flows_series = flows_future.result()
        holdings, holdings_source, holdings_series = holdings_future.result()
        trade, trade_sources, trade_series = trade_future.result()
    sources = currency_sources + shipping_sources + [climate_source, debt_source, auctions_source, flows_source, holdings_source] + trade_sources
    domain_health = assess_domain_health(sources)
    return {
        "schema": 2, "generated": now.isoformat(),  # Shared export release identifier, not retrieval time.
        "sources": sources,
        "source_registry": SOURCE_REGISTRY,
        "domain_health": domain_health,
        "watches": {"currencies": currencies, "shipping": shipping, "shipping_patterns": _shipping_route_patterns(shipping), "climate": [climate],
                    "sovereign_debt": [debt, auctions], "capital_flows": [flows, holdings], "trade": trade},
        "series": {"currencies": currency_series, "shipping": shipping_series, "climate": climate_series,
                   "sovereign_debt": debt_series, "treasury_auctions": auctions_series, "capital_flows": flows_series, "treasury_holdings": holdings_series, "trade": trade_series},
        "method_note": "Exploratory watches surface unusual observations. Debt stocks, Treasury auction results, flows, foreign Treasury holdings and trade are context, not calibrated crisis probabilities or forecasts. They are not investment advice or evidence of local insurance losses.",
    }
