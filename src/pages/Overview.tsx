import { useQuery } from '@tanstack/react-query';
import { Menu } from '@base-ui/react/menu';
import { LoginButton } from '../components/AccountPanel';
import { board } from '../features/dashboard/grid';
import { useBoard, WidgetPicker } from '../features/dashboard/BoardEditor';
import { Input } from '../components/ui/input';
import {MonitorWidget,MonitorWidgetActions,useMonitoring} from '../state/Monitoring';
import React, { useEffect, useMemo, useState } from 'react';
import { Button, Field, IconButton, Info, Modal, PageHead, Tabs } from '../components/ui';
import { Sparkline, TimeChart, CHART_COLORS } from '../components/charts';
import { Icon } from '../components/Icon';
import { downloadFile } from '../lib/files';
import { pages } from '../services/pagedApi';
import { REGIME_WIDGET_ASSETS, historyRows, loadReplays } from '../features/replay/heatmap';
import { regimeName, regimeProbability, regimeExplanation, riskWatchStatus, regimeCard, todayFrom, type ReplayHistory, type TodayPrediction } from '../features/replay/model';
import { isFiniteNumber } from '../lib/validation';
import { requestJson } from '../services/httpClient';
import { DocDetail } from '../features/documents/Documents';
import { numberZh, percent, signedPercent } from '../lib/format';
import { OVERVIEW_DOCUMENT_TYPE_LABELS } from '../features/documents/model';
import { hasQuoteValue, normaliseQuoteRows } from '../features/market/quotes';
import { MARKET_SHORTCUTS } from '../config/navigation';
import { useApp } from '../state/AppContext';
import { useRealtimeMarket } from '../state/useRealtimeMarket';
import { RealtimeWatchlist, IntradayWidget, AddWatchlist } from '../components/RealtimeWidgets';
import Layouts from '../features/dashboard/LayoutsPanel';
import { ChartHeight, DashboardWidget } from '../features/dashboard/DashboardWidget';
import { addDashboardWidget, DASHBOARD_WIDGETS, DEFAULT_DASHBOARD_WIDGETS, removeDashboardWidget, type DashboardWidgetId } from '../features/dashboard/widgets';

import { DEFAULT_BENCHMARKS, benchmarkSpan, closeReturn } from '../features/dashboard/widgets';
import { useLatestQuotes } from '../features/market/useLatestQuotes';
import { useCatalog, useNewsCodes } from '../features/market/queries';
type Price = { business_date: string; value: string; daily_return: number | null };
const priceSources = new Map([['intraday', '分时行情'], ['daily_close', '日线收盘'], ['yield_curve', '收益率曲线']]);
type Document = { record_id: string; title: string; business_date: string; date_known: number; metric: string };
const validPrice = (row: Price) => row && typeof row.business_date === 'string' && hasQuoteValue(row);
const REGIME_WIDGET_IDS = Object.keys(REGIME_WIDGET_ASSETS);
const REGIME_BULL_COLOR = '#22c55e';
const REGIME_NEUTRAL_COLOR = '#eab308';
const REGIME_BEAR_COLOR = '#ef4444';
const REGIME_TIMELINE_DAYS = 60;
const DockBoard=React.lazy(()=>import('../features/dashboard/DockBoard'));

function stateTone(name: string): 'bull' | 'bear' | 'neutral' {
  const label = regimeName(name);
  return label === '牛市' ? 'bull' : label === '熊市' ? 'bear' : 'neutral';
}

const guestStocks = new Map([
  ['SH600519','贵州茅台'],['SH600036','招商银行'],['SZ300750','宁德时代'],['SZ002594','比亚迪'],
  ['SH601318','中国平安'],['SZ000333','美的集团'],['SH600900','长江电力'],['SH601398','工商银行'],
  ['SZ000858','五粮液'],['SH600030','中信证券'],
]);
const monitorIds=['沪深300','恒生指数','标普500','COMEX黄金期货','美元兑离岸人民币'];

function GuestStocks(){
  const {data,error,refetch}=useNewsCodes();
  if(error)return <Button onClick={()=>void refetch()}>重新加载股票目录</Button>;
  if(!data)return <p className="board-preview" role="status">正在读取股票目录…</p>;
  const available=new Set(data);
  const codes=[...new Set([...guestStocks.keys(),...data].filter(code=>available.has(code) && /^(SH(60[0135]|68[89])|SZ(00[0123]|30[01]))\d{3}$/.test(code)))].slice(0,10);
  return <div className="guest-stocks">{codes.map(code=>
    <a key={code} href={'#/data?tab=news&view=stock&code='+code}>
      <strong>{guestStocks.get(code)??code.slice(2)}</strong><small>{code}</small>
    </a>)}</div>;
}

function DashboardMonitor(){
  const {user}=useApp();
  const {page,error}=useMonitoring();
  const personal=user?.permissions.includes('monitoring:read');
  if(personal && (error || page?.items.length))return <MonitorWidget/>;
  return <SavedCloses ids={monitorIds}/>;
}

function SavedCloses({ids}:{ids:string[]}) {
  const {data:catalog,isError,refetch}=useCatalog();
  const assets=catalog?.filter(a=>ids.includes(a.id))??[];
  const {data,retry}=useLatestQuotes(assets);
  if(isError)return <Button onClick={()=>void refetch()}>重新加载行情目录</Button>;
  return <div className="guest-market">{ids.map(id=>{
    const q=data?.quotes.get(id);
    return <a key={id} href={'#/data?tab=history&asset='+encodeURIComponent(id)}>
      <span>{id}<time>{q?.business_date}</time></span>
      <strong>{q?.value==null?'—':numberZh(q.value)}</strong>
      <b className={!q?.daily_return?'':q.daily_return>0?'positive':'negative'}>{q?.daily_return==null?'—':signedPercent(q.daily_return)}</b>
    </a>;
  })}{!!data?.failures.length && <Button onClick={retry}>重试失败的报价</Button>}</div>;
}

export default function Overview(): React.ReactElement {
  const { state, update, notify,user } = useApp();
  const benchmarks = state.benchmarks;
  const [benchmarkEditor, setBenchmarkEditor] = useState(false);
  const {data:assets,isError:catalogError,isLoading:catalogLoading,refetch:retryCatalog}=useCatalog(benchmarkEditor);
  const catalog=assets?.filter(row=>row.metric==='close').map(row=>row.id)??[];
  const [query, setQuery] = useState('');
  const grid=useBoard();
  const [beforeAdd,setBeforeAdd]=useState<typeof grid.current>();
  const {editing}=grid;
  const widgets=grid.current.ids;
  const performanceEnabled=widgets.includes('performance');
  const guestCards=widgets.includes('index-returns');
  const quoteNames = useMemo(() => [...new Set([...benchmarks, ...(performanceEnabled || guestCards ? DEFAULT_BENCHMARKS : [])])], [benchmarks, performanceEnabled, guestCards]);
  const toggleBenchmark = (name: string) => update(s => ({ ...s, benchmarks: s.benchmarks.includes(name) ? s.benchmarks.filter(id => id !== name) : [...s.benchmarks, name] }));
  const hasMarket=!!user?.permissions.includes('market:read');
  const market=useRealtimeMarket(hasMarket && (widgets.includes('realtime-watchlist') || widgets.includes('intraday')),widgets.includes('intraday'));
  const savedCloses=!hasMarket?state.watchlist:state.watchlist.filter(id=>!market.watch.includes(id));
  const [resetOpen, setResetOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  const [quotes, setQuotes] = useState<Record<string, Price[]>>({});
  const [historyByAsset, setHistoryByAsset] = useState<Record<string, ReplayHistory>>({});
  const [todayByAsset, setTodayByAsset] = useState<Record<string, TodayPrediction>>({});
  const [documents, setDocuments] = useState<Document[]>([]);
  const [showLatest, setShowLatest] = useState(false);
  const [baseErrors, setBaseErrors] = useState<string[]>([]);
  const [liveErrors, setLiveErrors] = useState<string[]>([]);
  const [loadingLatest, setLoadingLatest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedDocument, setSelectedDocument] = useState('');
  const [period,setPeriod]=useState<number | {from:string;to:string}>(90);
  const [rangeOpen,setRangeOpen]=useState(false);
  const custom=typeof period==='number'?null:period;
  const historyRange=useQuery({
    queryKey:['market','performance',custom],
    enabled:performanceEnabled && !!custom,
    queryFn:async ({signal})=>Object.fromEntries(await Promise.all(DEFAULT_BENCHMARKS.map(async name=>{
      const rows=await pages<Price>('market-api/v1/market/daily-return',signal,{asset_id:name,dataset:'main',...custom});
      return [name,normaliseQuoteRows(rows.filter(validPrice)) as Price[]] as const;
    }))),
  });
  const wantQuotes = guestCards || widgets.includes('benchmarks') || widgets.includes('performance');
  const [selectedMarket,setSelectedMarket]=useState('regime-a-share');
  const grouped=widgets.includes('regime-overview');
  const regimeKey = REGIME_WIDGET_IDS.filter(id => grouped || widgets.includes(id as DashboardWidgetId)).join(',');
  const activeRegimeWidgets = useMemo(() => regimeKey ? regimeKey.split(',') : [], [regimeKey]);
  const wantHistory = activeRegimeWidgets.length > 0;
  const wantDocuments = widgets.includes('documents');
  const wantAshareToday = activeRegimeWidgets.includes('regime-a-share');
  const wantBondToday = activeRegimeWidgets.includes('regime-bond');

  const removeWidget = (id:DashboardWidgetId)=>grid.change(board(removeDashboardWidget(widgets,id),grid.current.cells,grid.current.dock));

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setQuotes({}); setHistoryByAsset({}); setDocuments([]); setBaseErrors([]);
    setLoading(true);
    const tasks: Promise<void>[] = [];
    const fail = (name: string) => { if (!signal.aborted) setBaseErrors(previous => [...previous, name]); };
    async function loadQuote(name: string): Promise<Price[]> {
      const latest = await requestJson('/market-api/v1', 'market/latest?' + new URLSearchParams({ asset_id: name, dataset: 'main' }), { signal: controller.signal });
      if (latest.status !== 200) throw new Error('行情读取失败');
      const end = (latest.body as { business_date?: string } | null)?.business_date;
      if (!end) return [];
      const start = new Date(end + 'T00:00:00Z');
      if (!Number.isFinite(start.getTime())) throw new Error('行情日期无效');
      start.setUTCDate(start.getUTCDate() - 90);
      const rows = await pages<Price>('market-api/v1/market/daily-return', controller.signal, { asset_id: name, dataset: 'main', from: start.toISOString().slice(0, 10), to: end });
      return normaliseQuoteRows(rows.filter(validPrice)) as Price[];
    }
    if (wantQuotes) for (const name of quoteNames) {
      tasks.push(loadQuote(name).then(rows => {
        if (!signal.aborted) setQuotes(previous => ({ ...previous, [name]: rows }));
      }).catch(() => fail(name)));
    }
    if (wantHistory) tasks.push(loadReplays(activeRegimeWidgets.map(id => REGIME_WIDGET_ASSETS[id]), signal,
      history => setHistoryByAsset(previous => ({ ...previous, [history.model.asset_id]: history })), fail, REGIME_TIMELINE_DAYS)
      .catch(() => fail('市场状态')));
    if (wantDocuments) tasks.push(requestJson('/market-api/v1', 'documents?' + new URLSearchParams({ dataset: 'main', limit: '6', cursor: '' }), { signal: controller.signal }).then(response => {
      const body = response.body as { items?: Document[] };
      if (response.status !== 200 || !Array.isArray(body?.items)) throw new Error('资讯读取失败');
      if (!controller.signal.aborted) setDocuments(body.items.filter(row => row.record_id && row.title));
    }).catch(() => fail('资讯研报')));
    // All four regime cards share one history request group. Await actual work, not card counts.
    void Promise.allSettled(tasks).then(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, wantQuotes, wantHistory, wantDocuments, quoteNames, activeRegimeWidgets]);

  // Extra quotes are opt-in. Changing modes leaves the verified replay in place.
  useEffect(() => {
    setTodayByAsset({});
    setLiveErrors([]);
    if (!showLatest || !(wantAshareToday || wantBondToday)) {
      setLoadingLatest(false);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const tasks: Promise<void>[] = [];
    const fail = (name: string) => { if (!signal.aborted) setLiveErrors(previous => [...previous, name]); };
    setLoadingLatest(true);
    async function loadToday(path: string, asset: string): Promise<void> {
      const response = await requestJson('/today-api/', path, { signal, timeoutMs: 60000 });
      if (signal.aborted) return;
      const row = todayFrom(response.body, asset);
      if (response.status !== 200 || !row) throw new Error('当日状态暂不可用');
      setTodayByAsset(previous => ({ ...previous, [asset]: row }));
    }
    if (wantAshareToday) tasks.push(loadToday('today', REGIME_WIDGET_ASSETS['regime-a-share']).catch(() => fail('A股当日状态')));
    if (wantBondToday) tasks.push(loadToday('today/bond', REGIME_WIDGET_ASSETS['regime-bond']).catch(() => fail('债券当日状态')));
    void Promise.allSettled(tasks).then(() => { if (!signal.aborted) setLoadingLatest(false); });
    return () => controller.abort();
  }, [revision, showLatest, wantAshareToday, wantBondToday]);

  const available = benchmarks.filter(name => quotes[name]?.length);
  const chart = useMemo(() => {
    const prices=custom ? historyRange.data??{} : quotes;
    const comparable = DEFAULT_BENCHMARKS.filter(name => prices[name]?.length).map((name, index) => ({ name, color: CHART_COLORS[index % CHART_COLORS.length], byDay: new Map(prices[name].map(row => [row.business_date, Number(row.value)])) }));
    const allDays = comparable.length ? [...comparable[0].byDay.keys()].filter(day => comparable.every(series => series.byDay.has(day))).sort() : [];
    const end = allDays.at(-1);
    const start = end ? new Date(end + 'T00:00:00Z') : undefined;
    if(start && typeof period==='number')start.setUTCDate(start.getUTCDate()-period);
    const from=custom?.from??start?.toISOString().slice(0,10);
    const days=from ? allDays.filter(day=>day>=from && (!custom || day<=custom.to)) : [];
    const series = days.length>1 ? comparable.filter(series => series.byDay.get(days[0]) !== 0).map(series => ({ name: series.name, color: series.color, values: days.map(day => (series.byDay.get(day)! / series.byDay.get(days[0])! - 1) * 100) })) : [];
    return { days, series };
  }, [quotes, period, custom, historyRange.data]);
  const hasHistoryData = Object.keys(historyByAsset).length > 0;
  const hasTodayData = showLatest && Object.keys(todayByAsset).length > 0;
  const todayErrors = showLatest ? liveErrors : [];
  const errors = [...baseErrors, ...todayErrors];
  const loadingDashboard = loading || (showLatest && loadingLatest);
  const hasData = available.length > 0 || hasHistoryData || hasTodayData || documents.length > 0;
  const [exporting, setExporting] = useState(false);
  async function exportReport() {
    setExporting(true);
    try {
      const signal = new AbortController().signal;
      const replay = await Promise.all(Object.entries(historyByAsset).map(async ([asset, history]) => {
        const expected = history.session.result_count;
        const rows = history.rows.length === expected ? history.rows : await historyRows(history.session, signal);
        if (expected !== undefined && rows.length !== expected) throw new Error('回放记录不完整');
        return [asset, rows] as const;
      }));
      downloadFile('MarketDots-市场快照.json', JSON.stringify({
        ...(available.length ? { quotes: Object.fromEntries(available.map(name => [name, quotes[name].at(-1)])) } : {}),
        ...(hasHistoryData ? { replay: Object.fromEntries(replay) } : {}),
        ...(hasTodayData ? { today: todayByAsset } : {}), ...(documents.length ? { documents } : {}),
      }, null, 2), 'application/json');
    } catch {
      notify('完整回放读取失败，请重试', 'error');
    } finally { setExporting(false); }
  }
  const timestamp = available.map(name => quotes[name].at(-1)!.business_date).sort().at(-1);
  const regimeVisible = (widgetId: string) => {
    const asset = REGIME_WIDGET_ASSETS[widgetId];
    return Boolean((showLatest && todayByAsset[asset]) || historyByAsset[asset]?.rows.length);
  };
  const cardVisible: Record<DashboardWidgetId, boolean> = {
    'index-returns':true, monitoring:true, benchmarks: true, performance: true,
    'regime-overview': REGIME_WIDGET_IDS.some(regimeVisible),
    'regime-a-share': regimeVisible('regime-a-share'), 'regime-bond': regimeVisible('regime-bond'),
    'regime-commodity': regimeVisible('regime-commodity'), 'regime-global': regimeVisible('regime-global'),
    documents: documents.length > 0, shortcuts: true, tools: true, 'realtime-watchlist':true, intraday:true,
  };
  const visible = editing ? widgets : widgets.filter(id => cardVisible[id]);
  const defaults=DEFAULT_BENCHMARKS.filter(name=>quotes[name]?.length);
  function guestList(){
    if(!defaults.length) return <p className="board-preview" role="status">{loadingDashboard?'正在加载行情…':'暂无可用收盘数据'}</p>;
    const percent=(value:number|null)=><b className={!value?'':value>0?'positive':'negative'}>{value===null?'—':signedPercent(value)}</b>;
    return <div className="guest-market">
      <div><span>指数 / 交易日</span><b>收盘</b><b>单日</b><b>近5日</b></div>
      {defaults.map(name=>{
        const rows=quotes[name], last=rows.at(-1)!, start=Number(rows.at(-6)?.value);
        return <a key={name} href={'#/data?tab=history&asset='+encodeURIComponent(name)}>
          <span>{name}<time>{last.business_date}</time></span>
          <strong>{numberZh(last.value)}</strong>
          {percent(closeReturn(rows))}{percent(start>0 && last.value!=null?Number(last.value)/start-1:null)}
        </a>;
      })}
    </div>;
  }
  const frameProps = (id:DashboardWidgetId) => ({
    id,editing,position:widgets.indexOf(id),count:widgets.length,onRemove:removeWidget,onMove:grid.move
  });
  const mode=(wantAshareToday || wantBondToday) && <div className="regime-mode" role="group" aria-label="市场状态数据来源">
        <div className="regime-mode-options">
          <Button variant="ghost" aria-pressed={!showLatest} onClick={() => setShowLatest(false)}>历史回放</Button>
          <Button variant="ghost" aria-pressed={showLatest} onClick={() => setShowLatest(true)}>最新行情推断</Button>
        </div>
        <Info label="市场状态数据说明">历史回放显示各资产最后一个已回放交易日的模型判断。最新行情推断仅更新 A 股指数与国债收益率，沿用已冻结的指标和语料。商品与全球权益仍显示历史回放。</Info>
      </div>;
  const markets=DASHBOARD_WIDGETS.filter(w=>REGIME_WIDGET_IDS.includes(w.id) && regimeVisible(w.id))
    .map(w=>({id:w.id,label:w.title.replace(' 市场状态','')}));
  const stateColors = [REGIME_BEAR_COLOR, REGIME_NEUTRAL_COLOR, REGIME_BULL_COLOR];
  function renderMarket(widget:DashboardWidgetId){
    const combined=widget==='regime-overview';
    const id=combined ? (markets.find(m=>m.id===selectedMarket)??markets[0])?.id : widget;
    if(!id)return null;
    const assetId = REGIME_WIDGET_ASSETS[id];
    const card = regimeCard(showLatest ? todayByAsset[assetId] : undefined, historyByAsset[assetId]);
    if (!card) return null;
    const { today, latest, modelId, names, history } = card;
    const failed = id === 'regime-a-share' ? errors.includes('A股当日状态') : id === 'regime-bond' && errors.includes('债券当日状态');
    const source = today ? priceSources.get(today.price_source ?? '') ?? '最新行情推断'
      : failed ? '推断不可用 · 历史回放' : '历史回放';
    const probs = latest.probabilities;
    const tone = stateTone(latest.state_name);
    const recent = today ? [] : history?.rows.slice(-REGIME_TIMELINE_DAYS) ?? [];
    const values = recent.map(r => Number(r.close)).filter(Number.isFinite);
    const replayQuery = new URLSearchParams({ asset: assetId, model: modelId, date:latest.business_date });
    if (history) replayQuery.set('session', history.session.session_id);
    const info=<Info label="市场状态来源">
      {assetId}，{source}，{latest.business_date}。模型 {modelId}。
      {today && id === 'regime-a-share' && '同时使用中证500和创业板指。'}
      {today && id === 'regime-bond' && '同时使用1年、5年及30年期国债收益率。'}
      {regimeExplanation(history?.model.feature_version)}
      {latest.risk_watch && `回撤按近 ${latest.risk_watch.window} 日最高收盘价计算，当日警戒线为 ${percent(latest.risk_watch.threshold)}，风险线为 ${percent(latest.risk_watch.limit)}。临界观察仅提示回撤扩大，无法确定后续涨跌。`}
      {recent.length > 0 && `时间线展示最近 ${recent.length} 个回放交易日。`}
    </Info>;
    return <DashboardWidget key={widget} {...frameProps(widget)} action={info}>
      {combined && <div className="market-tabs"><Tabs local items={markets} value={id} onChange={setSelectedMarket}/></div>}
      <div className="card-inner dashboard-state">
        <div className="state-header">
          <span>{assetId} · <time dateTime={latest.business_date}>{latest.business_date}</time></span>
          {(!combined || showLatest) && <span className={today ? 'state-live' : 'state-asof'}>{source}</span>}
        </div>
        {today && (today.indicator_as_of || today.sentiment_as_of) && <div className="regime-cutoffs">
          {today.indicator_as_of && <span>指标截至 {today.indicator_as_of}</span>}
          {today.sentiment_as_of && <span>语料截至 {today.sentiment_as_of}</span>}
        </div>}
        <h2 className={`current-state current-state-${tone}`}>{regimeName(latest.state_name)}</h2>
        {probs.some(isFiniteNumber) && <div className="state-distribution" aria-label="状态概率分布">
          {probs.every(isFiniteNumber) && <div className="state-distribution-bar state-distribution-bar-3">
            {probs.map((p, i) => <i key={i} style={{ width: `${p * 100}%`, background: stateColors[i % stateColors.length] }}/>)}
          </div>}
          <div className="state-distribution-legend">
            {probs.map((p, i) => (
              <div key={i} className={`state-legend-item ${i === latest.state_id ? 'is-max' : ''}`}>
                <span className="state-dot" style={{ background: stateColors[i % stateColors.length] }}/>
                <span className="state-name">{regimeName(names?.[i] ?? (i === latest.state_id ? latest.state_name : `状态 ${i}`))}</span>
                <strong>{isFiniteNumber(p) ? regimeProbability(p) : '—'}</strong>
              </div>
            ))}
          </div>
        </div>}
        {values.length > 1 && <div className="state-spark" aria-label={`最近${REGIME_TIMELINE_DAYS}个观测日走势`}><Sparkline values={values} stretch color="var(--muted)" height={42}/></div>}
        {recent.length > 0 && <div className="state-timeline" aria-label={`近${REGIME_TIMELINE_DAYS}日历史状态变化`}>{recent.map((row, index) => <span key={`${row.business_date}-${index}`} title={`${row.business_date} · ${regimeName(row.state_name)}`} className={`state-tick state-tick-${stateTone(row.state_name)}`}/>)}</div>}
        {latest.risk_watch && <div className="regime-risk-watch" data-event={latest.risk_watch.event}>
          <span>{latest.risk_watch.window} 日回撤 {percent(latest.risk_watch.drawdown)}</span>
          {latest.risk_watch.event && <span>临界观察 · {riskWatchStatus(latest.risk_watch)}</span>}
        </div>}
        {latest.warning?.active && <div className="regime-cutoffs">
          <span>{latest.warning.event ? '涨幅异常观察' : '涨幅仍处高位'} · {latest.warning.window} 日</span>
          <span>阈值 {latest.warning.score.toFixed(2)} 倍</span>
        </div>}
        <div className="market-state-actions">{combined && mode}<a className="text-link" href={`#/regimes?${replayQuery.toString()}`}>查看回放<Icon name="arrow" size={14}/></a></div>
      </div>
    </DashboardWidget>;
  }
  const renderWidget = (id: DashboardWidgetId) => {
        if (!cardVisible[id] || (editing && id==="benchmarks" && !available.length)) return <DashboardWidget key={id} {...frameProps(id)}>
          <p className="board-preview">{loadingDashboard?'正在加载…':'数据可用时显示此卡片'}</p>
        </DashboardWidget>;
        switch (id) {
          case 'index-returns': return <DashboardWidget key={id} {...frameProps(id)}>{guestList()}</DashboardWidget>;
          case 'monitoring':
            return <DashboardWidget key={id} {...frameProps(id)} action={user?.permissions.includes("monitoring:read")?<MonitorWidgetActions/>:<small>默认监控 · 单日涨跌</small>}><DashboardMonitor/></DashboardWidget>;
          case 'realtime-watchlist': if(!user) return <DashboardWidget key={id} {...frameProps(id)} title="我的自选" action={<small>默认股票 · 个股新闻</small>}><GuestStocks/>{!!state.watchlist.length && <SavedCloses ids={state.watchlist}/>}</DashboardWidget>;
            return <DashboardWidget key={id} {...frameProps(id)} title="我的自选" action={hasMarket && !!market.watch.length && <AddWatchlist market={market}/>}>
              {!state.watchlist.length?<p className="board-preview"><a className="text-link" href="#/watchlist">＋ 添加自选</a></p>:!hasMarket?<p className="watch-hint">当前账号没有实时行情权限 <a className="text-link" href="#/watchlist">管理自选</a></p>:market.watch.length>0 && <RealtimeWatchlist market={market}/>}
              {!!savedCloses.length && <SavedCloses ids={savedCloses}/>}
            </DashboardWidget>;
          case 'intraday': return <DashboardWidget key={id} {...frameProps(id)}>{!user?<LoginButton>登录查看分时行情</LoginButton>:user.permissions.includes("market:read")?<IntradayWidget market={market}/>:<p>当前账号没有分时行情权限</p>}</DashboardWidget>;
          case 'benchmarks': return <DashboardWidget key={id} {...frameProps(id)} span={benchmarkSpan(available.length)} action={<>{timestamp && <time className="dashboard-asof" dateTime={timestamp}>{timestamp}</time>}<IconButton icon="plus" label="编辑指数行情" onClick={() => setBenchmarkEditor(true)}/></>}>
            {!available.length && !loadingDashboard && <Button variant="ghost" icon="plus" onClick={()=>setBenchmarkEditor(true)}>选择指数</Button>}
            <div className="benchmark-strip" style={{ '--benchmark-columns': Math.max(1, Math.min(available.length, 6)) } as React.CSSProperties}>{available.map(name => {
              const rows = quotes[name], last = rows.at(-1)!, change = closeReturn(rows);
              const hasChange = change !== null;
              const base=Number(rows.at(-6)?.value);
              const five=base>0 && last.value!=null?Number(last.value)/base-1:null;
              return <a className={`benchmark ${hasChange ? change! > 0 ? 'benchmark-up' : change! < 0 ? 'benchmark-down' : '' : ''}`} title={last.business_date} href={`#/data?tab=history&asset=${encodeURIComponent(name)}`} key={name}>
                <div className="benchmark-summary">
                  <span className="benchmark-name">{name}</span>
                  <strong className="benchmark-point">{numberZh(last.value)}</strong>
                  <b className="benchmark-change" title="相对上一交易日收盘价">单日 {hasChange ? signedPercent(change!) : '—'}</b>
                  <small className={five===null || five===0?'muted':five>0?'positive':'negative'}>近5日 {five===null?'—':signedPercent(five)}</small>
                </div>
                {rows.length > 1 && <div className="benchmark-mini" aria-label={name+'区间走势'}><Sparkline values={rows.map(row => Number(row.value))} positive={hasChange ? change! >= 0 : Number(last.value) >= Number(rows[0].value)} height={34}/></div>}

              </a>;
            })}</div>
          </DashboardWidget>;
          case 'performance': return <DashboardWidget key={id} {...frameProps(id)} action={<div className="segments" aria-label="走势区间">{[{ value: 30, label: '1个月' }, { value: 90, label: '3个月' }].map(p => <button key={p.value} type="button" className={period === p.value ? 'active' : ''} aria-pressed={period === p.value} onClick={() => setPeriod(p.value)}>{p.label}</button>)}<button type="button" aria-pressed={!!custom} className={custom?'active':''} onClick={()=>setRangeOpen(true)}>自选区间</button></div>}>
            <div className="card-inner">
              {custom && <small>{custom.from} 至 {custom.to}</small>}
              {custom && historyRange.isError ? <p role="alert">区间行情读取失败 <Button onClick={()=>void historyRange.refetch()}>重试</Button></p>
                : !chart.series.length ? <p className="board-preview" role="status">{(custom?historyRange.isPending:loading)?'正在读取行情…':'区间内共同交易日不足，请调整区间'}</p>
                : <><div className="dashboard-chart-title"><Info label="市场表现计算口径">以区间首个共同交易日为基准，比较各资产的累计收益率。</Info><div className="chart-legend">{chart.series.map(series => <span key={series.name}><i style={{ background: series.color }}/>{series.name}</span>)}</div></div><ChartHeight.Consumer>{height=><TimeChart labels={chart.days} series={chart.series} height={custom?Math.max(100,height-20):height}/>}</ChartHeight.Consumer></>}</div>
          </DashboardWidget>;
          case 'regime-a-share':
          case 'regime-bond':
          case 'regime-commodity':
          case 'regime-global':
          case 'regime-overview': return renderMarket(id);
          case 'documents': return <DashboardWidget key={id} {...frameProps(id)} action={<a className="dashboard-inline-link" href="#/data?tab=news">全部资讯<Icon name="arrow" size={14}/></a>}>
            <div className="dashboard-news">{documents.map(doc => <button type="button" key={doc.record_id} className="dashboard-news-row" onClick={() => setSelectedDocument(doc.record_id)}><span className="dashboard-news-title">{doc.title}</span><span className="dashboard-news-meta">{OVERVIEW_DOCUMENT_TYPE_LABELS[doc.metric] || doc.metric}{!!doc.date_known && <time dateTime={doc.business_date}>{doc.business_date}</time>}</span></button>)}</div>
          </DashboardWidget>;
          case 'shortcuts': return <DashboardWidget key={id} {...frameProps(id)}><nav className="dashboard-quick-links" aria-label="市场快捷入口">{MARKET_SHORTCUTS.map(link => <a key={link.title} href={link.href}>{link.title}</a>)}</nav></DashboardWidget>;
          case 'tools': return <DashboardWidget key={id} {...frameProps(id)}><nav className="dashboard-tools" aria-label="研究和数据工具"><a href="#/regimes?tab=research"><Icon name="activity" size={17}/>市场研究</a><a href="#/regimes"><Icon name="play" size={17}/>历史回放</a><a href="#/quality"><Icon name="database" size={17}/>数据管理</a><a href="#/lineage"><Icon name="branch" size={17}/>数据溯源</a><a href="#/api"><Icon name="code" size={17}/>API 访问</a></nav></DashboardWidget>;
          default: return null;
        }
  };
  return <>
    <div className="overview-heading dashboard-heading">
      <PageHead title="市场总览"/>
      {(!grouped || !cardVisible['regime-overview']) && mode}
      <div className="head-actions">
        {editing ? <>
          <IconButton icon="plus" label="添加卡片" onClick={()=>grid.setPicker(true)}/>
          <Button disabled={!grid.canUndo} onClick={grid.undo}>撤销</Button>
          <Button onClick={grid.cancel}>取消</Button>
          <Button variant="primary" icon="check" onClick={grid.finish}>完成</Button>
        </> : <Menu.Root modal={false}>
          <Menu.Trigger className="icon-btn" aria-label="更多操作" title="更多操作"><Icon name="more"/></Menu.Trigger>
          <Menu.Portal><Menu.Positioner className="workbench-menu-positioner" align="end" sideOffset={4}>
            <Menu.Popup className="filing-actions dashboard-menu">
              <Menu.Item disabled={!hasData || loadingDashboard || exporting} onClick={exportReport}><Icon name="download" size={16}/>{exporting?'导出中…':'导出快照'}</Menu.Item>
              <Menu.Item onClick={()=>grid.setPicker(true)}><Icon name="plus" size={16}/>添加卡片</Menu.Item>
              <Menu.Item onClick={()=>{setBeforeAdd(undefined);grid.start();}}><Icon name="edit" size={16}/>自定义</Menu.Item>
            </Menu.Popup>
          </Menu.Positioner></Menu.Portal>
        </Menu.Root>}
      </div>
    </div>
    {beforeAdd && !editing && <div className="comparison-tools" role="status">卡片已添加并保存<Button onClick={()=>{grid.save(beforeAdd);setBeforeAdd(undefined);}}>撤销</Button><Button variant="ghost" onClick={()=>setBeforeAdd(undefined)}>关闭</Button></div>}
    {editing && <section className="dashboard-editor" aria-label="管理看板卡片">
      <span>编辑中 · 点击完成保存布局</span>
      <Layouts widgets={grid.current} apply={grid.change}/>
      <button type="button" className="dashboard-reset" onClick={()=>setResetOpen(true)}>恢复默认布局</button>
    </section>}
    {grid.picker && <WidgetPicker editing={editing} ids={widgets} close={()=>grid.setPicker(false)}
      toggle={id=>{
        if(widgets.includes(id)) return removeWidget(id);
        if(!editing)setBeforeAdd(grid.current);
        (editing?grid.change:grid.save)(board(addDashboardWidget(widgets,id),grid.current.cells,grid.current.dock));
      }}/>}
    {loadingDashboard && <div className="load-track dashboard-load-track" role="status" aria-label="正在获取看板数据"><span/></div>}
    {errors.length > 0 && <div className="load-error" role="status"><Icon name="info" size={16}/><span>{todayErrors.length ? todayErrors.join('、') + '暂不可用' : hasData ? '部分数据暂时无法加载' : '数据暂时无法加载'}</span><Info label="查看未加载的数据">{Array.from(new Set(errors)).join('、')}</Info><Button variant="ghost" icon="refresh" onClick={() => setRevision(value => value + 1)} busy={loadingDashboard}>重试</Button></div>}
    <div ref={grid.containerRef} className={'market-board'+(editing?' is-editing':'')} aria-label="我的市场看板">
      {grid.desktop && visible.length ? <React.Suspense fallback={<div role="status">正在加载看板…</div>}><DockBoard key={String(editing)+visible.join(',')} board={grid.current} visible={visible} editing={editing} change={grid.change} render={renderWidget}/></React.Suspense> : visible.map(renderWidget)}
    </div>
    {!loadingDashboard && visible.length === 0 && <div className="dashboard-empty"><Icon name="grid" size={22}/><strong>{widgets.length ? '当前没有可展示的数据' : '看板尚未添加卡片'}</strong><button type="button" onClick={()=>grid.setPicker(true)}>管理卡片<Icon name="arrow" size={14}/></button></div>}
    {rangeOpen && <Modal title="自选区间" onClose={()=>setRangeOpen(false)} footer={<>
      <Button onClick={()=>setRangeOpen(false)}>取消</Button><Button variant="primary" type="submit" form="performance-dates">应用</Button>
    </>}>
      <form id="performance-dates" onSubmit={e=>{
        e.preventDefault();
        const data=new FormData(e.currentTarget);
        const from=String(data.get('from')),to=String(data.get('to'));
        if(from>=to){notify('结束日期须晚于开始日期','error');return;}
        setPeriod({from,to});setRangeOpen(false);
      }}>
        <Field label="开始日期"><Input name="from" required type="date" defaultValue={custom?.from??chart.days[0]}/></Field>
        <Field label="结束日期"><Input name="to" required type="date" defaultValue={custom?.to??chart.days.at(-1)}/></Field>
      </form>
    </Modal>}
    {benchmarkEditor && <Modal title="编辑指数行情" onClose={() => setBenchmarkEditor(false)} footer={<Button variant="primary" onClick={() => setBenchmarkEditor(false)}>完成</Button>}>
      <Input aria-label="搜索指数" placeholder="搜索名称" value={query} onChange={event => setQuery(event.target.value)}/>
      {catalogLoading && <p role="status">正在加载…</p>}
      {catalogError && <p role="alert">目录加载失败 <Button onClick={() => retryCatalog()}>重试</Button></p>}
      <div className="benchmark-picker">{[...new Set([...benchmarks, ...catalog])].filter(name => name.toLowerCase().includes(query.trim().toLowerCase())).map(name => <button type="button" key={name} aria-pressed={benchmarks.includes(name)} onClick={() => toggleBenchmark(name)}><span>{name}</span><Icon name={benchmarks.includes(name) ? 'close' : 'plus'} size={16}/><span>{benchmarks.includes(name) ? '删除' : '添加'}</span></button>)}</div>
    </Modal>}
    {resetOpen && <Modal title="恢复默认看板？" onClose={() => setResetOpen(false)} footer={<><Button onClick={() => setResetOpen(false)}>取消</Button><Button variant="primary" onClick={() => { grid.change(board([...DEFAULT_DASHBOARD_WIDGETS])); setResetOpen(false); }}>恢复默认</Button></>}><p>当前的卡片选择与排序将替换为默认布局。不会修改任何市场数据。</p></Modal>}
    {selectedDocument && <DocDetail id={selectedDocument} onClose={() => setSelectedDocument('')}/>}
  </>;
}
