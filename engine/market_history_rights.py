"""Publication policy for the academic daily market history; no retrieval."""
from dataclasses import asdict, fields
from pathlib import Path
import re
import json
import math

from market_history_catalog import REGIMES, Regime, SERIES

MARKER = 'market_history_publication_hold'
POLICY = 1
MARKET_FILE = 'market.csv.gz'
HISTORY_FILES = frozenset({'macro.csv.gz', 'vintages.csv.gz'})
SOURCE_URL = 'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/data_library.html'
SOURCE = {
    'name': 'Kenneth French Data Library · U.S. broad equity total return',
    'url': SOURCE_URL,
    'definition_url': 'https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/Data_Library/f-f_factors.html',
    'publication_rights': 'withheld',
    'reason': 'The source prohibits redistribution of data, including in distributed software. No redistribution permission has been verified.',
}
CASE_IDS = frozenset(r.id for r in REGIMES)
CASE_FIELDS = frozenset(f.name for f in fields(Regime)) | {'variants','archives'}
CASE_METADATA = {r.id: json.loads(json.dumps(asdict(r))) for r in REGIMES}
SOURCE_FIELDS = frozenset({'caution','frequency','method','name','raw_sha256','raw_units','reference_rate_rights','request','retrieved_at','seasonal_adjustment','snapshot_end','snapshot_start','source_title','url'})
RATE_FIELDS = frozenset({'Publisher notice','Publisher source','Publisher terms','Source lineage'})
EVIDENCE_FIELDS = frozenset({'Before reference date','Before reference end','Before stress','Coverage','Indicator','Role','Series','Source','Stress maximum','Stress minimum','Unit'}) | RATE_FIELDS
ARCHIVE_FIELDS = frozenset({'Archive result','Archived value','As of','Indicator','Reference period','Unit','series_id'}) | RATE_FIELDS
DEFINITION_FIELDS = frozenset({'frequency','name','reference_rate_rights','role','transform','unit'})
# Former data-bearing fields must not survive under another key in the teaching
# payload or in its source metadata. Market is permitted solely as an empty
# compatibility list and the exact source link/status object.
DERIVED_FIELDS = frozenset({'return_pct', 'wealth', 'index_100', 'drawdown_pct'})


def marker_valid(obj):
    return isinstance(obj, dict) and type(obj.get(MARKER)) is int and obj[MARKER] == POLICY


def source_manifest_valid(manifest):
    return (marker_valid(manifest) and isinstance(manifest.get('files'), dict)
            and set(manifest) == {MARKER,'schema_version','built_at','snapshot_cutoff','classification','sources','files'}
            and type(manifest['schema_version']) is int and manifest['schema_version'] == 1
            and set(manifest['files']) == HISTORY_FILES
            and all(isinstance(h,str) and re.fullmatch(r'[0-9a-f]{64}',h) for h in manifest['files'].values())
            and isinstance(manifest.get('sources'), dict)
            and set(manifest['sources']) == set(SERIES) | {'market','vintages'}
            and manifest['sources'].get('market') == SOURCE
            and all(isinstance(v,dict) and set(v) <= SOURCE_FIELDS
                    for k,v in manifest['sources'].items() if k != 'market'))


def numeric_or_null(v):
    return v is None or type(v) in (int,float) and math.isfinite(v)


def scalar(v):
    return isinstance(v,str) or numeric_or_null(v)


def publication_valid(history):
    """Independent integrity shape: 12 cases, two empty daily variants per case.

    Exact metadata plus explicit empty arrays; no omission, inferred data,
    legacy fallback, or partial window. Separately approved macro evidence is
    preserved, with its own source metadata and attribution checks.
    """
    if not marker_valid(history) or not source_manifest_valid(history.get('manifest')):
        return False
    if set(history) != {MARKER, 'manifest', 'cases'}:
        return False
    cases = history.get('cases')
    if not isinstance(cases, list) or len(cases) != len(CASE_IDS):
        return False
    try:
        if {c['id'] for c in cases} != CASE_IDS:
            return False
        for case in cases:
            if set(case) != CASE_FIELDS or {k:v for k,v in case.items() if k not in ('variants','archives')} != CASE_METADATA.get(case['id']):
                return False
            if not isinstance(case['archives'],list) or any(not isinstance(r,dict) or not set(r) <= ARCHIVE_FIELDS or any(not scalar(v) for v in r.values()) or r.get('series_id') not in SERIES for r in case['archives']):
                return False
            variants = case['variants']
            if not isinstance(variants, dict) or set(variants) != {'pre', 'full'}:
                return False
            for v in variants.values():
                if not isinstance(v, dict) or set(v) != {'market', 'evidence', 'indicators'} or v['market'] != []:
                    return False
                if not isinstance(v['evidence'],list) or any(not isinstance(r,dict) or not set(r) <= EVIDENCE_FIELDS or any(not scalar(v) for v in r.values()) or r.get('Series') not in SERIES for r in v['evidence']):
                    return False
                if not isinstance(v['indicators'],dict) or set(v['indicators']) != set(case['indicators']):
                    return False
                for item in v['indicators'].values():
                    if (not isinstance(item,dict) or set(item) != {'definition','points'}
                            or not isinstance(item['definition'],dict) or not set(item['definition']) <= DEFINITION_FIELDS
                            or not isinstance(item['points'],list)
                            or any(not isinstance(p,dict) or set(p) != {'date','value'} or not isinstance(p['date'],str) or not numeric_or_null(p['value']) for p in item['points'])):
                        return False
        def no_market_values(node, path=()):
            if isinstance(node, dict):
                for k, v in node.items():
                    if k in DERIVED_FIELDS:
                        return False
                    if k == 'market':
                        if not (path == ('manifest', 'sources') and v == SOURCE or
                                len(path) == 4 and path[0] == 'cases' and path[2] == 'variants'
                                and path[3] in ('pre', 'full') and v == []):
                            return False
                    if not no_market_values(v, (*path, k)):
                        return False
            elif isinstance(node, list):
                return all(no_market_values(v, (*path, i)) for i, v in enumerate(node))
            return True
        return no_market_values(history)
    except (KeyError, TypeError, AttributeError, OverflowError, RecursionError):
        return False


def unmanifested_market_paths(root, files):
    """Path-only diagnostics: old static aliases or a copied daily market archive."""
    root = Path(root)
    return sorted(str(p.relative_to(root)) for p in root.rglob('*')
                  if (p.is_file() or p.is_symlink()) and
                  (p.name == MARKET_FILE or (p.name == 'history.json' and
                   str(p.relative_to(root)) not in files)))
