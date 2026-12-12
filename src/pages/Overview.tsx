import { Input } from '../components/ui/input';
import {MonitorWidget,MonitorWidgetActions} from '../state/Monitoring';
import React, { useEffect, useMemo, useState } from 'react';
import { Button, IconButton, Info, Modal, PageHead } from '../components/ui';
import { Sparkline, TimeChart, CHART_COLORS } from '../components/charts';
import { Icon } from '../components/Icon';
import { downloadFile } from '../lib/files';
import { pages } from '../services/pagedApi';
import { requestJson } from '../services/httpClient';
import { DocDetail } from '../features/documents/Documents';
import { numberZh, signedPercent } from '../lib/format';
import { OVERVIEW_DOCUMENT_TYPE_LABELS } from '../features/documents/model';
import { hasQuoteValue, normaliseQuoteRows } from '../features/market/quotes';
import { MARKET_SHORTCUTS } from '../config/navigation';
import { useApp } from '../state/AppContext';
import { useRealtimeMarket } from '../state/useRealtimeMarket';
import { RealtimeWatchlist, IntradayWidget, AddWatchlist } from '../components/RealtimeWidgets';
import { DashboardWidget } from '../features/dashboard/DashboardWidget';
import { addDashboardWidget, DASHBOARD_WIDGETS, DEFAULT_DASHBOARD_WIDGETS, moveDashboardWidget, removeDashboardWidget, sanitizeDashboardWidgets, type DashboardWidgetId } from '../features/dashboard/widgets';

import { DEFAULT_BENCHMARKS, benchmarkSpan, closeReturn } from '../features/dashboard/widgets';
import { normaliseAssets, type AssetRow } from '../features/market/assets';
type Price = { business_date: string; value: string; daily_return: number | null };
type Prediction = { business_date: string; asset_id: string; state_id: number; state_name: string; probabilities: number[] };
type Document = { record_id: string; title: string; business_date: string; date_known: number; metric: string };
type RegimeGroup = { assetId: string; label: string };
const REGIME_GROUPS: readonly RegimeGroup[] = [
  { assetId: '沪深300', label: 'A 股权益' },
  { assetId: '中国10年国债收益率', label: '中国债券' },
  { assetId: '标普500', label: '全球权益' },
  { assetId: 'COMEX黄金期货', label: '商品/另类' },
];
const REGIME_TIMELINE_DAYS = 60;
const validPrice = (row: Price) => row && typeof row.business_date === 'string' && hasQuoteValue(row);

type TerminalSlot = 'left' | 'center' | 'right';
function terminalSlotOf(id: DashboardWidgetId): TerminalSlot {
  if (id === 'benchmarks') return 'left';
  if (id === 'documents' || id === 'performance' || id === 'realtime-watchlist' || id === 'intraday') return 'center';
  return 'right';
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
  const [histories, setHistories] = useState<Record<string, Prediction[]>>({});
  const [documents, setDocuments] = useState<Document[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState(0);
  const [selectedDocument, setSelectedDocument] = useState('');
  const [period, setPeriod] = useState(90);
  const wantQuotes = widgets.includes('benchmarks') || widgets.includes('performance');
  const wantHistory = widgets.includes('regime');
  const wantDocuments = widgets.includes('documents');

  const setWidgets = (fn: (current: readonly string[]) => DashboardWidgetId[]) => {
    update(s => ({ ...s, widgets: fn(s.widgets) }));
  };
  const addWidget = (id: DashboardWidgetId) => { setWidgets(current => addDashboardWidget(current, id)); notify('已添加卡片'); };
  const removeWidget = (id: DashboardWidgetId) => { setWidgets(current => removeDashboardWidget(current, id)); notify('已移除卡片，可重新添加', 'info'); };
  const dropWidget = (source: DashboardWidgetId, target: DashboardWidgetId) => setWidgets(current => moveDashboardWidget(current, source, target));

  useEffect(() => {
    const controller = new AbortController();
    setQuotes({}); setHistories({}); setDocuments([]); setErrors([]);
    const requests = (wantQuotes ? quoteNames.length : 0) + Number(wantHistory) + Number(wantDocuments);
    setPending(requests);
    const complete = () => { if (!controller.signal.aborted) setPending(value => Math.max(0, value - 1)); };
    const fail = (name: string) => { if (!controller.signal.aborted) setErrors(previous => [...previous, name]); };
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
      loadQuote(name).then(rows => { if (!controller.signal.aborted) setQuotes(previous => ({ ...previous, [name]: rows })); }).catch(() => fail(name)).finally(complete);
    }
    async function loadHistory(): Promise<Record<string, Prediction[]>> {
      const [models, sessions] = await Promise.all([
        pages<{ model_id: string; asset_id: string }>('api/v1/models', controller.signal),
        pages<{ model_id: string; session_id: string; status: string; end_date: string }>('api/v1/stream/sessions', controller.signal),
      ]).catch(async error => {
        const status = await requestJson('/api/v1', 'stream/status', { signal: controller.signal });
        if (status.status === 200 && (status.body as { ready?: boolean } | null)?.ready === false) return [[], []] as const;
        throw error;
      });
      const results = await Promise.all(REGIME_GROUPS.map(async group => {
        // One card per asset group; pick the completed session covering the latest data.
        const matches = sessions.filter(row => row.status === 'COMPLETED'
          && models.some(model => model.asset_id === group.assetId && model.model_id === row.model_id))
          .sort((a, b) => b.end_date.localeCompare(a.end_date));
        const session = matches[0];
        if (!session) return [group.assetId, []] as const;
        const rows = await pages<Prediction>('api/v1/regimes', controller.signal, { session_id: session.session_id }).catch(() => [] as Prediction[]);
        return [group.assetId, rows.filter(row => row?.business_date && row.state_name && Number.isInteger(row.state_id) && row.state_id >= 0)
          .sort((a, b) => a.business_date.localeCompare(b.business_date))] as const;
      }));
      return Object.fromEntries(results.filter(([, rows]) => rows.length > 0));
    }
    if (wantHistory) loadHistory().then(result => {
      if (!controller.signal.aborted) setHistories(result);
    }).catch(() => fail('市场状态')).finally(complete);
    if (wantDocuments) requestJson('/market-api/v1', 'documents?' + new URLSearchParams({ dataset: 'main', limit: '6', cursor: '' }), { signal: controller.signal }).then(response => {
      const body = response.body as { items?: Document[] };
      if (response.status !== 200 || !Array.isArray(body?.items)) throw new Error('资讯读取失败');
      if (!controller.signal.aborted) {
        const date = (row: Document) => row.date_known ? row.business_date || '' : '';
        setDocuments(body.items
          .filter(row => row.record_id && row.title)
          .sort((a, b) => date(b).localeCompare(date(a))));
      }
    }).catch(() => fail('资讯研报')).finally(complete);
    return () => controller.abort();
  }, [revision, wantQuotes, wantHistory, wantDocuments, quoteNames]);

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
  const groupCards = REGIME_GROUPS.map(group => ({ group, rows: histories[group.assetId] || [] })).filter(card => card.rows.length > 0);
  const latestDate = groupCards.map(card => card.rows.at(-1)!.business_date).sort().at(-1);
  const hasData = available.length > 0 || groupCards.length > 0 || documents.length > 0;
  const exportReport = () => downloadFile('FinTech-市场快照.json', JSON.stringify({ ...(available.length ? { quotes: Object.fromEntries(available.map(name => [name, quotes[name].at(-1)])) } : {}), ...(groupCards.length ? { regimes: Object.fromEntries(groupCards.map(card => [card.group.label, card.rows.at(-1)])) } : {}), ...(documents.length ? { documents } : {}) }, null, 2), 'application/json');
  const timestamp = available.map(name => quotes[name].at(-1)!.business_date).sort().at(-1);
  const cardVisible: Record<DashboardWidgetId, boolean> = {
    monitoring:true, benchmarks: true, performance: chart.series.length > 0, regime: groupCards.length > 0,
    documents: documents.length > 0, shortcuts: true, tools: true, 'realtime-watchlist':true, intraday:true,
  };
  const visible = widgets.filter(id => cardVisible[id]);
  const spanOf = (id: DashboardWidgetId) => id === 'benchmarks' ? benchmarkSpan(available.length) : DASHBOARD_WIDGETS.find(w => w.id === id)!.span;

  const terminalBands = useMemo(() => {
    const bands: { full?: DashboardWidgetId; left: DashboardWidgetId[]; center: DashboardWidgetId[]; right: DashboardWidgetId[] }[] = [];
    for (const id of visible) {
      if (spanOf(id) === 'full') {
        bands.push({ full: id, left: [], center: [], right: [] });
        continue;
      }
      if (!bands.length || bands.at(-1)!.full) {
        bands.push({ left: [], center: [], right: [] });
      }
      bands.at(-1)![terminalSlotOf(id)].push(id);
    }
    return bands;
  }, [visible, available.length]);

  const frameProps = (id: DashboardWidgetId) => {
    const peers = visible;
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
                {rows.length > 1 && <div className="benchmark-mini" aria-label={name+'区间走势'}><Sparkline values={rows.map(row => Number(row.value))} positive={hasChange ? change! >= 0 : Number(last.value) >= Number(rows[0].value)} height={20}/></div>}
              </a>;
            })}</div>
          </DashboardWidget>;
          case 'performance': return <DashboardWidget key={id} {...frameProps(id)} action={<div className="segments" aria-label="走势区间">{[{ value: 30, label: '1个月' }, { value: 90, label: '3个月' }].map(p => <button key={p.value} type="button" className={period === p.value ? 'active' : ''} aria-pressed={period === p.value} onClick={() => setPeriod(p.value)}>{p.label}</button>)}</div>}>
            <div className="card-inner"><div className="dashboard-chart-title"><Info label="市场表现计算口径">以区间首个共同交易日为基准，比较各资产的累计收益率。</Info><div className="chart-legend">{chart.series.map(series => <span key={series.name}><i style={{ background: series.color }}/>{series.name}</span>)}</div></div><TimeChart labels={chart.days} series={chart.series} height={242} zero/></div>
          </DashboardWidget>;
          case 'regime': return groupCards.length > 0 && <DashboardWidget key={id} {...frameProps(id)} action={<Info label="市场状态来源">四类资产各自最近一次已完成回放的模型输出{latestDate ? `，截至 ${latestDate}` : ''}。卡片时间线仅显示近 {REGIME_TIMELINE_DAYS} 日状态；点击「查看回放」查看全量回放。</Info>}>
            <div className="card-inner dashboard-state-grid">
              {groupCards.map(({ group, rows }) => {
                const latest = rows.at(-1)!;
                const probability = latest.probabilities?.[latest.state_id];
                const hasProbability = typeof probability === 'number' && Number.isFinite(probability) && probability >= 0 && probability <= 1;
                const visible = rows.slice(-REGIME_TIMELINE_DAYS);
                return <div className="dashboard-state" key={group.assetId}>
                  <span className="regime-group-label">{group.label}</span>
                  <time dateTime={latest.business_date}>{latest.business_date}</time>
                  <h2 className="current-state">{latest.state_name}</h2>
                  {hasProbability && <div className="state-confidence"><span>状态归属概率</span><strong>{(probability * 100).toFixed(1)}<small>%</small></strong><div className="probability-track"><i style={{ width: `${Math.max(0, Math.min(100, probability * 100))}%` }}/></div></div>}
                  <div className="state-timeline" aria-label={`${group.label}近 ${REGIME_TIMELINE_DAYS} 日状态变化`}>{visible.map((row, index) => <span key={`${row.business_date}-${index}`} title={`${row.business_date} · ${row.state_name}`} style={{ background: CHART_COLORS[row.state_id % CHART_COLORS.length] }}/>)}</div>
                </div>;
              })}
            </div>
            <a className="text-link dashboard-state-link" href="#/regimes">查看回放<Icon name="arrow" size={16}/></a>
          </DashboardWidget>;
          case 'documents': return <DashboardWidget key={id} {...frameProps(id)} action={<a className="dashboard-inline-link" href="#/data?tab=news">全部资讯<Icon name="arrow" size={14}/></a>}>
            <div className="dashboard-news">{documents.map(doc => <button type="button" key={doc.record_id} className="dashboard-news-row" onClick={() => setSelectedDocument(doc.record_id)}><span className="dashboard-news-title">{doc.title}</span><span className="dashboard-news-meta">{OVERVIEW_DOCUMENT_TYPE_LABELS[doc.metric] || doc.metric}{!!doc.date_known && <time dateTime={doc.business_date}>{doc.business_date}</time>}</span></button>)}</div>
          </DashboardWidget>;
          case 'shortcuts': return <DashboardWidget key={id} {...frameProps(id)}><nav className="dashboard-quick-links" aria-label="市场快捷入口">{MARKET_SHORTCUTS.map(link => <a key={link.title} href={link.href}><span className={`shortcut-icon shortcut-${link.color}`}><Icon name={link.icon} size={15}/></span><span>{link.title}</span><Icon name="chevron" size={13}/></a>)}</nav></DashboardWidget>;
          case 'tools': return <DashboardWidget key={id} {...frameProps(id)}><nav className="dashboard-tools" aria-label="研究和数据工具"><a href="#/features"><Icon name="activity" size={15}/>市场研究</a><a href="#/regimes"><Icon name="play" size={15}/>历史回放</a><a href="#/quality"><Icon name="database" size={15}/>数据管理</a><a href="#/lineage"><Icon name="branch" size={15}/>数据溯源</a><a href="#/api"><Icon name="code" size={15}/>API 访问</a></nav></DashboardWidget>;
          default: return null;
        }
  };
  return <>
    <div className="overview-heading dashboard-heading">
      <PageHead title="市场总览"/>
      <div className="head-actions">
        {hasData && <Button icon="download" onClick={exportReport}>导出快照</Button>}
        <Button variant={editing ? 'primary' : 'neutral'} icon={editing ? 'check' : 'edit'} onClick={() => setEditing(value => !value)} aria-expanded={editing} aria-controls="dashboard-editor">{editing ? '完成编辑' : '自定义看板'}</Button>
      </div>
    </div>
    {editing && <section className="dashboard-editor" id="dashboard-editor" aria-label="管理看板卡片">
      <div className="dashboard-editor-head"><strong>添加或移除卡片</strong><button type="button" className="dashboard-reset" onClick={() => setResetOpen(true)}>恢复默认布局</button></div>
      <div className="dashboard-picker">{DASHBOARD_WIDGETS.map(definition => {
        const active = widgets.includes(definition.id);
        return <button type="button" key={definition.id} className={`dashboard-picker-item ${active ? 'is-added' : ''}`} aria-pressed={active} aria-label={`${active ? '移除' : '添加'}${definition.title}卡片`} onClick={() => active ? removeWidget(definition.id) : addWidget(definition.id)}><Icon name={definition.icon} size={16}/><span>{definition.title}</span><Icon name={active ? 'check' : 'plus'} size={15}/></button>;
      })}</div>
    </section>}
    {pending > 0 && <div className="load-track dashboard-load-track" role="status" aria-label="正在获取看板数据"><span/></div>}
    {errors.length > 0 && <div className="load-error" role="status"><Icon name="info" size={16}/><span>{hasData ? '部分数据暂时无法加载' : '数据暂时无法加载'}</span><Info label="查看未加载的数据">{Array.from(new Set(errors)).join('、')}</Info><Button variant="ghost" icon="refresh" onClick={() => setRevision(value => value + 1)} busy={pending > 0}>重试</Button></div>}
    <div className="dashboard-grid" aria-label="我的市场看板">
      {terminalBands.map((band, index) => {
        if (band.full) return renderWidget(band.full);
        const columns = (['left', 'center', 'right'] as const)
          .map(slot => ({ slot, items: band[slot] }))
          .filter(col => col.items.length > 0);
        return <div className="dashboard-column-group" data-columns={columns.length} key={index}>
          {columns.map(col => <div className={`dashboard-column dashboard-slot-${col.slot}`} key={col.slot}>
            {col.items.map(renderWidget)}
          </div>)}
        </div>;
      })}
    </div>
    {pending === 0 && visible.length === 0 && <div className="dashboard-empty"><Icon name="grid" size={22}/><strong>{widgets.length ? '当前没有可展示的数据' : '看板尚未添加卡片'}</strong><button type="button" onClick={() => setEditing(true)}>管理卡片<Icon name="arrow" size={14}/></button></div>}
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
