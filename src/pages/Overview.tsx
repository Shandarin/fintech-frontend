import { Input } from '../components/ui/input';
import {MonitorWidget,MonitorWidgetActions} from '../state/Monitoring';
import React, { useEffect, useMemo, useState } from 'react';
import { Button, IconButton, Info, Modal, PageHead } from '../components/ui';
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
import Layouts from '../features/dashboard/Layouts';
import { DashboardWidget } from '../features/dashboard/DashboardWidget';
import { addDashboardWidget, dashboardColumns, DASHBOARD_WIDGETS, DEFAULT_DASHBOARD_WIDGETS, moveDashboardWidget, removeDashboardWidget, sanitizeDashboardWidgets, type DashboardWidgetId } from '../features/dashboard/widgets';

import { DEFAULT_BENCHMARKS, benchmarkSpan, closeReturn } from '../features/dashboard/widgets';
import { normaliseAssets, type AssetRow } from '../features/market/assets';
type Price = { business_date: string; value: string; daily_return: number | null };
const priceSources = new Map([['intraday', '分时行情'], ['daily_close', '日线收盘'], ['yield_curve', '收益率曲线']]);
type Document = { record_id: string; title: string; business_date: string; date_known: number; metric: string };
const validPrice = (row: Price) => row && typeof row.business_date === 'string' && hasQuoteValue(row);
const REGIME_WIDGET_IDS = Object.keys(REGIME_WIDGET_ASSETS);
const REGIME_BULL_COLOR = '#22c55e';
const REGIME_NEUTRAL_COLOR = '#eab308';
const REGIME_BEAR_COLOR = '#ef4444';
const REGIME_TIMELINE_DAYS = 60;
function stateTone(name: string): 'bull' | 'bear' | 'neutral' {
  const label = regimeName(name);
  return label === '牛市' ? 'bull' : label === '熊市' ? 'bear' : 'neutral';
}

export default function Overview(): React.ReactElement {
  const { state, update, notify } = useApp();
  const benchmarks = state.benchmarks;
  const [benchmarkEditor, setBenchmarkEditor] = useState(false);
  const [catalog, setCatalog] = useState<string[]>([]);
  const [catalogError, setCatalogError] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [query, setQuery] = useState('');
  const quoteNames = useMemo(() => [...new Set([...benchmarks, ...(state.widgets.includes('performance') ? DEFAULT_BENCHMARKS : [])])], [benchmarks, state.widgets]);
  useEffect(() => {
    if (!benchmarkEditor) return;
    const controller = new AbortController();
    setCatalogLoading(true); setCatalogError(false);
    pages<AssetRow>('market-api/v1/assets', controller.signal).then(rows => {
      if (!controller.signal.aborted) setCatalog(normaliseAssets(rows).filter(row => row.metric === 'close').map(row => row.id));
    }).catch(() => { if (!controller.signal.aborted) setCatalogError(true); }).finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, [benchmarkEditor, catalogRetry]);
  const toggleBenchmark = (name: string) => update(s => ({ ...s, benchmarks: s.benchmarks.includes(name) ? s.benchmarks.filter(id => id !== name) : [...s.benchmarks, name] }));
  const widgets = useMemo(() => sanitizeDashboardWidgets(state.widgets), [state.widgets]);
  const market=useRealtimeMarket(widgets.includes('realtime-watchlist') || widgets.includes('intraday'),widgets.includes('intraday'));
  const [editing, setEditing] = useState(false);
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
  const [period, setPeriod] = useState(90);
  const wantQuotes = widgets.includes('benchmarks') || widgets.includes('performance');
  const activeRegimeWidgets = useMemo(() => REGIME_WIDGET_IDS.filter(id => widgets.includes(id as DashboardWidgetId)), [widgets]);
  const wantHistory = activeRegimeWidgets.length > 0;
  const wantDocuments = widgets.includes('documents');
  const wantAshareToday = activeRegimeWidgets.includes('regime-a-share');
  const wantBondToday = activeRegimeWidgets.includes('regime-bond');

  const setWidgets = (fn: (current: readonly string[]) => DashboardWidgetId[]) => {
    update(s => ({ ...s, widgets: fn(s.widgets) }));
  };
  const addWidget = (id: DashboardWidgetId) => { setWidgets(current => addDashboardWidget(current, id)); notify('已添加卡片'); };
  const removeWidget = (id: DashboardWidgetId) => { setWidgets(current => removeDashboardWidget(current, id)); notify('已移除卡片，可重新添加', 'info'); };
  const dropWidget = (source: DashboardWidgetId, target: DashboardWidgetId) => setWidgets(current => moveDashboardWidget(current, source, target));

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
    const comparable = DEFAULT_BENCHMARKS.filter(name => quotes[name]?.length).map((name, index) => ({ name, color: CHART_COLORS[index % CHART_COLORS.length], byDay: new Map(quotes[name].map(row => [row.business_date, Number(row.value)])) }));
    const allDays = comparable.length ? [...comparable[0].byDay.keys()].filter(day => comparable.every(series => series.byDay.has(day))).sort() : [];
    const end = allDays.at(-1);
    const start = end ? new Date(end + 'T00:00:00Z') : undefined;
    start?.setUTCDate(start.getUTCDate() - period);
    const days = start ? allDays.filter(day => day >= start.toISOString().slice(0, 10)) : [];
    const series = days.length ? comparable.filter(series => series.byDay.get(days[0]) !== 0).map(series => ({ name: series.name, color: series.color, values: days.map(day => (series.byDay.get(day)! / series.byDay.get(days[0])! - 1) * 100) })) : [];
    return { days, series };
  }, [quotes, period]);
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
      downloadFile('FinTech-市场快照.json', JSON.stringify({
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
    monitoring:true, benchmarks: true, performance: chart.series.length > 0,
    'regime-a-share': regimeVisible('regime-a-share'), 'regime-bond': regimeVisible('regime-bond'),
    'regime-commodity': regimeVisible('regime-commodity'), 'regime-global': regimeVisible('regime-global'),
    documents: documents.length > 0, shortcuts: true, tools: true, 'realtime-watchlist':true, intraday:true,
  };
  const visible = widgets.filter(id => cardVisible[id]);
  const spanOf = (id: DashboardWidgetId) => id === 'benchmarks' ? benchmarkSpan(available.length) : DASHBOARD_WIDGETS.find(w => w.id === id)!.span;
  const sections = dashboardColumns(visible, spanOf);
  const frameProps = (id: DashboardWidgetId) => {
    const peers = spanOf(id) === 'full' ? visible : visible.filter(other => spanOf(other) === spanOf(id));
    return { id, editing, position: peers.indexOf(id), count: peers.length, onRemove: removeWidget,
      onMove: (source: DashboardWidgetId, direction: -1 | 1) => { const target = peers[peers.indexOf(source) + direction]; if(target) dropWidget(source, target); }, onDropWidget: dropWidget };
  };
  const renderWidget = (id: DashboardWidgetId) => {
        if (!cardVisible[id]) return null;
        switch (id) {
          case 'monitoring': return <DashboardWidget key={id} {...frameProps(id)} action={<MonitorWidgetActions/>}><MonitorWidget/></DashboardWidget>;
          case 'realtime-watchlist': return <DashboardWidget key={id} {...frameProps(id)} action={<AddWatchlist market={market}/>}><RealtimeWatchlist market={market}/></DashboardWidget>;
          case 'intraday': return <DashboardWidget key={id} {...frameProps(id)}><IntradayWidget market={market}/></DashboardWidget>;
          case 'benchmarks': return <DashboardWidget key={id} {...frameProps(id)} span={benchmarkSpan(available.length)} action={<>{timestamp && <time className="dashboard-asof" dateTime={timestamp}>{timestamp}</time>}<IconButton icon="plus" label="编辑指数行情" onClick={() => setBenchmarkEditor(true)}/></>}>
            <div className="benchmark-strip" style={{ '--benchmark-columns': Math.max(1, Math.min(available.length, 6)) } as React.CSSProperties}>{available.map(name => {
              const rows = quotes[name], last = rows.at(-1)!, change = closeReturn(rows);
              const hasChange = change !== null;
              return <a className={`benchmark ${hasChange ? change! > 0 ? 'benchmark-up' : change! < 0 ? 'benchmark-down' : '' : ''}`} title={last.business_date} href={`#/data?tab=history&asset=${encodeURIComponent(name)}`} key={name}>
                <div className="benchmark-summary">
                  <span className="benchmark-name">{name}</span>
                  <strong className="benchmark-point">{numberZh(last.value)}</strong>
                  <b className="benchmark-change" title="相对上一交易日收盘价">{hasChange ? signedPercent(change!) : '—'}</b>
                </div>
                {rows.length > 1 && <div className="benchmark-mini" aria-label={name+'区间走势'}><Sparkline values={rows.map(row => Number(row.value))} positive={hasChange ? change! >= 0 : Number(last.value) >= Number(rows[0].value)} height={34}/></div>}

              </a>;
            })}</div>
          </DashboardWidget>;
          case 'performance': return <DashboardWidget key={id} {...frameProps(id)} action={<div className="segments" aria-label="走势区间">{[{ value: 30, label: '1个月' }, { value: 90, label: '3个月' }].map(p => <button key={p.value} type="button" className={period === p.value ? 'active' : ''} aria-pressed={period === p.value} onClick={() => setPeriod(p.value)}>{p.label}</button>)}</div>}>
            <div className="card-inner"><div className="dashboard-chart-title"><Info label="市场表现计算口径">以区间首个共同交易日为基准，比较各资产的累计收益率。</Info><div className="chart-legend">{chart.series.map(series => <span key={series.name}><i style={{ background: series.color }}/>{series.name}</span>)}</div></div><TimeChart labels={chart.days} series={chart.series} height={232}/></div>
          </DashboardWidget>;
          case 'regime-a-share':
          case 'regime-bond':
          case 'regime-commodity':
          case 'regime-global': {
            const assetId = REGIME_WIDGET_ASSETS[id];
            const card = regimeCard(showLatest ? todayByAsset[assetId] : undefined, historyByAsset[assetId]);
            if (!card) return null;
            const { today, latest, modelId, names, history } = card;
            const failed = id === 'regime-a-share' ? errors.includes('A股当日状态') : id === 'regime-bond' && errors.includes('债券当日状态');
            const source = today ? priceSources.get(today.price_source ?? '') ?? '最新行情推断'
              : failed ? '推断不可用 · 比赛回放' : '比赛回放';
            const probs = latest.probabilities;
            const probability = probs[latest.state_id];
            const tone = stateTone(latest.state_name);
            const recent = today ? [] : history?.rows.slice(-REGIME_TIMELINE_DAYS) ?? [];
            const values = recent.map(r => Number(r.close)).filter(Number.isFinite);
            const stateColors = [REGIME_BEAR_COLOR, REGIME_NEUTRAL_COLOR, REGIME_BULL_COLOR];
            const replayQuery = new URLSearchParams({ asset: assetId, model: modelId });
            if (history) replayQuery.set('session', history.session.session_id);
            return <DashboardWidget key={id} {...frameProps(id)} action={<Info label="市场状态来源">
              {assetId}，{source}，{latest.business_date}。模型 {modelId}。
              {today && id === 'regime-a-share' && '同时使用中证500和创业板指。'}
              {today && id === 'regime-bond' && '同时使用1年、5年及30年期国债收益率。'}
              {regimeExplanation(history?.model.feature_version)}
              {latest.risk_watch && `回撤按近 ${latest.risk_watch.window} 日最高收盘价计算，当日警戒线为 ${percent(latest.risk_watch.threshold)}，风险线为 ${percent(latest.risk_watch.limit)}。临界观察仅提示回撤扩大，无法确定后续涨跌。`}
              {recent.length > 0 && `时间线展示最近 ${recent.length} 个回放交易日。`}
            </Info>}>
              <div className="card-inner dashboard-state">
                <div className="state-header">
                  <span>{assetId} · <time dateTime={latest.business_date}>{latest.business_date}</time></span>
                  <span className={today ? 'state-live' : 'state-asof'}>{source}</span>
                </div>
                {today && (today.indicator_as_of || today.sentiment_as_of) && <div className="regime-cutoffs">
                  {today.indicator_as_of && <span>指标截至 {today.indicator_as_of}</span>}
                  {today.sentiment_as_of && <span>语料截至 {today.sentiment_as_of}</span>}
                </div>}
                <h2 className={`current-state current-state-${tone}`}>{regimeName(latest.state_name)} {isFiniteNumber(probability) && <small>{regimeProbability(probability)}</small>}</h2>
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
                {values.length > 1 && <div className="state-spark" aria-label={`最近${REGIME_TIMELINE_DAYS}个观测日走势`}><Sparkline values={values} positive={tone === 'bull'} height={48}/></div>}
                {recent.length > 0 && <div className="state-timeline" aria-label={`近${REGIME_TIMELINE_DAYS}日历史状态变化`}>{recent.map((row, index) => <span key={`${row.business_date}-${index}`} title={`${row.business_date} · ${regimeName(row.state_name)}`} className={`state-tick state-tick-${stateTone(row.state_name)}`}/>)}</div>}
                {latest.risk_watch && <div className="regime-risk-watch" data-event={latest.risk_watch.event}>
                  <span>{latest.risk_watch.window} 日回撤 {percent(latest.risk_watch.drawdown)}</span>
                  <span>临界观察 · {riskWatchStatus(latest.risk_watch)}</span>
                </div>}
                {latest.warning?.active && <div className="regime-cutoffs">
                  <span>{latest.warning.event ? '涨幅异常观察' : '涨幅仍处高位'} · {latest.warning.window} 日</span>
                  <span>阈值 {latest.warning.score.toFixed(2)} 倍</span>
                </div>}
                <a className="text-link" href={`#/regimes?${replayQuery.toString()}`}>查看回放<Icon name="arrow" size={16}/></a>
              </div>
            </DashboardWidget>;
          }
          case 'documents': return <DashboardWidget key={id} {...frameProps(id)} action={<a className="dashboard-inline-link" href="#/data?tab=news">全部资讯<Icon name="arrow" size={14}/></a>}>
            <div className="dashboard-news">{documents.map(doc => <button type="button" key={doc.record_id} className="dashboard-news-row" onClick={() => setSelectedDocument(doc.record_id)}><span className="dashboard-news-title">{doc.title}</span><span className="dashboard-news-meta">{OVERVIEW_DOCUMENT_TYPE_LABELS[doc.metric] || doc.metric}{!!doc.date_known && <time dateTime={doc.business_date}>{doc.business_date}</time>}</span></button>)}</div>
          </DashboardWidget>;
          case 'shortcuts': return <DashboardWidget key={id} {...frameProps(id)}><nav className="dashboard-quick-links" aria-label="市场快捷入口">{MARKET_SHORTCUTS.map(link => <a key={link.title} href={link.href}><span className={`shortcut-icon shortcut-${link.color}`}><Icon name={link.icon} size={17}/></span><span>{link.title}</span><Icon name="chevron" size={14}/></a>)}</nav></DashboardWidget>;
          case 'tools': return <DashboardWidget key={id} {...frameProps(id)}><nav className="dashboard-tools" aria-label="研究和数据工具"><a href="#/features"><Icon name="activity" size={17}/>市场研究</a><a href="#/regimes"><Icon name="play" size={17}/>历史回放</a><a href="#/quality"><Icon name="database" size={17}/>数据管理</a><a href="#/lineage"><Icon name="branch" size={17}/>数据溯源</a><a href="#/api"><Icon name="code" size={17}/>API 访问</a></nav></DashboardWidget>;
          default: return null;
        }
  };
  return <>
    <div className="overview-heading dashboard-heading">
      <PageHead title="市场总览"/>
      {(wantAshareToday || wantBondToday) && <div className="regime-mode" role="group" aria-label="市场状态数据来源">
        <div className="regime-mode-options">
          <Button variant="ghost" aria-pressed={!showLatest} onClick={() => setShowLatest(false)}>比赛回放</Button>
          <Button variant="ghost" aria-pressed={showLatest} onClick={() => setShowLatest(true)}>最新行情推断</Button>
        </div>
        <Info label="市场状态数据说明">比赛回放显示各资产最后一个已回放交易日的模型判断。最新行情推断仅更新 A 股指数与国债收益率，沿用已冻结的指标和语料。商品与全球权益仍显示比赛回放。</Info>
      </div>}
      <div className="head-actions">
        <a className="text-link" href="#/regimes?tab=states">状态热力图</a>
        {hasData && <Button icon="download" busy={exporting} disabled={loadingDashboard || exporting} onClick={exportReport}>导出快照</Button>}
        <Button variant={editing ? 'primary' : 'neutral'} icon={editing ? 'check' : 'edit'} onClick={() => setEditing(value => !value)} aria-expanded={editing} aria-controls="dashboard-editor">{editing ? '完成编辑' : '自定义看板'}</Button>
      </div>
    </div>
    {editing && <section className="dashboard-editor" id="dashboard-editor" aria-label="管理看板卡片">
      <div className="dashboard-editor-head"><strong>添加或移除卡片</strong><button type="button" className="dashboard-reset" onClick={() => setResetOpen(true)}>恢复默认布局</button></div>
      <Layouts widgets={widgets} apply={ids=>setWidgets(()=>ids)}/>
      <div className="dashboard-picker">{DASHBOARD_WIDGETS.map(definition => {
        const active = widgets.includes(definition.id);
        return <button type="button" key={definition.id} className={`dashboard-picker-item ${active ? 'is-added' : ''}`} aria-pressed={active} aria-label={`${active ? '移除' : '添加'}${definition.title}卡片`} onClick={() => active ? removeWidget(definition.id) : addWidget(definition.id)}><Icon name={definition.icon} size={16}/><span>{definition.title}</span><Icon name={active ? 'check' : 'plus'} size={15}/></button>;
      })}</div>
    </section>}
    {loadingDashboard && <div className="load-track dashboard-load-track" role="status" aria-label="正在获取看板数据"><span/></div>}
    {errors.length > 0 && <div className="load-error" role="status"><Icon name="info" size={16}/><span>{todayErrors.length ? todayErrors.join('、') + '暂不可用' : hasData ? '部分数据暂时无法加载' : '数据暂时无法加载'}</span><Info label="查看未加载的数据">{Array.from(new Set(errors)).join('、')}</Info><Button variant="ghost" icon="refresh" onClick={() => setRevision(value => value + 1)} busy={loadingDashboard}>重试</Button></div>}
    <div className="dashboard-grid" aria-label="我的市场看板">
      {sections.map((section,index) => section.full ? renderWidget(section.full) : <div className="dashboard-column-group" key={index}>
        <div className="dashboard-column dashboard-primary" aria-label="宽卡片">{section.wide.map(renderWidget)}</div>
        <div className="dashboard-column dashboard-secondary" aria-label="窄卡片">{section.narrow.map(renderWidget)}</div>
      </div>)}
    </div>
    {!loadingDashboard && visible.length === 0 && <div className="dashboard-empty"><Icon name="grid" size={22}/><strong>{widgets.length ? '当前没有可展示的数据' : '看板尚未添加卡片'}</strong><button type="button" onClick={() => setEditing(true)}>管理卡片<Icon name="arrow" size={14}/></button></div>}
    {benchmarkEditor && <Modal title="编辑指数行情" onClose={() => setBenchmarkEditor(false)} footer={<Button variant="primary" onClick={() => setBenchmarkEditor(false)}>完成</Button>}>
      <Input aria-label="搜索指数" placeholder="搜索名称" value={query} onChange={event => setQuery(event.target.value)}/>
      {catalogLoading && <p role="status">正在加载…</p>}
      {catalogError && <p role="alert">目录加载失败 <Button onClick={() => setCatalogRetry(value => value + 1)}>重试</Button></p>}
      <div className="benchmark-picker">{[...new Set([...benchmarks, ...catalog])].filter(name => name.toLowerCase().includes(query.trim().toLowerCase())).map(name => <button type="button" key={name} aria-pressed={benchmarks.includes(name)} onClick={() => toggleBenchmark(name)}><span>{name}</span><Icon name={benchmarks.includes(name) ? 'close' : 'plus'} size={16}/><span>{benchmarks.includes(name) ? '删除' : '添加'}</span></button>)}</div>
    </Modal>}
    {resetOpen && <Modal title="恢复默认看板？" onClose={() => setResetOpen(false)} footer={<><Button onClick={() => setResetOpen(false)}>取消</Button><Button variant="primary" onClick={() => { setWidgets(() => [...DEFAULT_DASHBOARD_WIDGETS]); setResetOpen(false); notify('已恢复默认卡片布局'); }}>恢复默认</Button></>}><p>当前的卡片选择与排序将替换为默认布局。不会修改任何市场数据。</p></Modal>}
    {selectedDocument && <DocDetail id={selectedDocument} onClose={() => setSelectedDocument('')}/>}
  </>;
}
