import { replayHash } from '../config/navigation';
import { ReplayTimeline } from '../features/replay/ReplayTimeline';
import { Input } from '../components/ui/input';
import { NativeSelect } from '../components/ui/native-select';
import { Table } from '../components/ui/table';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Card, Field, Info, Stat } from '../components/ui';
import { TimeChart } from '../components/charts';
import { ModelFeatures } from '../features/replay/EvidencePanel';
import { evidenceLink } from '../features/replay/evidence';
import { read } from '../services/replay';
import { STATIC_MODELS, loadStaticModel } from '../services/modelOutput';
import { watchReplay } from '../services/replayStream';
import { sessionLabel, modelLabel, regimeName, regimeProbability, regimeExplanation, riskWatchStatus, modelFrom, sessionFrom, isPercentFeature, offlineOnly, preferredModel, featureTitle, statusTitle, type Session, type Model, type Snapshot } from '../features/replay/model';
import { pages } from '../services/pagedApi';
import { downloadCsv } from '../lib/files';
import { percent } from '../lib/format';
import { isFiniteNumber, isRecord, isDate } from '../lib/validation';
import { PRIMARY_SERIES_COLOR, STATE_COLORS } from '../styles/palette';
import { readSessionSelection as loadStored, writeSessionSelection as saveStored } from '../lib/sessionStorage';

const sessionKey = 'hs300-replay-session';
const modelKey = 'market-replay-model-v2';
function readReplayLink() {
  const query = new URLSearchParams(location.hash.split('?')[1]);
  return { date: query.get('date') ?? '', asset: query.get('asset') ?? '', model: query.get('model') ?? '', session: query.get('session') ?? '' };
}
function replaceReplayLink(model:string, session?:string, date?:string) {
  history.replaceState(history.state,'',replayHash(location.hash,model,session,date));
}

const stateColors = STATE_COLORS;
function RiskHistory({rows, selected, onSelect, session}: { session?:Session;
  rows: Snapshot['rows']; selected: Snapshot['rows'][number]; onSelect: (date: string) => void;
}) {
  const events = rows.flatMap(row => row.risk_watch?.event
    ? [{ day: row.business_date, watch: row.risk_watch }] : []);
  const current = selected.risk_watch;
  const watch = current ?? events[0]?.watch;
  if (!watch) return null;
  return <Card title="回撤临界观察" action={<Info label="回撤临界观察口径">
    以近 {watch.window} 个交易日最高收盘价计算回撤。警戒线随此前波动调整。回撤扩大并达到警戒线、尚未达到 {percent(watch.limit)} 风险线时，当轮首次触发后冷却 {watch.cooldown} 个交易日。观察信号无法确定后续是否继续下跌。
  </Info>}>
    {current && <div className="replay-risk-status">
      <span>{selected.business_date}</span>
      <span>回撤 {percent(current.drawdown)}</span>
      <span>警戒线 {percent(current.threshold)}</span>
      <strong>{riskWatchStatus(current)}</strong>
    </div>}
    {events.length === 0 ? <div className="card-inner">本区间无新增观察信号</div> :
      <div className="table-scroll research-detail-table">
        <Table className="data-table" aria-label="回撤临界观察记录">
          <thead><tr>
            <th>首次触发日</th><th className="numeric">{watch.window} 日回撤</th>
            <th className="numeric">当日警戒线</th><th className="numeric">风险线</th>{session && <th>依据</th>}
          </tr></thead>
          <tbody>{events.reverse().map(({day, watch}) =>
            <tr key={day} data-risk-watch={day}>
              <td><button className="text-link" type="button" aria-current={day === selected.business_date ? 'date' : undefined}
                onClick={() => onSelect(day)}>{day}</button></td>
              <td className="numeric" title={String(watch.drawdown)}>{percent(watch.drawdown)}</td>
              <td className="numeric" title={String(watch.threshold)}>{percent(watch.threshold)}</td>
              <td className="numeric" title={String(watch.limit)}>{percent(watch.limit)}</td>{session && <td><a className="text-link" href={evidenceLink(session,"trace",day)}>溯源</a></td>}
            </tr>)}</tbody>
        </Table>
      </div>}
  </Card>;
}

function RallyHistory({rows, onSelect, session}: {session?:Session;rows: Snapshot['rows']; onSelect: (date: string) => void}) {
  const events = rows.filter(row => row.warning?.event);
  const last = rows.at(-1)?.warning;
  if (!last) return null;
  return <Card title="涨幅异常观察" action={<Info label="异常观察口径">
    根据训练期分布观察 5、20、120 个交易日的变动。强度达到 1 倍阈值时触发一次，连续超阈不重复提醒，冷却 {last.cooldown} 个交易日。该信号只表示近期涨幅异常，不能据此判断熊市或未来下跌概率。
  </Info>}>
    {events.length === 0 ? <div className="card-inner">本区间无新增观察信号</div> :
      <div className="table-scroll"><Table className="data-table"><thead><tr>
        <th>首次触发日</th><th>观察期</th><th className="numeric">{last.metric === 'yield' ? '收益率下降' : '涨幅'}</th><th className="numeric">阈值倍数</th>{session && <th>依据</th>}
      </tr></thead><tbody>{events.slice().reverse().map(row => {
        const watch = row.warning!;
        return <tr key={row.business_date} data-watch={row.business_date}>
          <td><button className="text-link" type="button" onClick={()=>onSelect(row.business_date)}>{row.business_date}</button></td>
          <td>{watch.window} 个交易日</td>
          <td className="numeric" title={String(watch.change)}>{watch.metric === 'yield' ? watch.change.toFixed(2)+' bp' : (100*watch.change).toFixed(2)+'%'}</td>
          <td className="numeric" title={String(watch.score)}>{watch.score.toFixed(2)} ×</td>{session && <td><a className="text-link" href={evidenceLink(session,"trace",row.business_date)}>溯源</a></td>}
        </tr>;
      })}</tbody></Table></div>}
  </Card>;
}

export default function LiveReplay({ section }: { section: string }): React.ReactElement {
  const [link, setLink] = useState(readReplayLink);
  const [id, setId] = useState(() => link.session || (link.asset ? '' : loadStored(sessionKey)));
  const [modelId, setModelId] = useState('');
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [models, setModels] = useState<Model[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [historyError, setHistoryError] = useState<{ sessionId: string; message: string }>();
  const [reload, setReload] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [staticSnapshot, setStaticSnapshot] = useState<Snapshot>();
  const [staticBusy, setStaticBusy] = useState(false);
  const [researchRange, setResearchRange] = useState<{ from?: string; to?: string }>({});
  const [replayRange, setReplayRange] = useState<{ from?: string; to?: string }>({});
  const [rate, setRate] = useState(5);
  const [date, setDate] = useState('');
  const quoteHeader = useRef<HTMLDivElement>(null);
  function chooseDay(day:string) {
    setSelectionNote('');setDate(day);
    replaceReplayLink(modelId,session?.session_id,day);
  }
  function inspectObservation(day: string) {
    chooseDay(day);
    quoteHeader.current?.scrollIntoView?.({block: 'center'});
  }
  const [selectionNote,setSelectionNote]=useState('');
  function switchReplay(next:string,record?:string) {
    setSelectionNote(date ? '已切换回放，交易日重置为最新。' : '');
    replaceReplayLink(next,record);
    if (models.some(item=>item.model_id===next)) saveStored(modelKey,next);
    setCreating(false);setModelId(next);setId(record || '');setDate('');setActionError('');
  }
  const [creating,setCreating]=useState(false);
  const [filter,setFilter]=useState('');
  const [featureKey, setFeatureKey] = useState('momentum_20d');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const selection = useRef({ modelId, id }); selection.current = { modelId, id };
  const createRequest = useRef<AbortController | undefined>(undefined);
  const sessionRevision = useRef(0);
  const pendingSessions = useRef(new Map<string, Session>());
  const archives = offlineOnly(models, STATIC_MODELS);
  const staticModel = archives.find(item => item.model_id === modelId);
  const model: Model | undefined = models.find(item => item.model_id === modelId) ?? staticModel;
  const isStatic = Boolean(staticModel);
  const relevantSessions = sessions.filter(item => item.model_id === modelId);
  const session = relevantSessions.find(item => item.session_id === id);
  const isResearch = section === 'features';
  const range = isResearch ? researchRange : isStatic || creating ? replayRange : {};
  const setRange = isResearch ? setResearchRange : setReplayRange;
  const isReplay = section === '历史回放';

  useEffect(() => {
    const navigate = (event:HashChangeEvent) => {
      const previous=new URLSearchParams(event.oldURL.split('#')[1]?.split('?')[1]);
      setCreating(false);
      const next = readReplayLink();
      if(Object.entries(next).every(([key,value])=>value===(previous.get(key)??''))) return;
      setLink(next); setModelId(''); setId(next.session);
    };
    window.addEventListener('hashchange', navigate);
    return () => { createRequest.current?.abort(); window.removeEventListener('hashchange', navigate); };
  }, []);
  useEffect(() => { setResearchRange({}); setReplayRange({}); setDate(''); setActionError(''); setFeatureKey(isStatic ? 'close' : 'momentum_20d'); }, [modelId, id, isStatic]);

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const revision = sessionRevision.current;
      try {
        const [status, available, list] = await Promise.all([
          read<unknown>('stream/status', signal),
          pages<unknown>('api/v1/models', signal),
          pages<unknown>('api/v1/stream/sessions', signal),
        ]);
        if (signal.aborted) return;
        if (!isRecord(status) || typeof status.ready !== 'boolean') throw new Error('Invalid stream status');
        const apiModels = available.flatMap(item => modelFrom(item) ?? [])
          .sort((a, b) => b.model_id.localeCompare(a.model_id));
        const validSessions = list.flatMap(item => sessionFrom(item) ?? []);
        setModels(apiModels);
        setCatalogLoaded(true);
        setReady(status.ready === true);
        // Ignore a list requested before a newly acknowledged creation. Keep its real
        // POST response until a subsequent list has acknowledged that session as well.
        if (revision === sessionRevision.current) {
          for (const item of validSessions) pendingSessions.current.delete(item.session_id);
          setSessions([...new Map([...pendingSessions.current.values(), ...validSessions].map(item => [item.session_id, item])).values()]);
        }
        const archives = offlineOnly(apiModels, STATIC_MODELS);
        setModelId(current => {
          if (apiModels.some(item => item.model_id === current) || archives.some(item => item.model_id === current)) return current;
          if (archives.some(item=>item.model_id===link.model)) return link.model;
          return preferredModel(apiModels, link.asset, link.model, loadStored(modelKey))?.model_id ?? '';
        });
        setError('');
      } catch {
        if (!signal.aborted && revision === sessionRevision.current) {
          setReady(false);
          setError('回放服务暂时无法连接');
        }
      } finally {
        if (!signal.aborted) timer = setTimeout(refresh, 15000);
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [reload, link]);

  useEffect(() => {
    if (!staticModel) return;
    const controller = new AbortController();
    const { signal } = controller;
    setStaticBusy(true);
    setStaticSnapshot(undefined);
    loadStaticModel(staticModel, signal)
      .then(data => {
        if (!signal.aborted) setStaticSnapshot({ sessionId: data.modelId, rows: data.rows, observations: data.observations });
      })
      .catch(() => { if (!signal.aborted) setActionError('静态模型数据加载失败'); })
      .finally(() => { if (!signal.aborted) setStaticBusy(false); });
    return () => controller.abort();
  }, [staticModel, reload]);

  useEffect(() => {
    if (!modelId || isStatic) return;
    setId(current => sessions.some(item => item.session_id === current && item.model_id === modelId)
      ? current : sessions.find(item => item.model_id === modelId)?.session_id || '');
  }, [modelId, sessions, isStatic]);

  const selectedSessionId = session?.session_id;
  useEffect(()=>{
    if (!modelId || !/^#\/(features|regimes)(\?|$)/.test(location.hash)) return;
    const requested=readReplayLink();
    if (!requested.model && !requested.asset && !requested.session && !requested.date)
      replaceReplayLink(modelId,selectedSessionId);
  },[modelId,selectedSessionId]);
  useEffect(() => {
    const requested = readReplayLink();
    setSnapshot(undefined); setDate((requested.session === selectedSessionId || (isStatic && requested.model===modelId)) && isDate(requested.date) ? requested.date : ''); setHistoryError(undefined);
    if (!session || !selectedSessionId) return;
    const id = selectedSessionId;
    saveStored(sessionKey, id);
    return watchReplay(session, {
      snapshot: value => { setSnapshot(value); setHistoryError(undefined); },
      session: updated => {
        if (pendingSessions.current.has(id)) pendingSessions.current.set(id, updated);
        setSessions(old => old.map(item => item.session_id === id ? updated : item));
      },
      failure: cause => {
        setHistoryError({ sessionId: id, message: '回放记录读取失败' });
        if (isRecord(cause) && cause.status === 404) {
          pendingSessions.current.delete(id);
          setSessions(old => old.filter(item => item.session_id !== id));
        }
      },
    });
  }, [selectedSessionId, reload, link, isStatic, modelId]);

  const activeSnapshot = isStatic
    ? (staticSnapshot?.sessionId === modelId ? staticSnapshot : undefined)
    : (snapshot?.sessionId === selectedSessionId ? snapshot : undefined);
  const allRows = activeSnapshot?.rows ?? [];
  const observations = activeSnapshot?.observations ?? [];
  const dataStart = allRows[0]?.business_date ?? '';
  const dataEnd = allRows.at(-1)?.business_date ?? '';
  const from = range.from ?? session?.start_date ?? model?.replay_start ?? dataStart;
  const to = range.to ?? session?.end_date ?? model?.replay_end ?? dataEnd;
  const invalidRange = Boolean(from) !== Boolean(to) || Boolean(from && to && (!isDate(from) || !isDate(to) || from > to || (model?.replay_start && from < model.replay_start) || (model?.replay_end && to > model.replay_end)));
  const previewing = isReplay && creating && !isStatic;
  const rows = (!previewing && invalidRange) || !model || (!session && !isStatic) ? [] : allRows.filter(row => previewing || ((!from || row.business_date >= from) && (!to || row.business_date <= to)));
  const featureRows = (!previewing && invalidRange) || !model || (!session && !isStatic) ? [] : observations.filter(row => previewing || ((!from || row.business_date >= from) && (!to || row.business_date <= to)));
  const featureMap = useMemo(() => new Map(observations.map(row => [row.business_date, row.features])), [observations]);
  const featureKeys = [...new Set(featureRows.flatMap(row => Object.keys(row.features).filter(key => isFiniteNumber(row.features[key]))))];
  const selectedKey = featureKeys.includes(featureKey) ? featureKey : featureKeys[0] || '';
  const featureSeries = featureRows.filter(row => isFiniteNumber(row.features[selectedKey]));
  const featureValues = featureSeries.map(row => row.features[selectedKey]);
  const knownPercent = isPercentFeature(selectedKey);
  const formatFeature = (value: number, key = selectedKey) => isPercentFeature(key) ? percent(value) : value.toLocaleString('zh-CN', { maximumFractionDigits: 6 });
  const selected = rows.find(row => row.business_date === date) || rows.at(-1);
  const dayFeatures = selected ? featureMap.get(selected.business_date) : undefined;
  const probabilities = Array.isArray(selected?.probabilities) ? selected.probabilities : [];
  const selectedProbability = selected ? probabilities[selected.state_id] : undefined;
  const until = selected ? rows.filter(row => row.business_date <= selected.business_date) : [];
  const changes = until.filter((row, index) => !index || until[index - 1].state_id !== row.state_id);
  const since = changes.at(-1)?.business_date;
  const streak = since ? until.filter(row => row.business_date >= since).length : undefined;
  const running = sessions.some(item => ['QUEUED', 'RUNNING', 'PAUSED', 'DRAINING'].includes(item.status));
  const states = [...new Map(rows.map(row => [row.state_id, regimeName(row.state_name)])).entries()];
  const profileKeys = featureKeys.filter(key => /(^|_)(momentum_20d|volatility_20d|drawdown_60d)$/.test(key)).slice(0, 3);
  const shortcuts = [...new Set([...profileKeys,...featureKeys])].slice(0,3);

  async function create() {
    if (!model || isStatic || !ready || busy || createRequest.current || running || invalidRange) return;
    const controller = new AbortController();
    createRequest.current = controller;
    const requestedModel = model.model_id;
    setBusy(true); setActionError('');
    try {
      const response = await read<unknown>('stream/sessions', controller.signal, { model_id: requestedModel, rate, ...(from && to ? { from, to } : {}) });
      if (controller.signal.aborted) return;
      const item = sessionFrom(response);
      if (!item || item.model_id !== requestedModel) throw new Error('回放创建响应格式异常，请刷新记录确认');
      sessionRevision.current += 1;
      pendingSessions.current.set(item.session_id, item);
      setSessions(old => [item, ...old.filter(existing => existing.session_id !== item.session_id)]);
      if (selection.current.modelId === requestedModel) {
        replaceReplayLink(requestedModel,item.session_id); saveStored(modelKey, requestedModel);
        setId(item.session_id); setDate(''); setCreating(false);
      }
    } catch (cause) { if (!controller.signal.aborted) setActionError(cause instanceof Error ? cause.message : '回放启动失败'); }
    finally { createRequest.current = undefined; if (!controller.signal.aborted) setBusy(false); }
  }

  const dateFields=<div className="replay-range"><Field label="开始日期"><Input type="date" value={from} min={model?.replay_start} max={model?.replay_end} disabled={busy} onChange={event => { setRange(current => ({ ...current, from: event.target.value })); }}/></Field>
          <Field label="结束日期"><Input type="date" value={to} min={model?.replay_start} max={model?.replay_end} disabled={busy} onChange={event => { setRange(current => ({ ...current, to: event.target.value })); }}/></Field></div>;
  const visibleError = actionError || error || (historyError?.sessionId === id ? historyError.message : '');

  return <div className="research-page">
    {(catalogLoaded || error) && <div className="research-controls">
      <div className={'research-controls-fields'+(!isReplay && !isResearch?' model-selector':'')}>
        <Field label="研究标的与版本" hint={model ? model.model_id+(session?' · '+session.session_id+' · '+statusTitle(session.status):'') : undefined}><NativeSelect value={modelId} disabled={busy} onChange={event=>switchReplay(event.target.value)}>
          {!modelId && <option value="" disabled>{link.asset ? link.asset + '暂无在线模型' : '选择研究标的'}</option>}
          {models.map(item => <option key={item.model_id} value={item.model_id}>{modelLabel(item,models)}</option>)}
          {archives.map(item => <option key={item.model_id} value={item.model_id}>{item.asset_id}（静态存档）</option>)}
        </NativeSelect></Field>
        {(isReplay || isResearch) && relevantSessions.length > 0 && <Field label="回放记录"><NativeSelect value={id} disabled={busy} onChange={event=>switchReplay(modelId,event.target.value)}>
          {relevantSessions.map(item => <option key={item.session_id} value={item.session_id}>{sessionLabel(item)}</option>)}
        </NativeSelect></Field>}
        {isReplay && !isStatic && <Button disabled={busy} aria-expanded={creating} onClick={()=>{setCreating(!creating);setRange({});setActionError('');}}>{creating?'取消新建':'新建回放'}</Button>}
        {(isResearch || (isReplay && isStatic)) && dateFields}
      </div>
      {isStatic && <Badge tone="amber">{staticBusy ? '读取存档中' : '静态存档'}</Badge>}
    </div>}
    {isReplay && creating && !isStatic && <section aria-label="新建回放" className="research-controls">
      <div className="research-controls-fields">
        {dateFields}
        <Field label="回放速率" hint="每秒发送观测数的上限，实际速度还受计算和落库影响。">
          <NativeSelect value={rate} disabled={busy} onChange={event => setRate(Number(event.target.value))}>
            {[1, 5, 20, 100, 500, 1000, 5000, 20000, 200000].map(n => <option key={n} value={n}>{n} 条/秒</option>)}
          </NativeSelect>
        </Field>
      </div>
      <Button variant="primary" icon="play" busy={busy} disabled={!model || !ready || running || invalidRange}
        title={!ready ? '回放服务尚未就绪' : running ? '已有回放任务正在执行' : undefined} onClick={() => { void create(); }}>启动回放</Button>
    </section>}
    {selectionNote && <small role="status">{selectionNote}</small>}
    {date && activeSnapshot && !rows.some(row=>row.business_date===date) && <small role="status">当前记录中没有该交易日，显示区间内最新数据。</small>}
    {!error && catalogLoaded && !model && <p role="status">{link.asset ? '该标的暂无在线模型' : '暂无在线模型'}{archives.length > 0 && '，可手动查看历史存档'}。</p>}
    {!error && isReplay && model && !isStatic && !ready && <p role="status">回放服务尚未就绪，正在自动重试。</p>}
    {invalidRange && (isReplay || isResearch) && <p role="alert" className="research-error">请选择模型可回放范围内的完整日期区间。</p>}
    {visibleError && <div className="research-error" role="alert"><span>{visibleError}</span><Button variant="ghost" icon="refresh" onClick={() => { setActionError(''); setReload(value => value + 1); }}>重试</Button></div>}

    {isReplay && session && !isStatic && <div className="replay-session-status" role="status">
      <Badge tone={session.status === 'FAILED' ? 'red' : session.status === 'COMPLETED' ? 'green' : 'amber'} dot>{statusTitle(session.status)}</Badge>
      {isFiniteNumber(session.result_count) && isFiniteNumber(session.expected_results) && <span>已回放 <strong>{session.result_count} / {session.expected_results}</strong> 个交易日</span>}
      {isFiniteNumber(session.warmup_count) && isFiniteNumber(session.warmup_required) && session.warmup_count < session.warmup_required && <span>预热 {session.warmup_count} / {session.warmup_required}</span>}
      {session.error && <span className="negative">{session.error}</span>}
    </div>}

    {isReplay && selected && <>
      <Card className="replay-main-card">
        <div className="replay-quote-head" ref={quoteHeader}>
          <div><span className="research-eyebrow">{model?.asset_id}</span><h2 title={selected.close}>{Number(selected.close).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}</h2><Badge tone="amber">{regimeName(selected.state_name)}</Badge> <Info label="市场状态与概率口径">{regimeExplanation(model?.feature_version)}</Info></div>
          <Field label="交易日"><NativeSelect value={rows.some(row => row.business_date === date) ? date : ''} onChange={event => chooseDay(event.target.value)}>
            <option value="">最新交易日</option>{rows.map(row => <option key={row.business_date}>{row.business_date}</option>)}
          </NativeSelect></Field>
        </div>
        <ReplayTimeline rows={rows} observations={featureRows} metric={selectedKey} date={selected.business_date} onPick={chooseDay}/>
        <div className="replay-state-strip" aria-label="每日市场状态">{rows.map(row => <span key={row.business_date} style={{ background: stateColors[row.state_id % stateColors.length] }} title={`${row.business_date} · ${regimeName(row.state_name)}`}/>)}</div>
        <div className="research-chart-foot"><div className="research-legend">{states.map(([stateId, name]) => <span key={stateId}><i style={{ background: stateColors[stateId % stateColors.length] }}/>{name}</span>)}</div>{session && <a className="text-link" href={evidenceLink(session,"trace",selected.business_date)}>当日溯源</a>}<span>{selected.business_date}</span></div>
      </Card>
      <div className="stats-grid replay-stat-grid">
        <Stat label="模型判断的市场状态" value={regimeName(selected.state_name)}/>
        {isFiniteNumber(selectedProbability) && <Stat label="状态归属概率" value={regimeProbability(selectedProbability, 2)}/>}
        {streak !== undefined && <Stat label="连续交易日" value={streak}/>}
        <Stat label="区间状态切换" value={Math.max(0, changes.length - 1)}/>
      </div>
      <RiskHistory session={session} rows={rows} selected={selected} onSelect={inspectObservation}/>
      <RallyHistory session={session} rows={rows} onSelect={inspectObservation}/>
      <details><summary>状态变化、当日特征与区间表现</summary>
      <div className="two-col research-columns">
        {changes.length > 0 && <Card title="状态变化"><div className="table-scroll"><Table className="data-table"><thead><tr><th>起始日期</th><th>市场状态</th></tr></thead><tbody>{changes.map(row => <tr key={row.business_date}><td>{row.business_date}</td><td><span className="research-state-label"><i style={{ background: stateColors[row.state_id % stateColors.length] }}/>{regimeName(row.state_name)}</span></td></tr>)}</tbody></Table></div></Card>}
        {dayFeatures && Object.values(dayFeatures).some(isFiniteNumber) && <Card title="当日特征" action={<Info label="特征数值口径">后端返回的特征原值，未在浏览器重新估计。</Info>}>
          <dl className="key-values research-feature-values">{Object.entries(dayFeatures).filter(([, value]) => isFiniteNumber(value)).map(([key, value]) => <div key={key} data-feature={key}><dt>{featureTitle(key)}</dt><dd title={String(value)}>{value.toFixed(6)}</dd></div>)}</dl>
          {probabilities.some(isFiniteNumber) && <div className="replay-probabilities">{probabilities.map((value, index) => isFiniteNumber(value) && <span key={index}><i style={{ background: stateColors[index % stateColors.length] }}/>{regimeName(model?.state_names?.[index]) || states.find(([stateId]) => stateId === index)?.[1] || `状态 ${index}`} <b>{regimeProbability(value, 2)}</b></span>)}</div>}
        </Card>}
      </div>
      {states.length > 0 && <Card title="区间表现" action={<Info label="区间表现口径">按市场状态汇总区间内的交易日；特征展示该状态完整观测的算术平均值。</Info>}>
        <div className="table-scroll"><Table className="data-table"><thead><tr><th>市场状态</th><th className="numeric">交易日数</th>{profileKeys.map(key => <th key={key} className="numeric">{featureTitle(key)}</th>)}</tr></thead>
          <tbody>{states.map(([stateId, name]) => { const group = rows.filter(row => row.state_id === stateId); return <tr key={stateId}><td><span className="research-state-label"><i style={{ background: stateColors[stateId % stateColors.length] }}/>{name}</span></td><td className="numeric">{group.length}</td>{profileKeys.map(key => { const values = group.map(row => featureMap.get(row.business_date)?.[key]).filter(isFiniteNumber); return <td key={key} className="numeric">{values.length === group.length ? formatFeature(values.reduce((sum, value) => sum + value, 0) / values.length, key) : null}</td>; })}</tr>; })}</tbody>
        </Table></div>
      </Card>}
      </details>
    </>}

    {isResearch && featureRows.length > 0 && featureKeys.length > 0 && <>
      <div className="feature-toolbar"><div className="research-feature-nav" role="group" aria-label="研究特征">{shortcuts.map(key => <button key={key} type="button" className={key === selectedKey ? 'selected' : ''} aria-pressed={key === selectedKey} onClick={() => setFeatureKey(key)}>{featureTitle(key)}</button>)}</div>
      <details>
        <summary>全部特征（{featureKeys.length}）{!shortcuts.includes(selectedKey) && featureTitle(selectedKey)}</summary>
        <Input type="search" aria-label="搜索特征" placeholder="搜索名称或原始字段" value={filter} onChange={e=>setFilter(e.target.value)}/>
        <div className="research-feature-nav">{featureKeys.filter(key=>(key+featureTitle(key)).toLowerCase().includes(filter.trim().toLowerCase())).map(key=>
          <button key={key} type="button" aria-pressed={key===selectedKey} onClick={e=>{setFeatureKey(key);const menu=e.currentTarget.closest('details')!;menu.open=false;menu.querySelector('summary')?.focus();}}>{featureTitle(key)}</button>)}</div>
      </details></div>
      {featureValues.length > 0 && <>
        <Card title={featureTitle(selectedKey)} className="research-history-card" action={<div className="row-actions"><div className="research-view-switch" role="group" aria-label="特征展示方式"><button type="button" aria-pressed={view === 'chart'} className={view === 'chart' ? 'selected' : ''} onClick={() => setView('chart')}>走势</button><button type="button" aria-pressed={view === 'table'} className={view === 'table' ? 'selected' : ''} onClick={() => setView('table')}>明细</button></div><Button icon="download" variant="ghost" onClick={() => downloadCsv('市场研究-特征.csv', ['日期', '标的', '特征', '原始数值'], featureSeries.map(row => [row.business_date, model?.asset_id || '', featureTitle(selectedKey), row.features[selectedKey]]))}>导出</Button></div>}>
          <div className="feature-summary">
            <span>最新数值 <strong>{formatFeature(featureValues.at(-1)!)}</strong> <time>{featureSeries.at(-1)?.business_date}</time></span>
            {featureValues.length>1 && <span>区间变化 <strong>{((featureValues.at(-1)!-featureValues[0])*(knownPercent?100:1)).toLocaleString('zh-CN',{maximumFractionDigits:6})}</strong>{knownPercent?' 个百分点':''}</span>}
          </div>
          {view === 'chart' ? <div className="card-inner"><TimeChart labels={featureSeries.map(row => row.business_date)} series={[{ name: featureTitle(selectedKey), values: featureValues.map(value => knownPercent ? value * 100 : value), color: PRIMARY_SERIES_COLOR }]} height={320} unit={knownPercent ? '%' : ''}/></div> : <div className="table-scroll research-detail-table"><Table className="data-table"><thead><tr><th>交易日</th><th className="numeric">{featureTitle(selectedKey)}</th><th>市场状态</th></tr></thead><tbody>{featureSeries.map(row => <tr key={row.business_date}><td>{row.business_date}</td><td className="numeric">{formatFeature(row.features[selectedKey])}</td><td>{regimeName(rows.find(state => state.business_date === row.business_date)?.state_name)}</td></tr>)}</tbody></Table></div>}
        </Card>
        <details><summary>统计与来源</summary>
          {session && selected && <a className="text-link" href={evidenceLink(session,'catalog',selected.business_date)}>特征目录</a>}
          <p className="muted">{model?.asset_id} · {model?.model_id} · {selectedKey}</p>
          <div className="stats-grid research-stat-grid">
          <Stat label="区间均值" value={formatFeature(featureValues.reduce((sum, value) => sum + value, 0) / featureValues.length)}/>
          <Stat label="区间最高" value={formatFeature(featureValues.reduce((maximum, value) => Math.max(maximum, value)))}/>
          <Stat label="区间最低" value={formatFeature(featureValues.reduce((minimum, value) => Math.min(minimum, value)))}/>
        </div>
        </details>
      </>}
    </>}

    {!isReplay && !isResearch && model && <Card title={model.asset_id} className="research-model-card">
      {(model.training_end || (model.replay_start && model.replay_end) || model.feature_version) && <dl className="key-values">{model.training_end && <div><dt>{model.training_start?'训练区间':'训练截止'}</dt><dd>{model.training_start && model.training_start+' 至 '}{model.training_end}</dd></div>}{model.replay_start && model.replay_end && <div><dt>可回放区间</dt><dd>{model.replay_start} — {model.replay_end}</dd></div>}{model.feature_version && <div><dt>特征版本</dt><dd>{model.feature_version}</dd></div>}</dl>}
      {!!model.feature_names.length && <ModelFeatures model={model} session={isStatic?undefined:session}/>}
      <details className="research-model-details"><summary>模型标识</summary><code>{model.model_id}</code></details>
    </Card>}
  </div>;
}
