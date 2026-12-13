#!/usr/bin/env python3
"""Download JST Release 6 temporarily and publish aggregate coverage diagnostics only."""
from __future__ import annotations

import argparse
from datetime import date
import hashlib
import json
from pathlib import Path
import tempfile

import pandas as pd
import requests

ROOT = Path(__file__).resolve().parents[1]
SOURCE_URL = "https://www.macrohistory.net/app/download/9834512569/JSTdatasetR6.xlsx?t=1763503850"
LOCK_PATH = ROOT / "docs" / "JST_SOURCE_LOCK.json"


def normalized(name: object) -> str:
    return "".join(ch for ch in str(name).casefold() if ch.isalnum())


def load_lock(path: Path) -> dict:
    obj = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(obj, dict) or obj.get("source_url") != SOURCE_URL:
        raise ValueError("JST source lock is malformed or points to an unexpected URL.")
    digest = obj.get("sha256")
    if digest is not None and (not isinstance(digest, str) or len(digest) != 64):
        raise ValueError("JST source lock SHA-256 must be 64 hexadecimal characters or null.")
    return obj


def download(path: Path) -> str:
    digest = hashlib.sha256()
    with requests.get(SOURCE_URL, timeout=(15, 90), stream=True,
                      headers={"User-Agent": "MosaicIncome-JST-research/1.0"}) as response:
        response.raise_for_status()
        content_type = response.headers.get("Content-Type", "").casefold()
        if "html" in content_type:
            raise ValueError("JST download returned HTML instead of an Excel workbook.")
        with path.open("wb") as target:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                if chunk:
                    digest.update(chunk)
                    target.write(chunk)
    if path.stat().st_size < 10_000:
        raise ValueError("JST download is unexpectedly small.")
    with path.open("rb") as source:
        if source.read(4) != b"PK\x03\x04":
            raise ValueError("JST download is not a valid XLSX ZIP container.")
    return digest.hexdigest()


def audit(path: Path, sha256: str) -> dict:
    workbook = pd.ExcelFile(path, engine="openpyxl")
    sheet = workbook.sheet_names[0]
    frame = pd.read_excel(workbook, sheet_name=sheet)
    if frame.empty:
        raise ValueError("JST workbook's first sheet is empty.")

    columns = {normalized(c): c for c in frame.columns}
    year_col = next((columns[k] for k in ("year", "date", "time") if k in columns), None)
    country_col = next((columns[k] for k in ("country", "countryname", "iso", "iso3", "countrycode", "ifs") if k in columns), None)
    if year_col is None or country_col is None:
        raise ValueError("Could not identify country and year columns from the workbook headers.")

    year = pd.to_numeric(frame[year_col], errors="coerce")
    country = frame[country_col].astype("string").str.strip()
    valid_key = year.notna() & country.notna() & country.ne("")
    if not valid_key.all():
        raise ValueError(f"Found {int((~valid_key).sum())} rows without a country/year key.")
    years = year.astype("int64")
    keys = pd.DataFrame({"country": country, "year": years})
    duplicate_keys = int(keys.duplicated().sum())

    identifier_cols = {year_col, country_col}
    identifier_cols.update(columns[k] for k in ("iso", "iso3", "countrycode", "ifs", "countryname") if k in columns)
    support_names = {
        "crisisjstold", "jsttrilemmaiv", "rentipolated",
        "housingcapgainipolated", "eqcapgaininterp", "eqtrinterp", "eqdpinterp",
    }
    support_cols = [c for c in frame.columns if normalized(c) in support_names]
    variable_cols = [c for c in frame.columns if c not in identifier_cols and c not in support_cols]
    if not variable_cols:
        raise ValueError("No JST analytical variables were identified.")
    coverage = []
    for col in variable_cols:
        present = frame[col].notna()
        country_counts = pd.DataFrame({"country": country, "year": years, "present": present}).groupby("country")["present"].sum()
        present_years = years[present]
        coverage.append({
            "variable": str(col),
            "observations": int(present.sum()),
            "coverage_share": round(float(present.mean()), 6),
            "countries_with_data": int(country_counts.gt(0).sum()),
            "countries_with_20_or_more_years": int(country_counts.ge(20).sum()),
            "first_year": int(present_years.min()) if len(present_years) else None,
            "last_year": int(present_years.max()) if len(present_years) else None,
        })
    return {
        "schema": 1,
        "source": "Jordà–Schularick–Taylor Macrohistory Database, Release 6",
        "source_url": "https://www.macrohistory.net/database/",
        "source_file": "JSTdatasetR6.xlsx",
        "sha256": sha256,
        "consulted": date.today().isoformat(),
        "license": "CC BY-NC-SA 4.0",
        "raw_workbook_published": False,
        "sheet": sheet,
        "row_count": int(len(frame)),
        "country_count": int(country.nunique()),
        "first_year": int(years.min()),
        "last_year": int(years.max()),
        "distinct_years": int(years.nunique()),
        "duplicate_country_year_rows": duplicate_keys,
        "jst_variable_count": len(variable_cols),
        "jst_variable_names": [str(c) for c in variable_cols],
        "excluded_support_columns": [str(c) for c in support_cols],
        "coverage_by_variable": coverage,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path)
    parser.add_argument("--summary", type=Path)
    parser.add_argument("--allow-unpinned", action="store_true",
                        help="Audit and report the source hash without requiring the committed SHA-256.")
    args = parser.parse_args()
    lock = load_lock(LOCK_PATH)
    with tempfile.TemporaryDirectory(prefix="mosaic-jst-") as tmp:
        workbook_path = Path(tmp) / "JSTdatasetR6.xlsx"
        digest = download(workbook_path)
        expected = lock.get("sha256")
        if expected is None and not args.allow_unpinned:
            raise SystemExit(f"JST source is not pinned. Observed SHA-256: {digest}")
        if expected is not None and digest != expected:
            raise SystemExit(f"JST source hash changed. Expected {expected}; observed {digest}.")
        report = audit(workbook_path, digest)

    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        encoded = json.dumps(report, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
        args.output.write_text(encoded, encoding="utf-8")
        manifest_path = args.output.parent / "manifest.json"
        if manifest_path.exists():
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            manifest.setdefault("files", {})[args.output.name] = hashlib.sha256(args.output.read_bytes()).hexdigest()
            manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf-8")
    summary = [
        "## JST Release 6 source audit",
        "",
        f"- SHA-256: `{report['sha256']}`",
        f"- Sample: {report['first_year']}–{report['last_year']} ({report['distinct_years']} distinct years)",
        f"- Countries: {report['country_count']} · rows: {report['row_count']} · JST variables: {report['jst_variable_count']}",
        f"- Duplicate country-year rows: {report['duplicate_country_year_rows']}",
        f"- Consultation date: {report['consulted']}",
        "- Raw workbook: temporary runner storage only; not uploaded or committed.",
    ]
    summary_text = "\n".join(summary) + "\n"
    print(summary_text, flush=True)
    print("JST variable columns: " + " | ".join(report["jst_variable_names"]), flush=True)
    if args.summary:
        with args.summary.open("a", encoding="utf-8") as target:
            target.write(summary_text)
    if report["duplicate_country_year_rows"]:
        raise SystemExit("JST audit failed: duplicate country-year rows.")
    if report["jst_variable_count"] != 48:
        raise SystemExit("JST audit failed: expected 48 documented variables, found " + str(report["jst_variable_count"]) + ".")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
