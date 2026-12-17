"""Replay exact notice metadata onto the checked-in static bundle, without a source fetch.

Do not export a data diff or reuse an immutable release address; this command preserves all observations, generation,
feed accounting and unrelated manifest entries. The live exporter independently
attaches the same notice to new releases.
"""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'engine'))
from nyfed_reference_rights import REFERENCE_RATE_IDS, reference_rate_rights, attach_history_reference_rights, history_reference_rights_errors


def encode(payload):
    return json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def add_notices(output):
    output = Path(output)
    manifest_path = output / 'manifest.json'
    manifest = json.loads(manifest_path.read_bytes())
    files = manifest['files']
    for name, expected in files.items():
        relative = PurePosixPath(name)
        path = output / name
        if (relative.is_absolute() or '..' in relative.parts or '\\' in name or path.is_symlink()
                or not path.resolve().is_relative_to(output.resolve()) or not path.is_file()):
            raise ValueError('Invalid manifest path')
        if digest(path.read_bytes()) != expected:
            raise ValueError('Manifest digest mismatch')
    required = {'catalog.json', 'history.json', *[f'series/{sid}.json' for sid in REFERENCE_RATE_IDS]}
    if not required <= files.keys():
        raise ValueError('Missing reference-rate bundle metadata')
    catalog = json.loads((output / 'catalog.json').read_bytes())
    generated = manifest['generated']
    if catalog['generated'] != generated:
        raise ValueError('Catalog generation mismatch')
    history_paths = {f'series/{sid}.json' for sid in REFERENCE_RATE_IDS}
    # Never rewrite an already-addressed generation. The new exporter creates
    # notice-bearing canonical and immutable companion bytes in a NEW release.
    if 'release_id' in manifest or 'release_id' in catalog or any(name.startswith('releases/') for name in files):
        raise ValueError('Refusing to rewrite a release-addressed generation')
    # Unmanifested stale copies must not pass this targeted correction.
    for sid in REFERENCE_RATE_IDS:
        if any(p.relative_to(output).as_posix() not in history_paths for p in output.rglob(sid + '.json')):
            raise ValueError('Unmanifested reference-rate history')
    matched = set()
    for row in catalog['indicators']:
        sid = row['series_id']
        if sid in REFERENCE_RATE_IDS:
            if sid in matched:
                raise ValueError('Duplicate reference-rate row')
            if row.get('source_url') != 'https://fred.stlouisfed.org/series/' + sid:
                raise ValueError('Reference-rate source lineage mismatch')
            row['reference_rate_rights'] = reference_rate_rights(sid)
            matched.add(sid)
    if matched != REFERENCE_RATE_IDS:
        raise ValueError('Missing reference-rate inventory')
    payloads = {'catalog.json': catalog}
    for name in sorted(history_paths):
        payload = json.loads((output / name).read_bytes())
        sid = Path(name).stem
        if payload['series_id'] != sid or payload['generated'] != generated:
            raise ValueError('Reference-rate history mismatch')
        payload['reference_rate_rights'] = reference_rate_rights(sid)
        payloads[name] = payload
    history = attach_history_reference_rights(json.loads((output / 'history.json').read_bytes()))
    if history_reference_rights_errors(history):
        raise ValueError('DFF teaching history annotation failed validation')
    payloads['history.json'] = history
    for name, payload in payloads.items():
        encoded = encode(payload)
        (output / name).write_bytes(encoded)
        files[name] = digest(encoded)
    manifest_path.write_bytes(encode(manifest))
    return len(payloads)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data-dir', type=Path, default=ROOT / 'web/data')
    args = parser.parse_args()
    print(f'Annotated {add_notices(args.data_dir)} published files; no source retrieval.')
