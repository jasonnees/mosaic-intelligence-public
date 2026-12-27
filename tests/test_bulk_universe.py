from copy import deepcopy
from datetime import date, datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import stat
import struct
import sys
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

import pytest

import bulk_universe as bulk

from company_research import parse_company, source_url


NOW = datetime(2026, 12, 27, 1, 0, tzinfo=timezone.utc)
AS_OF = date(2026, 12, 26)


def company(cik, cfo=200, capex=60):
    facts = {}
    for tag, val in (
            ('NetCashProvidedByUsedInOperatingActivities', cfo),
            ('PaymentsToAcquirePropertyPlantAndEquipment', capex)):
        facts[tag] = {'units': {'USD': [{'start': '2025-01-01', 'end': '2025-12-31',
                                      'filed': '2026-02-01', 'form': '10-K', 'val': val,
                                      'accn': f'{cik:010d}-26-000001'}]}}
    return json.dumps({'cik': cik, 'entityName': f'Synthetic issuer {cik}',
                       'facts': {'us-gaap': facts}}).encode()


def reviewed():
    return {'schema': 1, 'as_of': '2026-12-26',
            'provenance': {'name': 'Illustrative operator-reviewed list',
                           'url': 'https://example.com/research/universe'},
            'companies': [{'ticker': 'AAA', 'cik': 100},
                          {'ticker': 'BBB', 'cik': 200},
                          {'ticker': 'CCC.A', 'cik': 300}]}


def setup(tmp_path, members=None, universe=None, compressed=ZIP_DEFLATED):
    members = ([(f'CIK{100:010d}.json', company(100)),
                (f'CIK{200:010d}.json', company(200, cfo=-10))] if members is None else members)
    archive = tmp_path / 'sample.zip'
    with ZipFile(archive, 'w', compression=compressed) as zf:
        for name, value in members:
            zf.writestr(name, value)
    universe_path = tmp_path / 'reviewed.json'
    universe_path.write_text(json.dumps(reviewed() if universe is None else universe))
    return archive, universe_path


def stage(archive, universe, **kwargs):
    return bulk.stage(archive, universe, AS_OF, now=NOW,
                      parse_company=parse_company, source_url=source_url, **kwargs)


def test_good_archive_enforces_exact_issuer_members_and_provenance(tmp_path):
    archive, universe = setup(tmp_path)
    result = stage(archive, universe)
    assert result['archive']['source'] == bulk.ARCHIVE_SOURCE
    assert result['archive']['declared_as_of'] == AS_OF.isoformat()
    assert result['archive']['sha256'] == hashlib.sha256(archive.read_bytes()).hexdigest()
    assert result['universe']['sha256'] == hashlib.sha256(universe.read_bytes()).hexdigest()
    assert result['universe']['requested_issuers'] == 3
    assert result['companies'][0]['annual'][-1]['free_cash_flow'] == 140
    assert result['companies'][1]['annual'][-1]['free_cash_flow'] == -70
    assert result['companies'][2]['error'] == 'SEC ZIP member absent.'
    assert result['coverage'] == {'usable_latest_fcf': 2, 'unavailable_member_or_facts': ['CCC.A']}
    assert 'not verified index membership' in result['purpose']
    target = tmp_path / 'output' / 'staged.json'
    bulk.write_atomic(target, result)
    assert json.loads(target.read_text()) == result


def test_wrong_cik_in_exact_member_not_reassigned(tmp_path):
    archive, universe = setup(tmp_path, [(f'CIK{100:010d}.json', company(200))])
    result = stage(archive, universe)
    first = result['companies'][0]
    assert first['ticker'] == 'AAA' and first['cik'] == 100
    assert first['annual'] == [] and first['source_sha256'] is None
    assert first['error'] == 'SEC ZIP issuer facts not verified.'
    assert result['coverage']['usable_latest_fcf'] == 0


def test_duplicate_cik_keys_within_member_withheld(tmp_path):
    raw = company(100).replace(b'"cik": 100', b'"cik": 200, "cik": 100')
    archive, universe = setup(tmp_path, [(f'CIK{100:010d}.json', raw)])
    assert stage(archive, universe)['companies'][0]['error'] == 'SEC ZIP issuer facts not verified.'


@pytest.mark.parametrize('modify', [
    lambda r: r.update(as_of='2026-12-28'),
    lambda r: r.update(schema=True),
    lambda r: r['companies'][0].update(cik=True),
    lambda r: r['companies'][0].update(ticker='../AAA'),
    lambda r: r['companies'][0].update(ticker='BBB'),
    lambda r: r['companies'][0].update(cik=200),
    lambda r: r['provenance'].update(url='http://example.com/'),
    lambda r: r['provenance'].update(url='https://name:secret@example.com/'),
    lambda r: r['provenance'].update(url='https://example.com/?token=private'),
    lambda r: r['companies'].clear(),
])
def test_malformed_or_unreviewable_universe_rejected(tmp_path, modify):
    data = reviewed()
    modify(data)
    archive, universe = setup(tmp_path, universe=data)
    with pytest.raises(bulk.StageError):
        stage(archive, universe)


@pytest.mark.parametrize('unsafe', ['../bad.json', '/tmp/file.json', 'a/../x.json', 'a\\bad.json', 'C:/test.json'])
def test_archive_path_traversal_rejected_even_when_not_selected(tmp_path, unsafe):
    archive, universe = setup(tmp_path, [(f'CIK{100:010d}.json', company(100)), (unsafe, b'malicious')])
    with pytest.raises(bulk.StageError, match='Unsafe ZIP member path'):
        stage(archive, universe)


def test_symlink_rejected(tmp_path):
    symlink = ZipInfo('unexpected-link')
    symlink.create_system = 3
    symlink.external_attr = (stat.S_IFLNK | 0o777) << 16
    archive, universe = setup(tmp_path, [(f'CIK{100:010d}.json', company(100)), (symlink, b'../target')])
    with pytest.raises(bulk.StageError, match='symlink'):
        stage(archive, universe)


def test_duplicate_case_insensitive_member_rejected(tmp_path):
    archive, universe = setup(tmp_path, [(f'CIK{100:010d}.json', company(100)),
                                         (f'cik{100:010d}.json', company(100))])
    with pytest.raises(bulk.StageError, match='Duplicate/ambiguous'):
        stage(archive, universe)


def test_archive_metadata_preflight_caps_central_directory_before_zipfile(tmp_path):
    archive, universe = setup(tmp_path)
    raw = bytearray(archive.read_bytes())
    offset = raw.rfind(b'PK\x05\x06')
    struct.pack_into('<L', raw, offset + 12, bulk.MAX_CENTRAL_BYTES + 1)
    archive.write_bytes(raw)
    with pytest.raises(bulk.StageError, match='central directory'):
        stage(archive, universe)


def test_truncated_zip_rejected(tmp_path):
    archive, universe = setup(tmp_path)
    archive.write_bytes(archive.read_bytes()[:-5])
    with pytest.raises(bulk.StageError, match='central directory'):
        stage(archive, universe)


def test_selected_crc_failure_aborts_stage_not_prior_output(tmp_path):
    archive, universe = setup(tmp_path, compressed=ZIP_STORED)
    raw = bytearray(archive.read_bytes())
    old = company(100)
    at = raw.find(old)
    assert at > 0
    raw[at + 15] ^= 1
    archive.write_bytes(raw)
    target = tmp_path / 'prior.json'
    target.write_text('{"verified":"prior"}')
    with pytest.raises(bulk.StageError, match='ZIP integrity'):
        bulk.write_atomic(target, stage(archive, universe))
    assert target.read_text() == '{"verified":"prior"}'


def test_selected_member_and_total_expansion_bounds(tmp_path, monkeypatch):
    archive, universe = setup(tmp_path)
    monkeypatch.setattr(bulk, 'MAX_MEMBER_BYTES', 10)
    with pytest.raises(bulk.StageError, match='Selected ZIP member'):
        stage(archive, universe)
    monkeypatch.setattr(bulk, 'MAX_MEMBER_BYTES', 1_000_000)
    monkeypatch.setattr(bulk, 'MAX_SELECTED_BYTES', len(company(100)) + 5)
    with pytest.raises(bulk.StageError, match='combined expansion'):
        stage(archive, universe)


def test_compression_ratio_limit(tmp_path, monkeypatch):
    archive, universe = setup(tmp_path, [(f'CIK{100:010d}.json', b'x' * 1_000_000)])
    monkeypatch.setattr(bulk, 'MAX_COMPRESSION_RATIO', 20)
    with pytest.raises(bulk.StageError, match='Selected ZIP member'):
        stage(archive, universe)


def test_timeout_aborts_atomically(tmp_path):
    archive, universe = setup(tmp_path)
    values = iter((0, bulk.RUN_BUDGET_SECONDS + 1))
    with pytest.raises(bulk.StageError, match='time budget'):
        stage(archive, universe, clock=lambda: next(values))


def test_atomic_output_serialization_failure_preserves_previous_file(tmp_path):
    target = tmp_path / 'output.json'
    target.write_text('{"verified":"prior"}')
    with pytest.raises(ValueError):
        bulk.write_atomic(target, {'bad': float('nan')})
    assert target.read_text() == '{"verified":"prior"}'
    assert list(tmp_path.iterdir()) == [target]


def test_archive_future_declared_date_rejected(tmp_path):
    archive, universe = setup(tmp_path)
    with pytest.raises(bulk.StageError, match='future'):
        bulk.stage(archive, universe, date(2026, 12, 28), now=NOW,
                   parse_company=parse_company, source_url=source_url)


def test_archive_cutoff_not_run_day_used_for_restatement_selection(tmp_path):
    raw = json.loads(company(100))
    f = raw['facts']['us-gaap']['NetCashProvidedByUsedInOperatingActivities']['units']['USD'][0]
    future = deepcopy(f)
    future['filed'] = '2026-12-27'  # later than declared archive snapshot
    future['accn'] = f'{100:010d}-26-000003'
    future['val'] = 999
    raw['facts']['us-gaap']['NetCashProvidedByUsedInOperatingActivities']['units']['USD'].append(future)
    archive, universe = setup(tmp_path, [(f'CIK{100:010d}.json', json.dumps(raw))])
    assert stage(archive, universe)['companies'][0]['annual'][-1]['free_cash_flow'] == 140


def test_zip64_central_directory_supported(tmp_path, monkeypatch):
    # Force ZIP64 on small synthetic inputs; no huge file needed.
    import zipfile
    archive = tmp_path / 'zip64.zip'
    universe = tmp_path / 'reviewed.json'
    universe.write_text(json.dumps(reviewed()))
    with monkeypatch.context() as patch:
        patch.setattr(zipfile, 'ZIP64_LIMIT', 100)
        with ZipFile(archive, 'w', compression=ZIP_STORED, allowZip64=True) as zf:
            zf.writestr(f'CIK{100:010d}.json', company(100))
    assert b'PK\x06\x06' in archive.read_bytes()
    assert stage(archive, universe)['coverage']['usable_latest_fcf'] == 1


def test_500_synthetic_reviewed_issuers_not_index_claim(tmp_path):
    n = 500
    review = reviewed()
    review['companies'] = [{'ticker': f'C{i:03}', 'cik': i} for i in range(1, n + 1)]
    archive, universe = setup(tmp_path,
                              [(f'CIK{i:010d}.json', company(i)) for i in range(1, n + 1)],
                              universe=review)
    result = stage(archive, universe)
    assert result['coverage']['usable_latest_fcf'] == n
    assert len(result['companies']) == n
    assert 'not verified index membership' in result['purpose']
