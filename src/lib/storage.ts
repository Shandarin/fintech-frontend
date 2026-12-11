import type { PersistedState } from '../types';
import { initialState } from '../state/defaultState';
import { sanitizeDashboardWidgets } from '../features/dashboard/widgets';

// Presentation preferences are deliberately separate from the retired demo workspace.
// Never rehydrate market data, accounts, permissions, alerts or model outputs from it.
export const STORAGE_KEY = 'fintech.preferences.v2';
const LEGACY_KEY = 'regimelab.workspace.v1';
const DASHBOARD_VERSION = 2;
const PREVIOUS_DEFAULT_WIDGETS = ['benchmarks', 'performance', 'regime', 'documents', 'shortcuts'];
export function readState(): PersistedState {
  const base = initialState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return base;
    for (const key of ['positiveGreen', 'compact'] as const) {
      if (typeof saved.prefs?.[key] === 'boolean') base.prefs[key] = saved.prefs[key];
    }
    // Versions before dashboardVersion did not render their stored demo widget IDs.
    // Ignore them rather than converting retired demo panels into live market panels.
    if (saved.dashboardVersion === DASHBOARD_VERSION) {
      base.widgets = sanitizeDashboardWidgets(saved.widgets);
    } else if (saved.dashboardVersion === 1 && Array.isArray(saved.widgets)) {
      // Version 1 saved the default layout even if the user never edited it.
      const wasDefault = saved.widgets.length === PREVIOUS_DEFAULT_WIDGETS.length &&
        PREVIOUS_DEFAULT_WIDGETS.every((id, index) => saved.widgets[index] === id);
      if (!wasDefault) base.widgets = sanitizeDashboardWidgets(saved.widgets);
    }
    if (Array.isArray(saved.benchmarks)) base.benchmarks = [...new Set<string>(saved.benchmarks.filter((id: unknown): id is string => typeof id === 'string' && !!id.trim()))];
    // Old watchlist IDs identify synthetic assets, so only read the new key's entries.
    if (localStorage.getItem(STORAGE_KEY) && Array.isArray(saved.watchlist)) base.watchlist = [...new Set<string>(saved.watchlist.filter((id: unknown): id is string => typeof id === 'string'))];
    if (Array.isArray(saved.watchGroups)) base.watchGroups = saved.watchGroups.flatMap((g: {name?:unknown; ids?:unknown}) =>
      g && typeof g.name === 'string' && Array.isArray(g.ids) ? [{name:g.name, ids:g.ids.filter(id=>base.watchlist.includes(id))}] : []);
  } catch { /* Unavailable or invalid browser storage must not prevent reading the market. */ }
  return base;
}
export function writeState(state: PersistedState): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ schema: 2, dashboardVersion: DASHBOARD_VERSION, prefs: { positiveGreen: state.prefs.positiveGreen, compact: state.prefs.compact }, widgets: state.widgets, watchlist: state.watchlist, watchGroups: state.watchGroups, benchmarks: state.benchmarks }));
    return true;
  } catch { return false; }
}
