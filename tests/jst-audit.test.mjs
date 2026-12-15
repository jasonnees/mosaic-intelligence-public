import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {JST_SHA256, verifiedJstAudit} from '../web/js/jst-audit.js';
import {jstAuditFixture} from './fixtures/jst-audit.mjs';

test('browser digest matches the release source lock', () => {
  const lock = JSON.parse(readFileSync(new URL('../docs/JST_SOURCE_LOCK.json', import.meta.url)));
  assert.equal(JST_SHA256, lock.sha256);
});

test('pinned aggregate metadata with uneven variable coverage is accepted', () => {
  const audit = jstAuditFixture();
  assert.equal(verifiedJstAudit(audit), audit);
});

test('absent, incomplete, mismatched, or inconsistent audit cannot verify the sample', () => {
  const audit = jstAuditFixture();
  for (const invalid of [
    null, {}, [], {...audit, sha256: '0'.repeat(64)}, {...audit, schema: 2},
    {...audit, duplicate_country_year_rows: undefined}, {...audit, duplicate_country_year_rows: 1},
    {...audit, country_count: 17}, {...audit, jst_variable_count: 47},
    {...audit, first_year: 1871}, {...audit, row_count: 2717},
    {...audit, raw_workbook_published: true}, {...audit, license: 'unknown'},
    {...audit, consulted: '2026-02-30'}, {...audit, consulted: null},
    {...audit, coverage_by_variable: []}, {...audit, coverage_by_variable: {}},
    {...audit, coverage_by_variable: Array(48).fill(audit.coverage_by_variable[0])},
    {...audit, coverage_by_variable: [{...audit.coverage_by_variable[0], coverage_share: 1}, ...audit.coverage_by_variable.slice(1)]},
  ]) assert.equal(verifiedJstAudit(invalid), null);
});
