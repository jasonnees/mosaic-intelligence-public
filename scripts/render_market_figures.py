"""Offline research build. Supply a private local copy of the pinned source ZIP.

Only rendered PNG figures and case-level summaries enter the public tree.
See docs/MARKET_FIGURES.md before changing the vintage or the windows.
"""
import csv
from datetime import date, datetime
import hashlib
import io
import json
import math
from pathlib import Path
import sys
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'engine'))
from market_history_catalog import REGIMES

DIGEST = '22ddbe90cb8a14084074524f6c5c2b7d64f79ae31c7575143cefc0e68e0199fa'


def observations(path):
    if Path(path).resolve().is_relative_to(ROOT):
        raise ValueError('Use a private source file outside the checkout')
    raw = Path(path).read_bytes()
    if hashlib.sha256(raw).hexdigest() != DIGEST:
        raise ValueError('Unexpected data vintage')
    with ZipFile(io.BytesIO(raw)) as z:
        lines = z.read('F-F_Research_Data_Factors_daily.csv').decode('latin-1').splitlines()
    rows = csv.reader(lines[lines.index(',Mkt-RF,SMB,HML,RF')+1:])
    result = []
    for row in rows:
        if not row or not row[0].strip():
            continue
        if row[0].startswith('Copyright'):
            break
        day, excess, _, _, rf = row
        stamp = datetime.strptime(day.strip(), '%Y%m%d').date()
        rate = (float(excess) + float(rf)) / 100
        if not math.isfinite(rate) or not -1 < rate < 1 or (result and stamp <= result[-1][0]):
            raise ValueError('Invalid factor or trading date')
        result.append((stamp, rate))
    if len(result) != 26360 or result[0][0] != date(1926,7,1) or result[-1][0] != date(2026,10,30):
        raise ValueError('Unexpected trading history')
    return result


def window(rows, case, pre):
    start, end = date.fromisoformat(case.view_start), date.fromisoformat(case.view_end)
    cutoff = date.fromisoformat(case.start)
    selected = [(day, r) for day, r in rows if start <= day <= end and (not pre or day < cutoff)]
    if len(selected) < 2:
        raise ValueError('Insufficient window')
    dates, levels, losses = [], [], []
    level = peak = 100.0
    for day, r in selected:
        if dates:  # 100 at the first displayed close
            level *= 1 + r
        peak = max(peak, level)
        dates.append(day)
        levels.append(level)
        losses.append(100*(level/peak - 1))
    return dates, levels, losses


def render(rows, case, pre, folder):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    import matplotlib.dates as mdates
    from matplotlib.ticker import PercentFormatter, MaxNLocator
    from PIL import Image
    dates, levels, losses = window(rows, case, pre)
    fig, (top, bottom) = plt.subplots(2, 1, sharex=True, figsize=(10.4,5.55),
                                      gridspec_kw={'height_ratios':[1.45,1]})
    fig.subplots_adjust(left=.105,right=.97,top=.90,bottom=.14,hspace=.43)
    for ax in (top, bottom):
        ax.spines[:].set_visible(False)
        ax.tick_params(axis='both',length=0,labelsize=11,pad=6,colors='#506880')
        ax.yaxis.set_major_locator(MaxNLocator(4))
        ax.grid(axis='y',color='#dce6ef',linewidth=.65)
        ax.set_xlim(dates[0],dates[-1])
        if not pre:
            ax.axvspan(date.fromisoformat(case.start),date.fromisoformat(case.end),color='#f8ead8',zorder=0)
    top.set_title('US equity total return   /   First close = 100',loc='left',fontsize=13,color='#193c60',weight='bold',pad=10)
    top.axhline(100,color='#7892aa',ls='--',lw=.9)
    top.plot(dates,levels,color='#165c96',lw=1.4)
    bottom.set_title('Drawdown from the highest close in this window',loc='left',fontsize=12,color='#193c60',weight='bold',pad=8)
    bottom.fill_between(dates,losses,0,color='#cc6d68',alpha=.24)
    bottom.plot(dates,losses,color='#a03647',lw=1.2)
    bottom.set_ylim(min(losses)*1.08,0)
    bottom.yaxis.set_major_formatter(PercentFormatter(100,decimals=0))
    span = (dates[-1]-dates[0]).days
    months = 12 if span >= 1070 else 6 if span >= 540 else 3
    bottom.xaxis.set_major_locator(mdates.MonthLocator(bymonth=range(1,13,months)))
    bottom.xaxis.set_major_formatter(mdates.DateFormatter('%b %Y'))
    fig.text(.105,.013,'Source: Kenneth R. French Data Library   ·   Fama/French daily factors   ·   October 2026 vintage',fontsize=9,color='#526882')
    out=io.BytesIO()
    fig.savefig(out,format='png',dpi=155)
    plt.close(fig)
    # Re-encode just the pixels. No plotted observations or source file metadata.
    buf=io.BytesIO()
    Image.open(out).convert('RGB').save(buf,'PNG',optimize=True)
    png=buf.getvalue()
    key=case.id+('-pre' if pre else '-full')
    filename=key+'-'+hashlib.sha256(png).hexdigest()[:12]+'.png'
    (folder/filename).write_bytes(png)
    return key,dict(image=filename,first=str(dates[0]),last=str(dates[-1]),gain=round(levels[-1]-100,2),
                    decline=round(min(losses),2),low=str(dates[losses.index(min(losses))]),
                    start=case.start,end=case.end,viewStart=case.view_start,viewEnd=case.view_end)


if __name__=='__main__':
    data=observations(sys.argv[1])
    folder=ROOT/'web/assets/market-figures'
    folder.mkdir(exist_ok=True)
    summary=dict(render(data,c,pre,folder) for c in REGIMES for pre in (False,True))
    (ROOT/'web/js/market-figures.js').write_text('// Generated case summaries only. See docs/MARKET_FIGURES.md.\nexport const figures = '+json.dumps(summary,indent=2)+';\n')
