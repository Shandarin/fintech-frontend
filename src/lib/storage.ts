import { board } from '../features/dashboard/grid';
import type { PersistedState } from '../types';
import { initialState } from '../state/defaultState';
import { GUEST_STOCKS, sanitizeDashboardWidgets } from '../features/dashboard/widgets';

// Presentation preferences are deliberately separate from the retired demo workspace.
// Never rehydrate market data, accounts, permissions, alerts or model outputs from it.
export const STORAGE_KEY = 'fintech.preferences.v2';
const LEGACY_KEY = 'regimelab.workspace.v1';
const DASHBOARD_VERSION = 3;
const SEPARATE_MARKETS = ['benchmarks','realtime-watchlist','monitoring','performance','regime-a-share','regime-bond','regime-commodity','regime-global','documents'] as const;
const WATCHLIST_BELOW_CHART = ['benchmarks','performance','regime-overview','realtime-watchlist','monitoring','documents'] as const;
const V2_DEFAULT = ['monitoring', 'realtime-watchlist', 'intraday', 'benchmarks', 'performance', 'regime', 'documents', 'shortcuts', 'tools'];
const PREVIOUS_DEFAULT_WIDGETS = ['benchmarks', 'performance', 'regime', 'documents', 'shortcuts'];
export function preferenceKey(owner?:string) {
  return owner ? STORAGE_KEY+'.user.'+encodeURIComponent(owner) : STORAGE_KEY;
}
export function readState(owner?:string): PersistedState {
  const base = initialState();
  if(!owner)base.watchlist=Object.keys(GUEST_STOCKS);
  try {
    const personal=localStorage.getItem(preferenceKey(owner));
    const raw = personal ?? localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return base;
    for (const key of ['positiveGreen', 'compact'] as const) {
      if (typeof saved.prefs?.[key] === 'boolean') base.prefs[key] = saved.prefs[key];
    }
    // Versions before dashboardVersion did not render their stored demo widget IDs.
    // Ignore them rather than converting retired demo panels into live market panels.
    if (saved.dashboardVersion === DASHBOARD_VERSION) {
      const oldDefault = !saved.dashboardDock && [SEPARATE_MARKETS,WATCHLIST_BELOW_CHART].some(ids=>
        JSON.stringify(saved.widgets)===JSON.stringify(ids) &&
        (!saved.dashboardGrid || JSON.stringify(saved.dashboardGrid)===JSON.stringify(board([...ids]).cells)));
      const current=oldDefault ? board(sanitizeDashboardWidgets(base.widgets)) : board(sanitizeDashboardWidgets(saved.widgets),saved.dashboardGrid,saved.dashboardDock);
      base.widgets=current.ids;
      base.dashboardDock=current.dock;
      base.dashboardGrid=current.cells;
    } else if ([1, 2].includes(saved.dashboardVersion) && Array.isArray(saved.widgets)) {
      const previous = saved.dashboardVersion === 1 ? PREVIOUS_DEFAULT_WIDGETS : V2_DEFAULT;
      const wasDefault = saved.widgets.length === previous.length &&
        previous.every((id, index) => saved.widgets[index] === id);
      if (!wasDefault) base.widgets = sanitizeDashboardWidgets(saved.widgets);
    }
    if (Array.isArray(saved.benchmarks)) base.benchmarks = [...new Set<string>(saved.benchmarks.filter((id: unknown): id is string => typeof id === 'string' && !!id.trim()))];
    // Old watchlist IDs identify synthetic assets, so only read the new key's entries.
    if (!personal) return base;
    if (Array.isArray(saved.watchlist) && (owner || saved.watchlist.length || saved.guestWatchInitialized)) base.watchlist = [...new Set<string>(saved.watchlist.filter((id: unknown): id is string => typeof id === 'string'))];
    if (Array.isArray(saved.watchGroups)) base.watchGroups = saved.watchGroups.flatMap((g: {name?:unknown; ids?:unknown}) =>
      g && typeof g.name === 'string' && Array.isArray(g.ids) ? [{name:g.name, ids:g.ids.filter(id=>base.watchlist.includes(id))}] : []);
  } catch { /* Unavailable or invalid browser storage must not prevent reading the market. */ }
  return base;
}
export function writeState(state: PersistedState, owner?:string): boolean {
  try {
    localStorage.setItem(preferenceKey(owner), JSON.stringify({ schema: 2, guestWatchInitialized:!owner, dashboardVersion: DASHBOARD_VERSION, prefs: { positiveGreen: state.prefs.positiveGreen, compact: state.prefs.compact }, widgets: state.widgets, dashboardDock:state.dashboardDock, dashboardGrid:state.dashboardGrid, watchlist: state.watchlist, watchGroups: state.watchGroups, benchmarks: state.benchmarks }));
    return true;
  } catch { return false; }
}
