"""Optional maintainer audit of frozen Damodaran aggregates (no raw files saved).

Requires xlrd in an isolated research environment. Not part of scheduled export,
runtime requirements or a release gate. Compare output with ANNUAL_ROWS in
web/js/us-equity-earnings-archive.js; source changes require independent review.
"""
import hashlib
import json
import math
from urllib.request import HTTPRedirectHandler, build_opener

BASE = 'https://pages.stern.nyu.edu/~adamodar/pc/archives/pedata'
HEADER = ['Industry Name', 'Number of firms', '% of Money Losing firms (Trailing)',
          'Current PE', 'Trailing PE', 'Forward PE', 'Aggregate Mkt Cap/ Net Income (all firms)',
          'Aggregate Mkt Cap/ Trailing Net Income (only money making firms)',
          'Expected growth - next 5 years', 'PEG Ratio']
MAX_BYTES = 1_000_000


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def extract(raw, year):
    import xlrd  # research-only dependency; no scheduled or health usage
    book = xlrd.open_workbook(file_contents=raw)
    sheet = book.sheet_by_name('Industry Averages')
    if (sheet.cell_value(0, 0) != 'Date updated:' or sheet.cell_value(2, 5) != 'US companies'
            or sheet.row_values(7) != HEADER):
        raise ValueError('Unqualified scope or header')
    date = xlrd.xldate_as_datetime(sheet.cell_value(0, 1), book.datemode).date().isoformat()
    if date != f'{year}-01-05':
        raise ValueError('Unexpected workbook update date')
    totals = [sheet.row_values(i) for i in range(8, sheet.nrows)
              if str(sheet.cell_value(i, 0)).strip() == 'Total Market']
    if len(totals) != 1:
        raise ValueError('Expected exactly one Total Market row')
    firms, multiple = totals[0][1], totals[0][6]
    if not (type(firms) in (int, float) and firms > 0 and int(firms) == firms
            and type(multiple) in (int, float) and math.isfinite(multiple) and multiple > 0):
        raise ValueError('Invalid aggregate')
    return dict(date=date, firms=int(firms), multiple=multiple,
                source=f'{BASE}{year-2001}.xls', sha256=hashlib.sha256(raw).hexdigest(), bytes=len(raw))


def audit(year):
    url = f'{BASE}{year-2001}.xls'
    with build_opener(NoRedirect()).open(url, timeout=25) as response:
        if response.status != 200 or response.url != url:
            raise ValueError('Unexpected archive response')
        raw = response.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError('Archive exceeded size limit')
    return extract(raw, year)


if __name__ == '__main__':
    print(json.dumps([audit(year) for year in range(2023, 2027)], indent=2))
