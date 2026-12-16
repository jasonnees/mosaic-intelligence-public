// URL state is intentionally limited to public research navigation. Personal
// portfolio inputs remain in the browser and must never be serialized here.
const allowedYears = new Set(['0', '1', '2', '5', '10', '20']);
const historyYears = raw => raw != null && allowedYears.has(String(raw)) ? Number(raw) : null;

export function readRoute(query, views, aliases, {inheritedYears = null, inheritedRegime = 'gfc'} = {}) {
  const params = new URLSearchParams(query);
  const requestedView = params.get('view') || 'overview';
  const mappedView = Object.hasOwn(aliases, requestedView) ? aliases[requestedView] : requestedView;
  const view = Object.hasOwn(views, mappedView) ? mappedView : 'overview';
  const customYears = params.has('years') ? historyYears(params.get('years')) : historyYears(inheritedYears);
  return {
    view,
    series: params.get('series') || null,
    years: customYears ?? (view === 'cpi' ? 20 : 5),
    yearsCustomized: customYears !== null,
    regime: params.get('regime') || inheritedRegime || 'gfc',
  };
}

export function routeSearch(route) {
  const params = new URLSearchParams({view: route.view});
  if (route.series) params.set('series', route.series);
  if (route.yearsCustomized && historyYears(route.years) !== null) params.set('years', String(route.years));
  if (route.view === 'history' && route.regime) params.set('regime', route.regime);
  return '?' + params.toString();
}

export function isPlainLinkClick(event) {
  return event.button === 0 && !event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
