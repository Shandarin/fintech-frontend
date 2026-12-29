import type { Route } from '../types';

export const ROUTES: Route[] = ['monitoring', 'overview', 'watchlist', 'screener', 'heatmap', 'data', 'regimes', 'alerts', 'quality', 'lineage', 'system', 'api', 'settings'];
export const NAV: { route: Route; name: string; icon: string; group: 'market' | 'tools' }[] = [
  { route: 'overview', name: '市场总览', icon: 'grid', group: 'market' },
  { route: 'watchlist', name: '自选', icon: 'star', group: 'market' },
  { route: 'screener', name: '资产筛选', icon: 'search', group: 'market' },
  { route: 'heatmap', name: '股票热力图', icon: 'grid', group: 'market' },
  { route: 'data', name: '行情', icon: 'chart', group: 'market' },
  { route: 'regimes', name: '市场回放', icon: 'play', group: 'market' },
  { route: 'monitoring', name: '监控中心', icon: 'activity', group: 'tools' },
  { route: 'quality', name: '数据管理', icon: 'database', group: 'tools' },
  { route: 'lineage', name: '数据溯源', icon: 'branch', group: 'tools' },
  { route: 'system', name: '服务状态', icon: 'activity', group: 'tools' },
  { route: 'api', name: 'API 访问', icon: 'code', group: 'tools' },
  { route: 'settings', name: '显示设置', icon: 'settings', group: 'tools' },
];
export const DATA_PAGES = [
  { tab: 'news', title: '资讯研报', icon: 'book', href: '#/data?tab=news' },
  { tab: 'financials', title: '财报分析', icon: 'financials', href: '#/data?tab=financials' },
];
export const MARKET_SHORTCUTS = [
  { title: '历史行情', icon: 'chart', href: '#/data?tab=history', color: 'orange' },
  { title: '宏观指标', icon: 'globe', href: '#/data?tab=macro', color: 'olive' },
  { title: '经济日历', icon: 'calendar', href: '#/data?tab=calendar', color: 'gold' },
  { title: '指标来源', icon: 'database', href: '#/data?tab=sources' },
  ...DATA_PAGES,
];
export const SEARCH_DESTINATIONS = [
  {name:'市场研究',icon:'activity',href:'#/regimes?tab=research'},
  ...NAV.map(item => ({ name: item.name, icon: item.icon, href: `#/${item.route}` })),
  ...MARKET_SHORTCUTS.map(item => ({ name: item.title, icon: item.icon, href: item.href })),
];

export function researchAlias(hash:string) {
  if(!/^#\/?features(?:\?|$)/.test(hash))return;
  const params=new URLSearchParams(hash.split('?')[1]);
  params.set('tab','research');
  return '#/regimes?'+params;
}

export function monitoringAlias(hash:string) {
  if(!/^#\/?alerts(?:\?|$)/.test(hash)) return;
  const query=new URLSearchParams(hash.split('?')[1]);
  if(!query.has('tab')) query.set('tab','events');
  return '#/monitoring?'+query;
}

export function replayHash(hash:string, model:string, session?:string, date?:string) {
  const [path, search] = hash.split('?');
  const query = new URLSearchParams(search);
  for (const key of ['asset','session','date','view','event','feature']) query.delete(key);
  query.set('model',model);
  if (session) query.set('session',session);
  if (date) query.set('date',date);
  return path+'?'+query;
}
