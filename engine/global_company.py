#!/usr/bin/env python3
"""Isolated prototype: local-currency annual SEC 20-F cash-flow ledger.

No live requests; consumes cached SEC Company Facts JSON. Fixed issuer,
taxonomy and local reporting-currency contracts intentionally fail closed.
No ADR/FX conversion, automatic market cap, return forecast, or cross-currency
comparison. Tags describe issuer-reported cash capital outlays, not FCFE.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import date, datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import re
from typing import Optional

SOURCE = "https://data.sec.gov/api/xbrl/companyfacts/"
FORMS = frozenset(("20-F", "20-F/A"))
ACCESSION = re.compile(r"\d{10}-\d{2}-\d{6}")
MAX_AGE_DAYS = 460
OBSERVATIONS = 11
MAX_SOURCE_BYTES = 25_000_000
METHOD = 'SEC 20-F Company Facts, fixed local currency/taxonomy; CFO less same-filing tagged cash capex. No currency conversion, market prices, or FCFE.'
SOURCE_ERROR = 'Cached source unavailable or not verified.'

IFRS_CFO = "CashFlowsFromUsedInOperatingActivities"
IFRS_BROAD = "PurchaseOfPropertyPlantAndEquipmentIntangibleAssetsOtherThanGoodwillInvestmentPropertyAndOtherNoncurrentAssets"
IFRS_PPE = "PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities"
GAAP_CFO = "NetCashProvidedByUsedInOperatingActivities"
GAAP_BROAD = "PaymentsToAcquireProductiveAssets"
GAAP_PPE = "PaymentsToAcquirePropertyPlantAndEquipment"
CAPEX = {
    "ifrs-full": ((IFRS_BROAD, "broad-noncurrent-assets"), (IFRS_PPE, "cash-ppe")),
    "us-gaap": ((GAAP_BROAD, "productive-assets"), (GAAP_PPE, "cash-ppe")),
}
CFO = {"ifrs-full": IFRS_CFO, "us-gaap": GAAP_CFO}


@dataclass(frozen=True)
class Issuer:
    ticker: str
    cik: int
    taxonomy: str
    currency: str

    @property
    def source_url(self) -> str:
        return f"{SOURCE}CIK{self.cik:010d}.json"


# All are foreign private issuers accessible through SEC 20-F reporting.
# ticker labels identify the issuer; underlying security or ADR is not valued.
UNIVERSE = (
    Issuer("ASML", 937966, "us-gaap", "EUR"),
    Issuer("NVO", 353278, "ifrs-full", "DKK"),
    Issuer("SAP", 1000184, "ifrs-full", "EUR"),
    Issuer("TM", 1094517, "ifrs-full", "JPY"),
    Issuer("TSM", 1046179, "ifrs-full", "TWD"),
)


def calendar_day(value: str) -> date:
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("invalid ISO date")
    return date.fromisoformat(value)


def numeric(v) -> bool:
    try:
        return type(v) in (int, float) and math.isfinite(v)
    except OverflowError:
        return False


def facts(taxonomy, tag, currency, as_of, *, capex=False):
    """Index a single tag in one reporting currency; preserve conflict keys.

    Each value is an exact start/end/filed/accession/form identity. Multiple
    records with that identity but conflicting numeric values are withheld.
    Other currencies, taxonomies, quarterly facts, and future filings ignored.
    """
    result = {}
    entries = taxonomy.get(tag, {}).get("units", {}).get(currency, [])
    for row in entries:
        try:
            start, end, filed, accession, form = (row[k] for k in ("start","end","filed","accn","form"))
            start_date, end_date, filed_date = map(calendar_day, (start, end, filed))
            if not (350 <= (end_date-start_date).days+1 <= 380 and end_date <= filed_date <= as_of):
                continue
            if form not in FORMS or not ACCESSION.fullmatch(accession):
                continue
        except (TypeError, KeyError, ValueError):
            continue
        identity = (start, end, filed, accession, form)
        v = row.get("val")
        if not numeric(v) or (capex and v < 0):
            result[identity] = None
        elif identity in result and (result[identity] is None or result[identity]["value"] != v):
            result[identity] = None
        elif identity not in result:
            result[identity] = {"tag":tag,"value":v}
    return result


def capex_for(indexes, identity, issuer):
    """Broad aggregate is preferred by tag presence, not by magnitude.

    Never add a PPE fact to a broader aggregate. A present but ambiguous broad
    amount is unknown: it is not permission to select the narrower fact.
    Separate intangible purchases are not included or substituted.
    """
    for tag, scope in CAPEX[issuer.taxonomy]:
        if identity in indexes[tag]:
            return indexes[tag][identity], tag, scope
    return None, None, None


def period_status(annual, as_of):
    if not annual:
        return "unavailable", None
    age = (as_of-calendar_day(annual[-1]["end"])).days
    return ("past-age-window" if age>MAX_AGE_DAYS else "within-age-window"), age


def make_warnings(annual, as_of, source_error):
    status, age = period_status(annual, as_of)
    warnings = ["Cached Company Facts only; the latest available 20-F was not independently checked."]
    if source_error:
        warnings.insert(0,source_error)
    elif not annual:
        warnings.insert(0,"No qualifying 20-F annual cash-flow facts in the configured taxonomy/currency.")
    elif annual[-1]["free_cash_flow_proxy"] is None:
        warnings.insert(0,"Latest annual FCF proxy unavailable; no zero fill, older period, alternate currency, or other taxonomy substituted.")
    if status == "past-age-window":
        warnings.insert(0,f"Latest observed fiscal period is {age} days old; outside the {MAX_AGE_DAYS}-day annual-period window.")
    if any(r["capex_scope"] not in (None,"cash-ppe") for r in annual):
        warnings.append("At least one period uses broad capital/noncurrent asset outlays rather than cash PPE only; scopes differ and are not added together.")
    if len({r["capex_scope"] for r in annual if r["free_cash_flow_proxy"] is not None})>1:
        warnings.append("Capital-outlay scope changed over history; do not compare FCF growth across definitions.")
    if len(annual)<OBSERVATIONS or any(r["free_cash_flow_proxy"] is None for r in annual):
        warnings.append("Annual history is incomplete; missing amounts are unknown.")
    warnings.append("Nominal local reporting currency. No currency conversion, ADR ratio, price, or fair-value estimate.")
    return warnings


def _row(issuer, name, annual, as_of, sha256, observed_at, source_error=None):
    pstatus,age=period_status(annual,as_of)
    status=("unavailable" if source_error or not annual else
            "incomplete" if annual[-1]["free_cash_flow_proxy"] is None else "available")
    return {
        "ticker":issuer.ticker, "cik":issuer.cik, "name":name,
        "taxonomy":issuer.taxonomy, "currency":issuer.currency,
        "source_url":issuer.source_url, "source_sha256":sha256,
        "cache_observed_at":observed_at, "source_error":source_error,
        "status":status, "latest_period_status":pstatus, "latest_period_age_days":age,
        "annual":annual, "warnings":make_warnings(annual,as_of,source_error),
    }


def parse_company(raw: bytes, issuer: Issuer, as_of: date, observed_at: Optional[str] = None):
    sha256=hashlib.sha256(raw).hexdigest()
    if len(raw)>MAX_SOURCE_BYTES:
        raise ValueError("source size exceeds budget")
    document=json.loads(raw)
    if type(document.get("cik")) is not int or document["cik"] != issuer.cik:
        raise ValueError("issuer identity mismatch")
    name=document.get("entityName")
    if not isinstance(name,str) or not name.strip():
        raise ValueError("issuer name unavailable")
    # Never substitute another taxonomy, including legacy GAAP filings.
    tx=document["facts"][issuer.taxonomy]
    cfo=facts(tx,CFO[issuer.taxonomy],issuer.currency,as_of)
    capex={tag:facts(tx,tag,issuer.currency,as_of,capex=True) for tag,_ in CAPEX[issuer.taxonomy]}
    keys=set(cfo)
    for idx in capex.values():
        keys.update(idx)
    # Find the most recent observed exact filing for each full annual period.
    # A newer qualifying recognized tag with no other fact yields a gap.
    latest={}
    for key in keys:
        period=key[:2]
        candidates=latest.setdefault(period,[])
        if not candidates or key[2]>candidates[0][2]:
            latest[period]=[key]
        elif key[2]==candidates[0][2]:
            candidates.append(key)
    by_end={}
    for (start,end), candidates in latest.items():
        by_end.setdefault(end,[]).append((start,candidates))
    annual=[]
    prev_end=None
    for end in sorted(by_end)[-OBSERVATIONS:]:
        # Same end with competing annual starts (or simultaneous accessions)
        # has no defensible primary period; no arbitrary selection.
        periods=by_end[end]
        if len(periods)!=1 or len(periods[0][1])!=1:
            raise ValueError("ambiguous annual period or most recent filing")
        start,candidates=periods[0]
        identity=candidates[0]
        if prev_end is not None and start<=prev_end:
            raise ValueError("overlapping annual periods")
        prev_end=end
        _,_,filed,accession,form=identity
        op=cfo.get(identity)
        capital,capex_tag,capex_scope=capex_for(capex,identity,issuer)
        proxy=None
        if op is not None and capital is not None:
            v=op["value"]-capital["value"]
            if numeric(v):
                proxy=v
        annual.append({
            "start":start, "end":end, "filed":filed, "accession":accession, "form":form,
            "operating_cash_flow":op, "cash_capital_outlay":capital,
            "cash_capital_outlay_tag":capex_tag, "capex_scope":capex_scope,
            "free_cash_flow_proxy":proxy,
        })
    return _row(issuer,name,annual,as_of,sha256,observed_at)


def unavailable(issuer,as_of,raw=None,observed_at=None,error=SOURCE_ERROR):
    return _row(issuer,None,[],as_of,hashlib.sha256(raw).hexdigest() if raw is not None else None,observed_at,error)


def build_ledger(source_dir: Path, as_of: date):
    companies=[]
    for issuer in UNIVERSE:
        raw=None
        observed_at=None
        try:
            path=source_dir/f"mosaic-sec-{issuer.ticker}.json"
            if path.stat().st_size>MAX_SOURCE_BYTES:
                raise ValueError("source larger than allowed")
            raw=path.read_bytes()
            # This is a file observation timestamp, not proof that the source
            # was updated or independently checked at that time.
            observed_at=datetime.fromtimestamp(path.stat().st_mtime,tz=timezone.utc).isoformat()
            companies.append(parse_company(raw,issuer,as_of,observed_at))
        except (OSError,TypeError,ValueError,AttributeError,KeyError,OverflowError):
            companies.append(unavailable(issuer,as_of,raw,observed_at))
    payload={
        "schema":1, "as_of_utc":as_of.isoformat(), "annual_period_max_age_days":MAX_AGE_DAYS,
        "methodology":METHOD,
        "companies":companies,
    }
    validate_ledger(payload)
    return payload


def validate_ledger(payload):
    """Validate derived release contract against fixed issuer/currency mapping."""
    if set(payload)!={"schema","as_of_utc","annual_period_max_age_days","methodology","companies"} or type(payload["schema"]) is not int or payload["schema"]!=1 or type(payload["annual_period_max_age_days"]) is not int or payload["annual_period_max_age_days"]!=MAX_AGE_DAYS or payload["methodology"]!=METHOD:
        raise ValueError("invalid ledger schema")
    as_of=calendar_day(payload["as_of_utc"])
    if [(r["ticker"],r["cik"],r["taxonomy"],r["currency"]) for r in payload["companies"]] != [(i.ticker,i.cik,i.taxonomy,i.currency) for i in UNIVERSE]:
        raise ValueError("issuer, taxonomy or reporting currency changed")
    for issuer,c in zip(UNIVERSE,payload["companies"]):
        if set(c)!={"ticker","cik","name","taxonomy","currency","source_url","source_sha256","cache_observed_at",
                   "source_error","status","latest_period_status","latest_period_age_days","annual","warnings"} or type(c["cik"]) is not int:
            raise ValueError("invalid issuer schema")
        if c["source_url"]!=issuer.source_url or not isinstance(c["annual"],list) or len(c["annual"])>OBSERVATIONS:
            raise ValueError("invalid source contract")
        if c["source_sha256"] is not None and not re.fullmatch(r"[a-f0-9]{64}",c["source_sha256"]):
            raise ValueError("invalid source digest")
        if c["cache_observed_at"] is not None:
            stamp=datetime.fromisoformat(c["cache_observed_at"])
            if stamp.utcoffset()!=timezone.utc.utcoffset(stamp):
                raise ValueError("cache timestamp must be UTC")
        if c["source_error"] is not None:
            if c["source_error"]!=SOURCE_ERROR or c["annual"] or c["name"] is not None:
                raise ValueError("unverified issuer supplied data")
        elif not isinstance(c["name"],str) or not c["name"].strip() or c["source_sha256"] is None:
            raise ValueError("missing issuer provenance")
        prev_end=None
        for r in c["annual"]:
            if set(r)!={"start","end","filed","accession","form","operating_cash_flow","cash_capital_outlay",
                        "cash_capital_outlay_tag","capex_scope","free_cash_flow_proxy"}:
                raise ValueError("invalid annual row schema")
            start,end,filed=map(calendar_day,(r["start"],r["end"],r["filed"]))
            if not (350<=(end-start).days+1<=380 and end<=filed<=as_of and (prev_end is None or start>prev_end)):
                raise ValueError("invalid annual fiscal span")
            prev_end=end
            if r["form"] not in FORMS or not ACCESSION.fullmatch(r["accession"]):
                raise ValueError("invalid 20-F accession")
            op,cap=r["operating_cash_flow"],r["cash_capital_outlay"]
            if op is not None and (set(op)!={"tag","value"} or op["tag"]!=CFO[issuer.taxonomy] or not numeric(op["value"])):
                raise ValueError("invalid CFO evidence")
            tag,scope=r["cash_capital_outlay_tag"],r["capex_scope"]
            scopes=dict(CAPEX[issuer.taxonomy])
            if (tag is None and scope is not None) or (tag is not None and (tag not in scopes or scope!=scopes[tag])):
                raise ValueError("invalid capex scope")
            if cap is not None and (set(cap)!={"tag","value"} or cap["tag"]!=tag or not numeric(cap["value"]) or cap["value"]<0):
                raise ValueError("invalid capex evidence")
            proxy=op["value"]-cap["value"] if op is not None and cap is not None else None
            if not numeric(proxy):
                proxy=None
            if r["free_cash_flow_proxy"]!=proxy or (proxy is not None and not numeric(r["free_cash_flow_proxy"])):
                raise ValueError("FCF identity mismatch")
        status,age=period_status(c["annual"],as_of)
        if (c["latest_period_status"],c["latest_period_age_days"])!=(status,age):
            raise ValueError("invalid fiscal-age status")
        expected="unavailable" if c["source_error"] or not c["annual"] else ("incomplete" if c["annual"][-1]["free_cash_flow_proxy"] is None else "available")
        if c["status"]!=expected or c["warnings"]!=make_warnings(c["annual"],as_of,c["source_error"]):
            raise ValueError("invalid availability or warnings")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir",type=Path,required=True)
    parser.add_argument("--as-of",type=calendar_day,required=True,help="UTC observation date, YYYY-MM-DD")
    parser.add_argument("--out",type=Path,required=True)
    args=parser.parse_args()
    payload=build_ledger(args.source_dir,args.as_of)
    args.out.write_text(json.dumps(payload,indent=2,ensure_ascii=False,allow_nan=False)+"\n")
    for r in payload["companies"]:
        latest=r["annual"][-1] if r["annual"] else {}
        print(r["ticker"],r["currency"],r["status"],r["latest_period_status"],latest.get("end"),
              latest.get("free_cash_flow_proxy"),latest.get("capex_scope"))


if __name__=="__main__":
    main()
