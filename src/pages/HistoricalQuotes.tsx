import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useCatalog, historyOptions, useComparison } from '../features/market/queries';
import { Input } from '../components/ui/input';
import { NativeSelect } from '../components/ui/native-select';
import { RetryNotice, LoadingStatus } from '../components/RequestStatus';
import React, { useEffect, useMemo, useState } from 'react';
import { FinancialReports } from '../features/financials/FinancialReports';
import type { Filing } from '../features/financials/model';
import { numberZh, signedPercent } from '../lib/format';
import { useLatestQuotes } from '../features/market/useLatestQuotes';
import { AssetNews, type AssetStory } from '../features/documents/Documents';
import { closeReturn, hasQuoteValue } from '../features/market/quotes';
import { Button, Card, IconButton, Modal, Tabs } from '../components/ui';
import { Icon } from '../components/Icon';
import MarketChart, { type Quote, type ChartWindow, type Peer } from '../components/MarketChart';
import { pages } from '../services/pagedApi';
import { downloadCsv } from '../lib/files';
import { useApp } from '../state/AppContext';
import { assetLabel, filingSecurity, searchAssets, visibleAssets, type MarketAsset } from '../features/market/assets';

type Session = { version?:string; session_id: string; start_date: string; end_date: string; result_count: number; model_id: string };
type StateRow = { business_date: string; state_name: string; state_id: number };

function detailTab() {
  const tab = new URLSearchParams(location.hash.split('?')[1]).get('detail');
  return tab && ['finance','state','news','data'].includes(tab) ? tab : 'price';
}
const assetFromLocation = () => new URLSearchParams(location.hash.split('?')[1] || '').get('asset') || '';
const hasValue = hasQuoteValue;

export default function HistoricalQuotes(): React.ReactElement {
  const app = useApp();
  const {data:catalog=[],isLoading:catalogLoading,isError:catalogError,refetch:reloadCatalog}=useCatalog();
  const [asset, setAsset] = useState(assetFromLocation);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [watchedOnly, setWatchedOnly] = useState(false);
  const [mobile,setMobile]=useState(()=>window.matchMedia?.('(max-width: 800px)').matches ?? false);
  const [collapsed,setCollapsed]=useState(mobile);
  useEffect(()=>{
    const screen=window.matchMedia?.('(max-width: 800px)');
    const resize=()=>{setMobile(screen.matches);setCollapsed(screen.matches);};
    screen?.addEventListener('change',resize);
    return ()=>screen?.removeEventListener('change',resize);
  },[]);
  const [tab,selectTab]=useState(detailTab);
  const [compare,setCompare]=useState(false);
  const [comparisonIds,setIds]=useState<string[]>([]);
  function setTab(next:string) {
    selectTab(next);
    const query = new URLSearchParams(location.hash.split('?')[1]);
    query.set('detail',next);
    if(next==='news' && tab!=='news'){
      history.replaceState({...history.state,chartWindow:windowRef.current,searchReturn:window.scrollY},'');
      location.hash='/data?'+query;
    }else history.replaceState(history.state,'','#/data?'+query);
  }
  const windowRef=React.useRef<ChartWindow>(history.state?.chartWindow ?? {preset:3});
  const assets = useMemo(() => visibleAssets(catalog, app.user), [catalog, app.user]);
  const current = asset ? assets.find(item => item.id === asset) : assets.find(item => item.id === '沪深300') || assets[0];
  const id = current?.id;
  const groups = Array.from(new Set(assets.map(item => item.group).filter(Boolean)));
  const filtered = searchAssets(assets, query).filter(item => (!group || item.group === group) &&
    (!watchedOnly || app.state.watchlist.includes(item.id)));
  const primary=useQuery(historyOptions(id??'',current?.metric??''));
  const latest=useLatestQuotes(collapsed?[]:filtered,!current || !primary.isPending);

  useEffect(() => {
    const sync = () => { setAsset(assetFromLocation()); selectTab(detailTab()); };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(()=>{
    if (group && !catalog.some(item=>item.group===group)) setGroup('');
  },[catalog,group]);

  function selectAsset(next: string) {
    setAsset(next);
    windowRef.current={...windowRef.current,picked:undefined};
    if (window.matchMedia?.('(max-width: 800px)').matches) setCollapsed(true);
    const parameters = new URLSearchParams(location.hash.split('?')[1] || '');
    parameters.set('tab', 'history');
    parameters.set('asset', next);
    history.replaceState({...history.state,chartWindow:windowRef.current}, '', '#/data?' + parameters);
  }

  const directory=!collapsed && <>
      <aside className="market-asset-panel" aria-label="资产列表">
        <div className="market-list-switch" role="group" aria-label="资产范围">
          <button type="button" className={!watchedOnly ? 'selected' : ''} aria-pressed={!watchedOnly} onClick={() => setWatchedOnly(false)}>全部</button>
          <button type="button" className={watchedOnly ? 'selected' : ''} aria-pressed={watchedOnly} onClick={() => setWatchedOnly(true)}>自选</button>
        </div>
        <label className="market-asset-search"><Icon name="search" size={17} /><Input type="search" aria-label="搜索资产" placeholder="搜索资产" value={query} onChange={event => setQuery(event.target.value)} /></label>
        {groups.length > 1 && <NativeSelect className="market-group-select" aria-label="资产类别" value={group} onChange={event => setGroup(event.target.value)}>
          <option value="">全部类别</option>{groups.map(name => <option key={name} value={name}>{name}</option>)}
        </NativeSelect>}
        <div className="asset-list-labels"><span>资产名称</span><span>最新值</span><span>涨跌幅</span></div>
        <div className="market-asset-list" onKeyDown={e=>{
          if(e.key!=='ArrowDown' && e.key!=='ArrowUp')return;
          const buttons=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
          const next=buttons[buttons.indexOf(e.target as HTMLButtonElement)+(e.key==='ArrowDown'?1:-1)];
          e.preventDefault();next?.focus();next?.click();
        }}>
          {Array.from(new Set(filtered.map(item => item.group))).map(name => <section key={name}>
            {!group && name && <h2 className="market-asset-group">{name}</h2>}
            {filtered.filter(item => item.group === name).map(item => {
              const quote=latest.data?.quotes.get(item.id);
              const pct=quote?.daily_return;
              return <button type="button" key={item.id} className={`market-asset-item ${id === item.id ? 'selected' : ''}`} aria-current={id === item.id ? 'true' : undefined} onClick={() => selectAsset(item.id)}>
              <span title={assetLabel(item)}>{query.trim()?assetLabel(item):item.name || item.id}</span>
              <span>{quote && hasValue(quote)?numberZh(quote.value!,4)+(item.metric==='yield'?'%':''):'—'}</span>
              <span className={pct==null?'':pct>0?'positive':pct<0?'negative':''}>{pct==null?'—':signedPercent(pct)}</span>
            </button>})}
          </section>)}
        </div>
      </aside>
      {!!latest.data?.failures.length && <RetryNotice message="部分报价读取失败" onRetry={latest.retry}/>}
  </>;
  return <>
    {catalogError && <RetryNotice message="资产目录暂时无法加载" onRetry={()=>reloadCatalog()}/>}
    {catalogLoading && !assets.length && <LoadingStatus message="正在加载"/>}
    {!!assets.length && <div className={'market-layout asset-workspace'+((collapsed || mobile)?' is-collapsed':'')}>
      <div className="asset-directory">
      <Button aria-expanded={!collapsed} onClick={()=>setCollapsed(!collapsed)}>{mobile?(current?.name || current?.id || '资产')+' · 更换':collapsed?'展开资产列表':'收起资产列表'}</Button>
      {mobile && directory ? <Modal drawer title="更换资产" onClose={()=>setCollapsed(true)}>
        <div className="asset-workspace asset-directory">{directory}</div>
      </Modal> : directory}
      </div>
      {current ? <AssetDetail history={primary} key={current.id} current={current} assets={assets} tab={tab==='finance' && !filingSecurity(current)?'price':tab}
        compare={compare && current.metric==='close'} setCompare={setCompare} ids={comparisonIds.filter(peer=>peer!==id && current.metric==='close')} setIds={setIds} setTab={setTab} windowRef={windowRef}/> : <p>当前资产不在可用目录中，请重新选择。</p>}
    </div>}
  </>;
}

function AssetDetail({history,current,assets,windowRef,tab,setTab,compare,setCompare,ids,setIds}:{
  history:UseQueryResult<Quote[]>;
  compare:boolean;setCompare:(v:boolean)=>void;ids:string[];setIds:(v:string[])=>void;
  current:MarketAsset; assets:MarketAsset[]; windowRef:React.MutableRefObject<ChartWindow>;
  tab:string; setTab:(value:string)=>void;
}) {
  const app=useApp();
  const {id,metric}=current;
  const security=filingSecurity(current);
  const [stories,setStories]=useState<AssetStory[]>();
  const [filings,setFilings]=useState<Filing[]>([]);
  const comparison=useComparison(history.isPending?[]:ids);
  const peerLoading=comparison.loading;
  const peerError=comparison.errors.length?'对比行情加载失败':'';
  const peers=useMemo<Peer[]>(()=>comparison.items.filter(item=>item.rows.some(hasValue))
    .map(({id:name,rows})=>({name,rows})),[comparison.items]);
  const events=useMemo(()=>[
    ...(stories ?? []).flatMap(s=>s.date_known && s.business_date?[{date:s.business_date,title:s.title || '相关资讯',kind:'讯'}]:[]),
    ...filings.map(f=>({date:f.filing_date,title:f.title,kind:'报'}))
  ],[stories,filings]);
  const loading=history.isFetching;
  const error=history.isError?'行情暂时无法加载':'';
  const [sessions, setSessions] = useState<Session[]>([]);
  const [session, setSession] = useState('');
  const [stateDetails,setStateDetails]=useState(false);
  const [states, setStates] = useState<StateRow[]>([]);
  const [overlayError, setOverlayError] = useState('');
  const [overlayReload, setOverlayReload] = useState(0);
  const rows = history.data??[];
  let lastIndex = rows.length-1;
  while(lastIndex>=0 && !hasValue(rows[lastIndex]))lastIndex--;
  const last = rows[lastIndex];
  const dailyReturn = metric==='close' && last ? closeReturn(rows.slice(Math.max(0,lastIndex-1),lastIndex+1)) : last?.daily_return;
  const change = dailyReturn != null && Number.isFinite(dailyReturn) ? dailyReturn * 100 : null;
  const label = metric === 'yield' ? '债券收益率' : '收盘价';



  useEffect(() => {
    if(history.isPending) return;
    setSessions([]);
    setStates([]);
    setOverlayError('');

    const controller = new AbortController();
    Promise.all([
      pages<Session>('api/v1/stream/sessions', controller.signal),
      pages<{ model_id: string; asset_id: string; model_version?: string }>('api/v1/models', controller.signal),
    ]).then(([available, models]) => {
      if (controller.signal.aborted) return;
      if (models.some(model => !model || typeof model.model_id !== 'string' || typeof model.asset_id !== 'string')) throw new Error('Invalid model metadata');
      const eligible = available.filter(item => {
        if (!item || typeof item.result_count !== 'number') throw new Error('Invalid replay metadata');
        return item.result_count > 0 && models.some(model => model.asset_id === id && model.model_id === item.model_id);
      });
      if (eligible.some(item => typeof item.session_id !== 'string' || typeof item.start_date !== 'string' || typeof item.end_date !== 'string')) throw new Error('Invalid replay metadata');
      const ordered=eligible.sort((a,b)=>b.end_date.localeCompare(a.end_date)).map(s=>({...s,version:models.find(m=>m.model_id===s.model_id)?.model_version}));
      setSessions(ordered);
      setSession(ordered[0]?.session_id || '');
    }).catch(() => { if (!controller.signal.aborted) setOverlayError('回放状态暂时无法加载'); });
    return () => controller.abort();
  }, [id, overlayReload, history.isPending]);

  useEffect(() => {
    setStates([]);
    if (!session) return;
    const controller = new AbortController();
    setOverlayError('');
    pages<StateRow>('api/v1/regimes', controller.signal, { session_id: session }).then(data => {
      if (data.some(row => !row || typeof row.business_date !== 'string' || typeof row.state_name !== 'string' ||
        !Number.isInteger(row.state_id) || row.state_id < 0)) throw new Error('Invalid replay state');
      if (!controller.signal.aborted) setStates(data.sort((a,b)=>a.business_date.localeCompare(b.business_date)));
    }).catch(() => { if (!controller.signal.aborted) setOverlayError('回放状态暂时无法加载'); });
    return () => controller.abort();
  }, [session, id, overlayReload]);

  function toggleWatch() {
    if (!id) return;
    app.update(state => ({ ...state, watchlist: state.watchlist.includes(id) ? state.watchlist.filter(value => value !== id) : [...state.watchlist, id] }), undefined, 'self');
  }

  const previous = last && rows[lastIndex-1];
  const delta = previous && hasValue(previous) && previous.business_date!==last.business_date ? Number(last.value)-Number(previous.value) : null;
  const activeSession = sessions.find(s=>s.session_id===session);
  const [toolbar,setToolbar]=useState<HTMLDivElement|null>(null);
  const chartTab=tab==='price'||tab==='state';
  const tabs=[{id:'price',label:'行情走势'},...(security?[{id:'finance',label:'财务分析'}]:[]),{id:'state',label:'市场状态'},{id:'news',label:'资讯'},{id:'data',label:'数据'}];
  return <div className="market-detail">
    <Card className="market-quote-card">
      <div className="quote-heading">
        <div>
          <div className="quote-title-row"><h2>{current.name || id}</h2>
            <small>{current.code || (current.name!==id && current.name ? id : current.group)}</small>
            <IconButton icon="star" label={app.state.watchlist.includes(id)?'移出自选':'加入自选'} className={app.state.watchlist.includes(id)?'market-star-selected':''} aria-pressed={app.state.watchlist.includes(id)} onClick={toggleWatch}/>
          </div>
          {last && <><div className="quote-latest"><strong>{numberZh(last.value!,6)}{metric==='yield'?'%':''}</strong>
            {delta!==null && <span className={delta>0?'positive':delta<0?'negative':''}>{delta>0?'+':''}{numberZh(delta,6)}{metric==='yield'?' 个百分点':''}</span>}
            {change!==null && <span className={change>0?'positive':change<0?'negative':''}>{signedPercent(change/100)}</span>}
          </div><div className="quote-asof">{label} · {last.business_date}</div></>}
        </div>
        <div className="quote-actions">
          {metric==='close' && assets.some(a=>a.id!==id && a.metric==='close') && <Button aria-expanded={compare} onClick={()=>{setCompare(!compare);setTab('price');}}>对比{ids.length?' ('+ids.length+')':''}</Button>}
          {!security && id.startsWith('EQUITY:') && <a className="text-link" href="#/data?tab=financials">手动查询财报</a>}
          {last && tab==='data' && <Button icon="download" onClick={()=>downloadCsv(id+'-历史行情.csv',['日期',label,'日收益率','资产 ID','记录 ID'],rows.map(row=>[row.business_date,row.value,row.daily_return,id,row.record_id??'']))}>导出全部</Button>}
          <Button icon="refresh" busy={loading} onClick={()=>history.refetch()}>刷新</Button>
        </div>
      </div>
      <div className="quote-toolbar">
        <Tabs local items={tabs} value={tab} onChange={setTab}/>
        <div className="quote-chart-tools" ref={setToolbar}/>
      </div>
      <div role="tabpanel" aria-label={tabs.find(t=>t.id===tab)?.label} className="asset-content">
        {loading && <LoadingStatus message="正在加载行情"/>}
        <RetryNotice message={error} onRetry={()=>history.refetch()}/>
        {chartTab && <>
          {compare && <div className="asset-controls">
            <NativeSelect aria-label="添加对比标的" value="" disabled={ids.length>=3} onChange={e=>setIds([...ids,e.target.value])}>
              <option value="" disabled>对比已选 {ids.length+1} / 4（含当前标的）</option>
              {assets.filter(a=>a.metric==='close' && a.id!==id && !ids.includes(a.id)).map(a=><option key={a.id} value={a.id}>{assetLabel(a)}</option>)}
            </NativeSelect>
            {ids.map(name=><Button key={name} aria-label={'移除对比 '+name} onClick={()=>setIds(ids.filter(n=>n!==name))}>{name} ×</Button>)}
          </div>}
          {peerLoading && <LoadingStatus message="正在读取对比行情"/>}
          {!peerLoading && !peerError && ids.length>peers.length && <p role="status">缺少可用报价：{ids.filter(name=>!peers.some(p=>p.name===name)).join('、')}</p>}
          <RetryNotice message={peerError} onRetry={comparison.retry}/>
          <RetryNotice message={overlayError} onRetry={()=>setOverlayReload(n=>n+1)}/>
          {tab==='state' && !sessions.length && !overlayError && <a className="text-link" href="#/regimes">查看市场回放</a>}
        </>}
        {last && (chartTab || tab==='data') && <MarketChart toolbar={toolbar} controls={sessions.length>0 && <label className="chart-overlay">叠加状态<NativeSelect aria-label="市场状态" value={session} onChange={event=>{setStates([]);setSession(event.target.value);}}>
              <option value="">不叠加</option>
              {sessions.map((s,i)=><option key={s.session_id} value={s.session_id}>{s.start_date.slice(2)} 至 {s.end_date.slice(2)}{sessions.some(other=>other!==s && other.start_date===s.start_date && other.end_date===s.end_date)?' · '+(i+1):''}</option>)}
            </NativeSelect></label>} replay={activeSession} asset={id} rows={rows} label={label} states={states} windowRef={windowRef} peers={peers} events={events} dataOnly={tab==='data'}/>}
        {activeSession && (chartTab || tab==='data') && <details className="chart-data-details" open={stateDetails} onToggle={e=>setStateDetails(e.currentTarget.open)}>
          <summary>市场状态与模型详情</summary>
          <p>模型 ID {activeSession.model_id} · 回放 ID {session} {activeSession.version && ' · 模型版本 '+activeSession.version}</p>
          {stateDetails && <div><table className="data-table"><thead><tr><th>交易日</th><th>市场状态</th><th>状态 ID</th></tr></thead>
          <tbody>{states.slice().reverse().map(s=><tr key={s.business_date}><td>{s.business_date}</td><td>{s.state_name}</td><td>{s.state_id}</td></tr>)}</tbody></table></div>}
        </details>}
        {tab==='news' && stories?.length===0 && <a className="text-link" href="#/data?tab=news">浏览全部资讯研报</a>}
        {tab==='finance' && security && <FinancialReports security={security} onFilings={setFilings}/>}
      </div>
    </Card>
    {(!history.isPending || tab==='news') && <div hidden={tab!=='news' && tab!=='price'}><AssetNews asset={id} windCode={current.code} onStories={setStories}/></div>}
  </div>;
}
