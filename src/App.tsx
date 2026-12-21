import React, { lazy, Suspense } from 'react';
import { MonitorProvider } from './state/Monitoring';
import { AppProvider, useApp } from './state/AppContext';
import { Shell } from './components/Shell';
import { LoadingStatus } from './components/RequestStatus';
import Overview from './pages/Overview';

const monitoring = lazy(() => import('./pages/Monitoring'));
const pages = {
  overview: Overview, monitoring, alerts: monitoring,
  screener: lazy(() => import('./pages/Screener')),
  heatmap: lazy(() => import('./pages/StockHeatmap')),
  watchlist: lazy(() => import('./pages/Watchlist')),
  data: lazy(() => import('./pages/MarketData')),
  features: lazy(() => import('./pages/Features')),
  regimes: lazy(() => import('./pages/Regimes')),
  quality: lazy(() => import('./pages/Quality')),
  lineage: lazy(() => import('./pages/Lineage')),
  system: lazy(() => import('./pages/System')),
  api: lazy(() => import('./pages/Api')),
  settings: lazy(() => import('./pages/Settings')),
};
function Workspace() {
  const { route, user } = useApp();
  const Page = pages[route];
  // Dispose all previous subscriptions, dialogs and private data before switching accounts.
  return <MonitorProvider key={user ? 'member:' + user.username : 'guest'}>
    <Shell><Suspense fallback={<LoadingStatus/>}><Page/></Suspense></Shell>
  </MonitorProvider>;
}
export default function App() { return <AppProvider><Workspace/></AppProvider>; }
