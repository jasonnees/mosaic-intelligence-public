"""No source observations or graphics libraries required by CI."""
from datetime import date
from hashlib import sha256
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from scripts.render_market_figures import REGIMES, window

ROOT = Path(__file__).resolve().parents[1]


def test_window_is_close_to_close_and_pre_stops_before_event():
    rows = [(date(2000, 1, n), r) for n, r in enumerate([.9, .1, -.2, .2, -.99], 1)]
    case = SimpleNamespace(view_start='2000-01-01', view_end='2000-01-04', start='2000-01-03')
    days, levels, losses = window(rows, case, False)
    assert days == [d for d, _ in rows[:4]]
    assert levels == pytest.approx([100, 110, 88, 105.6])
    assert losses == pytest.approx([0, 0, -20, -4])
    assert window(rows, case, True)[0] == days[:2]
    with pytest.raises(ValueError):
        window(rows[:1], case, True)


def test_only_case_summaries_and_raster_figures_are_published():
    js = (ROOT/'web/js/market-figures.js').read_text()
    figures = json.loads(js.split('export const figures = ')[1].strip().removesuffix(';'))
    folder = ROOT/'web/assets/market-figures'
    assert len(figures) == 2 * len(REGIMES) == 24
    assert {p.name for p in folder.iterdir()} == {f['image'] for f in figures.values()}
    for case in REGIMES:
        for mode in ('pre', 'full'):
            key = case.id + '-' + mode
            f = figures[key]
            assert set(f) == {'image','first','last','gain','decline','low','start','end','viewStart','viewEnd'}
            assert (f['start'], f['end']) == (case.start, case.end)
            assert (f['viewStart'], f['viewEnd']) == (case.view_start, case.view_end)
            assert case.view_start <= f['first'] <= f['low'] <= f['last'] <= case.view_end
            assert f['first'] == figures[case.id+'-full']['first']
            assert (f['last'] < case.start) if mode == 'pre' else (f['last'] >= case.end)
            assert -100 < f['decline'] <= min(0, f['gain'])
            png = (folder/f['image']).read_bytes()
            assert f['image'] == f'{key}-{sha256(png).hexdigest()[:12]}.png'
            assert png.startswith(b'\x89PNG\r\n\x1a\n')
            pos, chunks = 8, []
            while pos < len(png):
                chunks.append(png[pos+4:pos+8])
                pos += int.from_bytes(png[pos:pos+4], 'big') + 12
            assert pos == len(png)
            assert chunks[0] == b'IHDR' and chunks[-1] == b'IEND'
            assert set(chunks[1:-1]) == {b'IDAT'}
