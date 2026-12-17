"""Deterministically remove rights-held observations from a retained static bundle.

This is a local maintenance script, not a source fetch or a deployment. The
normal staged exporter creates these same metadata-only rows going forward.
Never export a patch containing removed data; replay this command instead.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'engine'))
from source_rights import WITHHELD_IDS, withheld_row, withheld_series, unmanifested_held_histories


def sanitize(output):
    output = Path(output)
    manifest_path = output / 'manifest.json'
    manifest = json.loads(manifest_path.read_text())
    catalog = json.loads((output / 'catalog.json').read_text())
    generated = manifest['generated']
    if catalog['generated'] != generated:
        raise ValueError('Catalog generation mismatch')
    files = manifest['files']
    if unmanifested_held_histories(output, files):
        raise ValueError('Unmanifested rights-held history; explicit review required')
    for name, digest in files.items():
        path = output / name
        if not path.resolve().is_relative_to(output.resolve()) or not path.is_file():
            raise ValueError('Invalid manifest path')
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError('Manifest digest mismatch')
    if len(set(i['series_id'] for i in catalog['indicators']) & WITHHELD_IDS) != len(WITHHELD_IDS):
        raise ValueError('Missing required held series')
    new_catalog = {**catalog, 'indicators': [
        withheld_row(i['series_id'], generated) if i['series_id'] in WITHHELD_IDS else i
        for i in catalog['indicators']]}
    payloads = {'catalog.json': new_catalog}
    for name in files:
        sid = Path(name).stem
        if sid in WITHHELD_IDS:
            payloads[name] = withheld_series(sid, generated)
    if not {f'series/{sid}.json' for sid in WITHHELD_IDS} <= set(payloads):
        raise ValueError('Missing canonical held histories')
    for name, payload in payloads.items():
        encoded = json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()
        (output / name).write_bytes(encoded)
        files[name] = hashlib.sha256(encoded).hexdigest()
    manifest['live_feeds'] = sum(i.get('live_ok') is True for i in new_catalog['indicators'])
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, allow_nan=False, separators=(',', ':')))
    return len(payloads)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data-dir', type=Path, default=ROOT / 'web/data')
    args = parser.parse_args()
    print(f'Sanitized {sanitize(args.data_dir)} metadata/history files; no source retrieval.')
