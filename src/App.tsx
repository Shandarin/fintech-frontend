import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
  return <Session key={user ? 'member:' + user.username : 'guest'}><Page/></Session>;
}
function Session({children}:{children:React.ReactNode}) {
  const [client]=React.useState(()=>new QueryClient({defaultOptions:{queries:{
    retry:1, refetchOnWindowFocus:false, gcTime:5*60_000,
  }}}));
  // Dispose all previous subscriptions, dialogs and private data before switching accounts.
  return <QueryClientProvider client={client}><MonitorProvider>
    <Shell><Suspense fallback={<LoadingStatus/>}>{children}</Suspense></Shell>
  </MonitorProvider></QueryClientProvider>;
}
export default function App() { return <AppProvider><Workspace/></AppProvider>; }
