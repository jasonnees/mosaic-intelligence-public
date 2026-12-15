// The expected Release 6 digest is also pinned for the build in
// docs/JST_SOURCE_LOCK.json. A regression test keeps both locks in sync.
export const JST_SHA256 = 'c1bb91fe56ea50d4f27af5c0fc897d481e89ae38ce41eaecab62134c9354981d';

// The audit is aggregate metadata, not the workbook or empirical research.
// Only display verified sample metrics when the expected schema and pinned
// workbook identity are present; a partial/mismatched payload is not evidence.
export function verifiedJstAudit(audit) {
  if (!audit || audit.schema !== 1 || audit.sha256 !== JST_SHA256 ||
      audit.raw_workbook_published !== false || audit.license !== 'CC BY-NC-SA 4.0' ||
      audit.country_count !== 18 || audit.jst_variable_count !== 48 ||
      audit.duplicate_country_year_rows !== 0 || audit.first_year !== 1870 ||
      audit.last_year !== 2020 || audit.distinct_years !== 151 ||
      audit.row_count !== 2718 || typeof audit.consulted !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(audit.consulted)) return null;

  const reviewed = new Date(audit.consulted + 'T00:00:00Z');
  if (!Number.isFinite(reviewed.getTime()) || reviewed.toISOString().slice(0, 10) !== audit.consulted) return null;
  const variables = audit.coverage_by_variable;
  if (!Array.isArray(variables) || variables.length !== audit.jst_variable_count ||
      !variables.every(v => v && typeof v.variable === 'string' && v.variable.trim() &&
        Number.isInteger(v.observations) && v.observations >= 0 && v.observations <= audit.row_count &&
        Number.isFinite(v.coverage_share) && v.coverage_share >= 0 && v.coverage_share <= 1 &&
        Math.abs(v.coverage_share - v.observations / audit.row_count) <= 0.0000005) ||
      new Set(variables.map(v => v.variable)).size !== variables.length) return null;
  return audit;
}
