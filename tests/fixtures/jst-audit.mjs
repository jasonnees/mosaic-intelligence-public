import {JST_SHA256} from '../../web/js/jst-audit.js';

// Synthetic aggregate metadata for test cases only. These coverage numbers and
// placeholder variable names are not findings and must never be published.
export function jstAuditFixture() {
  const rowCount = 2718;
  return {
    schema: 1, sha256: JST_SHA256, consulted: '2026-12-15', license: 'CC BY-NC-SA 4.0',
    raw_workbook_published: false, country_count: 18, jst_variable_count: 48,
    duplicate_country_year_rows: 0, first_year: 1870, last_year: 2020, distinct_years: 151,
    row_count: rowCount, coverage_by_variable: Array.from({length: 48}, (_, i) => ({
      variable: 'test_variable_' + i,
      observations: i === 0 ? 0 : rowCount,
      coverage_share: i === 0 ? 0 : 1,
    })),
  };
}
