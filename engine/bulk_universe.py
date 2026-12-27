"""Offline, bounded research-universe extractor for a locally staged SEC ZIP.

This is a development prototype, not the public release schema or a downloader.
The reviewed universe is provided by the operator; no index membership claim.
"""
from __future__ import annotations

import argparse
from datetime import date, datetime, timezone
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import struct
import sys
import tempfile
import time
from urllib.parse import urlsplit
from zipfile import BadZipFile, ZIP_DEFLATED, ZIP_STORED, ZipFile

ARCHIVE_SOURCE = 'https://www.sec.gov/Archives/edgar/daily-index/xbrl/companyfacts.zip'
MAX_UNIVERSE_BYTES = 256 * 1024
MAX_COMPANIES = 550
MAX_ARCHIVE_BYTES = 4 * 1024**3
MAX_CENTRAL_BYTES = 64 * 1024**2
MAX_ZIP_ENTRIES = 75_000
MAX_MEMBER_BYTES = 25_000_000
MAX_SELECTED_BYTES = 3 * 1024**3
MAX_COMPRESSION_RATIO = 500
RUN_BUDGET_SECONDS = 180
CHUNK = 1024 * 1024
TICKER = re.compile(r'[A-Z][A-Z0-9.-]{0,14}')


class StageError(ValueError):
    """Input security, integrity, or budget failure. Preserve prior output."""


def iso_day(value):
    if type(value) is not str or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', value):
        raise StageError('Expected ISO calendar date')
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise StageError('Invalid ISO calendar date') from exc


def provenance_url(value):
    if type(value) is not str or len(value) > 2_048 or any(ord(c) < 33 for c in value):
        raise StageError('Unusable provenance URL')
    try:
        p = urlsplit(value)
        if (p.scheme != 'https' or not p.hostname or p.username or p.password
                or p.query or p.fragment or p.port not in (None, 443)):
            raise StageError('Provenance URL must be public HTTPS without credentials, tokens, or fragments')
    except ValueError as exc:
        raise StageError('Invalid provenance URL') from exc
    return value


def unique_json(raw):
    def pairs(values):
        out = {}
        for k, v in values:
            if k in out:
                raise StageError('Duplicate JSON key')
            out[k] = v
        return out

    def invalid_number(_):
        raise StageError('Nonfinite JSON number')

    try:
        return json.loads(raw, object_pairs_hook=pairs, parse_constant=invalid_number)
    except (UnicodeError, ValueError, RecursionError) as exc:
        raise StageError('Invalid JSON input') from exc


def load_universe(path: Path, today: date):
    with path.open('rb') as src:
        raw = src.read(MAX_UNIVERSE_BYTES + 1)
    if len(raw) > MAX_UNIVERSE_BYTES:
        raise StageError('Reviewed universe exceeds byte limit')
    value = unique_json(raw)
    if (type(value) is not dict or set(value) != {'schema', 'as_of', 'provenance', 'companies'}
            or type(value['schema']) is not int or value['schema'] != 1
            or iso_day(value['as_of']) > today):
        raise StageError('Unexpected reviewed universe metadata')
    provenance = value['provenance']
    if (type(provenance) is not dict or set(provenance) != {'name', 'url'}
            or type(provenance['name']) is not str or not 1 <= len(provenance['name'].strip()) <= 200
            or any(ord(c) < 32 for c in provenance['name'])):
        raise StageError('Reviewed universe needs explicit source provenance')
    provenance_url(provenance['url'])
    issuers = value['companies']
    if type(issuers) is not list or not 1 <= len(issuers) <= MAX_COMPANIES:
        raise StageError('Reviewed universe exceeds issuer limit or is empty')
    tickers, ciks = set(), set()
    for row in issuers:
        if (type(row) is not dict or set(row) != {'ticker', 'cik'} or type(row['ticker']) is not str
                or not TICKER.fullmatch(row['ticker']) or type(row['cik']) is not int
                or not 1 <= row['cik'] <= 9_999_999_999):
            raise StageError('Ticker/CIK identity invalid')
        if row['ticker'] in tickers or row['cik'] in ciks:
            raise StageError('Duplicate ticker or CIK; one consolidated issuer per research row')
        tickers.add(row['ticker'])
        ciks.add(row['cik'])
    return value, hashlib.sha256(raw).hexdigest()


def check_budget(deadline, clock):
    if clock() >= deadline:
        raise StageError('Extraction time budget exhausted; prior output unchanged')


def preflight_central_directory(src, size):
    """Bound ZIP central directory before ZipFile materializes member metadata."""
    if not 22 <= size <= MAX_ARCHIVE_BYTES:
        raise StageError('ZIP exceeds compressed archive size limit or is truncated')
    tail_len = min(size, 65_557)  # EOCD record plus maximum comment
    src.seek(size - tail_len)
    tail = src.read(tail_len)
    eocd = None
    pos = len(tail)
    while True:
        pos = tail.rfind(b'PK\x05\x06', 0, pos)
        if pos < 0:
            break
        if tail_len - pos >= 22:
            record = struct.unpack('<4s4H2LH', tail[pos:pos + 22])
            if pos + 22 + record[-1] == tail_len:
                eocd = record
                break
    if eocd is None:
        raise StageError('ZIP end central directory not found')
    _, disk, cd_disk, disk_entries, entries, central_size, central_offset, _ = eocd
    eocd_pos = size - tail_len + pos
    if disk != 0 or cd_disk != 0 or disk_entries != entries:
        raise StageError('Split/multi-disk ZIP unsupported')
    central_limit = eocd_pos
    if entries == 0xFFFF or central_size == 0xFFFFFFFF or central_offset == 0xFFFFFFFF:
        # ZIP64 locator immediately precedes standard EOCD. Read fixed header
        # only; large attacker-provided record sizes are never allocated.
        if eocd_pos < 20:
            raise StageError('Invalid ZIP64 locator')
        src.seek(eocd_pos - 20)
        sig, disk_no, zip64_offset, disks = struct.unpack('<4sLQL', src.read(20))
        if sig != b'PK\x06\x07' or disk_no != 0 or disks != 1 or zip64_offset + 56 > eocd_pos - 20:
            raise StageError('Invalid ZIP64 locator')
        src.seek(zip64_offset)
        record = struct.unpack('<4sQ2H2L4Q', src.read(56))
        sig, record_size, _, _, disk_no, cd_disk, disk_entries, entries, central_size, central_offset = record
        if (sig != b'PK\x06\x06' or record_size < 44 or zip64_offset + record_size + 12 != eocd_pos - 20
                or disk_no != 0 or cd_disk != 0 or disk_entries != entries):
            raise StageError('Invalid ZIP64 central directory')
        central_limit = zip64_offset
    if (not 1 <= entries <= MAX_ZIP_ENTRIES or not 1 <= central_size <= MAX_CENTRAL_BYTES
            or central_offset + central_size > central_limit or central_size < 46 * entries):
        raise StageError('ZIP central directory exceeds metadata limits or has invalid offsets')
    return entries


def member_safe(info):
    name = info.orig_filename
    if name != info.filename:
        raise StageError('Truncated or altered ZIP member name')
    # Never extract to filesystem; still reject path traversal and ambiguous
    # names anywhere in archive (even if not selected by the reviewed list).
    if (not name or len(name) > 256 or '\\' in name or '\x00' in name
            or any(ord(c) < 32 for c in name) or name.startswith('/')
            or any(part in ('', '.', '..') for part in name.rstrip('/').split('/'))
            or ':' in name or PurePosixPath(name).is_absolute()):
        raise StageError('Unsafe ZIP member path')
    mode = (info.external_attr >> 16) & 0xFFFF
    kind = stat.S_IFMT(mode)
    if kind not in (0, stat.S_IFREG, stat.S_IFDIR) or (kind == stat.S_IFDIR and not info.is_dir()):
        raise StageError('ZIP symlink/special member unsupported')
    if info.flag_bits & 1:
        raise StageError('Encrypted ZIP unsupported')


def selected_member_safe(info):
    if (info.is_dir() or info.compress_type not in (ZIP_STORED, ZIP_DEFLATED)
            or not 0 < info.file_size <= MAX_MEMBER_BYTES or info.compress_size <= 0
            or info.file_size > MAX_COMPRESSION_RATIO * info.compress_size):
        raise StageError('Selected ZIP member exceeds expansion limits or uses unsupported format')


def hash_archive(src, deadline, clock):
    src.seek(0)
    h = hashlib.sha256()
    while True:
        check_budget(deadline, clock)
        block = src.read(CHUNK)
        if not block:
            break
        h.update(block)
    return h.hexdigest()


def read_selected(zf, info, deadline, clock):
    chunks, count = [], 0
    # zipfile verifies the CRC after reaching EOF.
    with zf.open(info, 'r') as member:
        while True:
            check_budget(deadline, clock)
            block = member.read(CHUNK)
            if not block:
                break
            count += len(block)
            if count > MAX_MEMBER_BYTES or count > info.file_size:
                raise StageError('Selected member exceeded declared size')
            chunks.append(block)
    if count != info.file_size:
        raise StageError('Selected member size differs from ZIP metadata')
    return b''.join(chunks)


def unavailable(row, source_url, reason):
    return {'ticker': row['ticker'], 'cik': row['cik'], 'name': None,
            'source_url': source_url(row['cik']), 'source_sha256': None,
            'error': reason, 'annual': []}


def file_identity(src):
    s = os.fstat(src.fileno())
    return (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns)


def stage(archive: Path, universe: Path, archive_as_of: date, *, now: datetime,
          parse_company, source_url, clock=time.monotonic):
    if now.tzinfo is None or now.utcoffset() is None:
        raise StageError('A timezone-aware run time is required')
    today = now.astimezone(timezone.utc).date()
    if type(archive_as_of) is not date or archive_as_of > today:
        raise StageError('Archive date cannot be in the future')
    deadline = clock() + RUN_BUDGET_SECONDS
    review, universe_sha = load_universe(universe, today)
    rows, missing = [], []
    with archive.open('rb') as src:
        identity = file_identity(src)
        entry_count = preflight_central_directory(src, identity[2])
        archive_sha = hash_archive(src, deadline, clock)
        check_budget(deadline, clock)
        try:
            with ZipFile(src, 'r') as zf:
                infos = zf.infolist()
                if len(infos) != entry_count:
                    raise StageError('ZIP entry count differs from preflight')
                folded, members = set(), {}
                for info in infos:
                    member_safe(info)
                    folded_name = info.filename.casefold()
                    if folded_name in folded:
                        raise StageError('Duplicate/ambiguous ZIP member name')
                    folded.add(folded_name)
                    members[info.filename] = info
                selected = {}
                total_bytes = 0
                for identity_row in review['companies']:
                    name = f'CIK{identity_row["cik"]:010d}.json'
                    info = members.get(name)
                    if info is None:
                        continue
                    selected_member_safe(info)
                    total_bytes += info.file_size
                    if total_bytes > MAX_SELECTED_BYTES:
                        raise StageError('Selected universe exceeds combined expansion budget')
                    selected[name] = info
                for identity_row in review['companies']:
                    check_budget(deadline, clock)
                    ticker, cik = identity_row['ticker'], identity_row['cik']
                    info = selected.get(f'CIK{cik:010d}.json')
                    if info is None:
                        rows.append(unavailable(identity_row, source_url, 'SEC ZIP member absent.'))
                        missing.append(ticker)
                        continue
                    raw = read_selected(zf, info, deadline, clock)
                    try:
                        # Even a staged source is untrusted. Reject ambiguous
                        # duplicate JSON keys (including CIK) before using the
                        # shared parser's standard JSON load.
                        unique_json(raw)
                        row = parse_company(raw, ticker, cik, archive_as_of)
                        if (row['ticker'] != ticker or row['cik'] != cik or row['source_url'] != source_url(cik)
                                or row['source_sha256'] != hashlib.sha256(raw).hexdigest()):
                            raise ValueError('Parser result identity mismatch')
                        rows.append(row)
                    except (ValueError, KeyError, TypeError, AttributeError, OverflowError, RecursionError):
                        rows.append(unavailable(identity_row, source_url, 'SEC ZIP issuer facts not verified.'))
                        missing.append(ticker)
        except (BadZipFile, RuntimeError, EOFError, struct.error) as exc:
            raise StageError('ZIP integrity/read failure; prior output unchanged') from exc
        if file_identity(src) != identity:
            raise StageError('Archive changed during extraction')
    check_budget(deadline, clock)
    if [(r['ticker'], r['cik']) for r in rows] != [(r['ticker'], r['cik']) for r in review['companies']]:
        raise StageError('Extracted universe identity mismatch')
    usable = sum(bool(r['annual']) and r['annual'][-1]['free_cash_flow'] is not None for r in rows)
    return {'schema': 1, 'generated': now.isoformat(),
            'purpose': 'Reviewed research universe; not verified index membership or point-in-time data.',
            'universe': {'as_of': review['as_of'], 'provenance': review['provenance'],
                         'sha256': universe_sha, 'requested_issuers': len(rows)},
            'archive': {'source': ARCHIVE_SOURCE, 'declared_as_of': archive_as_of.isoformat(),
                        'sha256': archive_sha, 'bytes': identity[2], 'selected_uncompressed_bytes': total_bytes},
            'coverage': {'usable_latest_fcf': usable, 'unavailable_member_or_facts': missing},
            'companies': rows}


def write_atomic(output: Path, result):
    output.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix=f'.{output.name}.', suffix='.tmp', dir=output.parent)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as stream:
            json.dump(result, stream, indent=2, ensure_ascii=False, allow_nan=False)
            stream.write('\n')
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(tmp, output)
    finally:
        # Preserve prior output if serialization failed; remove staged temp.
        if os.path.exists(tmp):
            os.unlink(tmp)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--archive', required=True, type=Path)
    cli.add_argument('--archive-as-of', required=True, help='Operator-declared SEC archive snapshot date (YYYY-MM-DD)')
    cli.add_argument('--universe', required=True, type=Path)
    cli.add_argument('--output', required=True, type=Path)
    cli.add_argument('--engine-dir', type=Path,
                     default=Path(__file__).resolve().parent)
    args = cli.parse_args()
    if args.output.resolve() in {args.archive.resolve(), args.universe.resolve()}:
        cli.error('Output cannot overwrite an input')
    sys.path.insert(0, str(args.engine_dir))
    from company_research import parse_company, source_url
    try:
        result = stage(args.archive, args.universe, iso_day(args.archive_as_of),
                       now=datetime.now(timezone.utc), parse_company=parse_company, source_url=source_url)
        if not result['coverage']['usable_latest_fcf']:
            raise StageError('No issuer FCF verified; refusing to replace prior staged output')
        write_atomic(args.output, result)
    except (StageError, OSError, TypeError, ValueError, struct.error) as exc:
        cli.error(str(exc))
    print(f"Staged {result['coverage']['usable_latest_fcf']}/{result['universe']['requested_issuers']} verified latest cash-flow observations; no production write.")


if __name__ == '__main__':
    main()
