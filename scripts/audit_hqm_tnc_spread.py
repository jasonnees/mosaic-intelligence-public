"""Optional offline audit of the frozen HQM/TNC exhibit.

Use only the two original publisher workbooks matching the recorded digests.
xlrd and openpyxl are research-only here; no network request, scheduled loader,
or additional application dependency is introduced.
"""
import argparse
from decimal import Decimal
import hashlib
import io
import json
from pathlib import Path

SOURCES = {
    "HQM": ("The Treasury High Quality Market (HQM) Corporate Bond Yield Curve", 2024,
            73216, "b87130e49820b895742d21767f9771799c631cc4e92e4504ac5159a564385a01"),
    "TNC": ("The Treasury Nominal Coupon-Issue (TNC) Yield Curve", 2023,
            45419, "a0026be23ada7969260119ff8429224bd80ff2dd87bd5c3c456fc252f2df9031"),
}
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
MATURITIES = (5, 10, 20, 30)
FIRST, LAST = "2024-03", "2026-11"


def extract(path, kind):
    raw = Path(path).read_bytes()
    title, year, size, digest = SOURCES[kind]
    if len(raw) != size or hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError(f"{kind} workbook must match the pinned publication bytes")
    if kind == "HQM":
        import xlrd
        book = xlrd.open_workbook(file_contents=raw)
        sheet = book.sheet_by_name("Sheet1")
        rows = [sheet.row_values(i) for i in range(sheet.nrows)]
    else:
        from openpyxl import load_workbook
        book = load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
        try:
            rows = list(book["Sheet1"].values)
        finally:
            book.close()
    if (len(rows) != 206 or any(len(row) != 62 for row in rows)
            or rows[0][0] != title or rows[1][0] != "End of Month Spot Rates, Percent"
            or rows[4][0] != "Maturity"):
        raise ValueError(f"{kind} workbook title, dimensions or units mismatch")
    if [str(rows[3][i]) for i in range(2, 62, 12)] != [str(y) for y in range(year, year+5)]:
        raise ValueError(f"{kind} year headers mismatch")
    if list(rows[4][2:]) != MONTHS * 5:
        raise ValueError(f"{kind} month headers mismatch")
    curves = {}
    for i in range(2, 62):
        month = f"{year+(i-2)//12:04d}-{(i-2)%12+1:02d}"
        if not FIRST <= month <= LAST:
            continue
        rates = []
        for maturity in MATURITIES:
            row = [r for r in rows[6:] if r[0] == maturity]
            if len(row) != 1 or type(row[0][i]) not in (float, int):
                raise ValueError(f"{kind}: missing, invalid or duplicated {month}/{maturity} rate")
            bp = Decimal(str(row[0][i])) * 100
            if not bp.is_finite() or not 0 <= bp <= 10000 or bp != bp.to_integral_value():
                raise ValueError(f"{kind}: invalid rate scaling")
            rates.append(int(bp))
        curves[month] = rates
    if len(curves) != 33 or list(curves)[0] != FIRST or list(curves)[-1] != LAST:
        raise ValueError(f"{kind}: incomplete matched coverage")
    return curves


def audit(hqm, tnc):
    hc, tc = extract(hqm, "HQM"), extract(tnc, "TNC")
    if list(hc) != list(tc):
        raise ValueError("Unmatched observation months")
    return {"latestHQM": hc[LAST], "latestTNC": tc[LAST], "rows": [
        [month, *[h-t for h, t in zip(hc[month], tc[month], strict=True)]]
        for month in hc
    ]}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("hqm")
    p.add_argument("tnc")
    a = p.parse_args()
    print(json.dumps(audit(a.hqm, a.tnc), indent=2))
