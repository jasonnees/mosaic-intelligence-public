"""Deterministically hold daily French market data in existing static snapshots.

No source retrieval, no history rewrite, no reverse patch containing removed data.
Validate existing manifests and exact file coverage before making any write.
"""
import argparse
from dataclasses import asdict
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'engine'))
from market_history_catalog import REGIMES
from market_history_rights import (MARKER, POLICY, MARKET_FILE, HISTORY_FILES,
                                  SOURCE, publication_valid, source_manifest_valid,
                                  unmanifested_market_paths)
from nyfed_reference_rights import history_reference_rights_errors


def encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()


def read_verified(root, manifest, expected=None):
    files = manifest['files']
    if expected is not None and set(files) != expected:
        raise ValueError('Unexpected historical snapshot file inventory')
    for name, digest in files.items():
        path = root / name
        if not path.resolve().is_relative_to(root.resolve()) or not path.is_file() or path.is_symlink():
            raise ValueError('Invalid manifest path')
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError('Manifest digest mismatch')


def sanitize(engine_dir, public_dir):
    engine_dir, public_dir = Path(engine_dir), Path(public_dir)
    source_path, manifest_path = engine_dir / 'manifest.json', public_dir / 'manifest.json'
    source = json.loads(source_path.read_text())
    manifest = json.loads(manifest_path.read_text())
    expected_source = HISTORY_FILES if source_manifest_valid(source) else HISTORY_FILES | {MARKET_FILE}
    read_verified(engine_dir, source, expected_source)
    if {p.name for p in engine_dir.iterdir()} != expected_source | {'manifest.json'}:
        raise ValueError('Unexpected historical source file or alias')
    if 'release_id' in manifest or any(name.startswith('releases/') for name in manifest['files']):
        raise ValueError('Release-addressed publication must be regenerated, not sanitized in place')
    read_verified(public_dir, manifest)
    if unmanifested_market_paths(public_dir, manifest['files']):
        raise ValueError('Unmanifested daily market history alias')
    if {name for name in manifest['files'] if Path(name).name in ('history.json', MARKET_FILE)} != {'history.json'}:
        raise ValueError('Unexpected published daily market history alias')
    history = json.loads((public_dir / 'history.json').read_text())
    catalog = json.loads((public_dir / 'catalog.json').read_text())
    if 'release_id' in catalog or catalog['generated'] != manifest['generated']:
        raise ValueError('Catalog generation mismatch')
    if history_reference_rights_errors(history):
        raise ValueError('Existing historical reference-rate attribution not verified')
    # The public historical source manifest contains the required extra NY Fed
    # DFF notice. Preserve it and all non-market source metadata byte-equivalently.
    for source_manifest in (source, history['manifest']):
        if set(source_manifest['files']) != expected_source or any(
                source_manifest['files'][name] != source['files'][name] for name in expected_source):
            raise ValueError('Historical snapshot file digest mismatch')
    if {case['id'] for case in history['cases']} != {r.id for r in REGIMES} or len(history['cases']) != len(REGIMES):
        raise ValueError('Unexpected teaching cases')
    for case in history['cases']:
        if set(case['variants']) != {'pre', 'full'}:
            raise ValueError('Unexpected teaching variants')
        for variant in case['variants'].values():
            if set(variant) != {'market','evidence','indicators'} or not isinstance(variant['market'], list):
                raise ValueError('Unexpected teaching payload')
    for source_manifest in (source, history['manifest']):
        source_manifest['files'].pop(MARKET_FILE, None)
        source_manifest['sources']['market'] = dict(SOURCE)
        source_manifest[MARKER] = POLICY
    metadata = {r.id: json.loads(encode(asdict(r))) for r in REGIMES}
    for case in history['cases']:
        case.update(metadata[case['id']])
        for variant in case['variants'].values():
            variant['market'] = []
    history[MARKER] = catalog[MARKER] = manifest[MARKER] = POLICY
    if not publication_valid(history) or history_reference_rights_errors(history) or not source_manifest_valid(source):
        raise ValueError('Publication hold not verified')
    changed = {'history.json': encode(history), 'catalog.json': encode(catalog)}
    for name, raw in changed.items():
        manifest['files'][name] = hashlib.sha256(raw).hexdigest()
    # Only now alter the reviewed paths. Re-running is deterministic/idempotent.
    if source_path.is_symlink() or manifest_path.is_symlink():
        raise ValueError('Unexpected manifest symlink')
    source_path.write_bytes(encode(source))
    if MARKET_FILE in expected_source:
        (engine_dir / MARKET_FILE).unlink()
    for name, raw in changed.items():
        (public_dir / name).write_bytes(raw)
    manifest_path.write_bytes(encode(manifest))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--engine-dir', type=Path, default=ROOT / 'engine/data/market_history')
    parser.add_argument('--data-dir', type=Path, default=ROOT / 'web/data')
    args = parser.parse_args()
    sanitize(args.engine_dir, args.data_dir)
    print('Historical market publication hold applied; no source retrieval.')
