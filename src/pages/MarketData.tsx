import React, { useEffect, useState } from 'react';
import { PageHead, Tabs } from '../components/ui';
import HistoricalQuotes from './HistoricalQuotes';
import EconomicCalendar from './EconomicCalendar';
import { Documents } from '../features/documents/Documents';
import { Indicators } from '../features/indicators/Indicators';
import { FinancialReports } from '../features/financials/FinancialReports';

import { DATA_PAGES } from '../config/navigation';

const quotes = [
  { id: 'history', label: '历史行情' },
  { id: 'macro', label: '宏观指标' },
  { id: 'calendar', label: '经济日历' },
  { id: 'sources', label: '指标来源' },
];

function selectedSection() {
  const value = new URLSearchParams(location.hash.split('?')[1] || '').get('tab');
  return value || 'history';
}

export default function MarketData(): React.ReactElement {
  const [tab, setTab] = useState(selectedSection);

  useEffect(() => {
    const sync = () => setTab(selectedSection());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  function changeSection(next: string) {
    setTab(next);
    const query = new URLSearchParams(location.hash.split('?')[1] || '');
    query.set('tab', next);
    location.hash = `/data?${query}`;
  }

  const standalone = DATA_PAGES.find(page => page.tab === tab);
  const quote = quotes.find(item => item.id === tab) ?? quotes[0];
  return <div className="market-page">
    <header className="market-workspace-head">
      <PageHead title={standalone?.title ?? '行情'} />
      {!standalone && <Tabs items={quotes} value={quote.id} onChange={changeSection} />}
    </header>
    <div className="market-section">
      {standalone ? (tab === 'news' ? <Documents /> : <FinancialReports />)
        : <div role="tabpanel" aria-label={quote.label}>
          {quote.id === 'calendar' ? <EconomicCalendar /> : quote.id === 'history' ? <HistoricalQuotes /> : <Indicators view={quote.id === 'sources' ? 'sources' : 'series'} />}
        </div>}
    </div>
  </div>;
}
