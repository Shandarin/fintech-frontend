import { LoginButton } from '../components/AccountPanel';
import { FinancialDataGrid, quoteColumn } from '../features/market/FinancialDataGrid';
import React, { useEffect, useMemo, useState } from 'react';
import Highcharts from 'highcharts/highstock.js';
import { Button, Card, IconButton, Modal, PageHead } from '../components/ui';
import { Input } from '../components/ui/input';
import { NativeSelect } from '../components/ui/native-select';
import { LoadingStatus, RetryNotice } from '../components/RequestStatus';
import MarketChart from '../components/MarketChart';
import { assetLabel, searchAssets, visibleAssets, type MarketAsset } from '../features/market/assets';
import { comparePrices } from '../features/market/comparison';
import { useCatalog, useComparison } from '../features/market/queries';
import { instrumentName, realtimeOnlyIds } from '../services/realtimeMarket';
import { useRealtimeMarket } from '../state/useRealtimeMarket';
import { RealtimeWatchlist } from '../components/RealtimeWidgets';
import { useApp } from '../state/AppContext';
import { AssetNews } from '../features/documents/Documents';
import { SavedViews } from '../components/SavedViews';
import { useLatestQuotes } from '../features/market/useLatestQuotes';
import { CHART_COLORS } from '../styles/palette';


function Comparison({ ids, assets, onChange }: { ids: string[]; assets: MarketAsset[]; onChange: (ids: string[]) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [group,setGroup] = useState('');
  const {user}=useApp();
  const previous=history.state?.comparison;
  const saved=previous?.owner===user?.username?previous:undefined;
  const [daily,setDaily] = useState<boolean>(saved?.daily??false);
  const [table,setTable] = useState<boolean>(saved?.table??false);
  const candidates = searchAssets(assets, search).filter(asset => asset.metric === 'close' && (!group || group === asset.group) && !ids.includes(asset.id));
  const [from,setFrom] = useState<string>(saved?.from??'');
  const [to,setTo] = useState<string>(saved?.to??'');
  const [frequency,setFrequency] = useState<string>(saved?.frequency??'day');
  const [months, setMonths] = useState<number>(saved?.months??3);
  useEffect(()=>{
    history.replaceState({...history.state,comparison:{owner:user?.username,months,daily,frequency,table,from,to}},'');
  },[user,months,daily,frequency,table,from,to]);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const comparison=useComparison(ids);
  const current=comparison.loading?undefined:comparison;
  const model = useMemo(() => {
    if (!current || current.items.length < 2 || current.errors.length) return;
    const items=months===-1 ? current.items.map(item=>({...item,rows:item.rows.filter(r=>(!from||r.business_date>=from)&&(!to||r.business_date<=to))})) : current.items;
    const model=comparePrices(items,Math.max(0,months),daily);
    if (!model || frequency==='day') return model;
    function bucket(time:number) {
      if (frequency==='month') return new Date(time).toISOString().slice(0,7);
      return Math.floor((time+3*86400000)/(7*86400000));
    }
    return {...model,series:model.series.map(s=>({...s,data:s.data.filter(([time],i,data)=>i===0 || i===data.length-1 || bucket(time)!==bucket(data[i+1][0]))}))};
  }, [current?.items,current?.errors,months,daily,from,to,frequency]);
  useEffect(() => {
    if (!host || !model) return;
    const chart = Highcharts.chart(host, {
      chart: { type: 'line', height: expanded ? Math.max(340, Math.round(window.innerHeight * 0.58)) : 340, animation: false }, colors: CHART_COLORS,
      title: { text: undefined }, credits: { enabled: false },
      xAxis: { type: 'datetime', crosshair: true }, yAxis: { title: { text: daily ? '单日涨跌幅 (%)' : '区间涨跌幅 (%)' }, plotLines:[{value:0,width:1,color:'#737373',dashStyle:'Dot'}] },
      tooltip: { shared: true, valueDecimals: 2, valueSuffix: '%' }, plotOptions: { series: { animation: false } },
      series: model.series.map(s => ({ type: 'line', name: s.id, data: s.data.map((point,i) => i === s.data.length-1 ? {x:point[0],y:point[1],dataLabels:{enabled:true,format:'{series.name} {point.y:.2f}%'}} : point),
        legendSymbol: 'lineMarker', custom: { change: s.change } })),
      legend: { labelFormat: '{name}  {options.custom.change:.2f}%' }
    });
    return () => chart.destroy();
  }, [host, model, expanded, daily]);
  const content = <>
    {ids.length >= 2 && <SavedViews title="图表模板" storageKey="fintech.chart.views" value={{ids,months,daily,from,to,frequency}}
      valid={v => { const t=v as {ids?:unknown[];months:number;daily:boolean}; return !!t && Array.isArray(t.ids) && t.ids.length<=4 && t.ids.every(id=>typeof id==='string') && [-1,0,1,3,6,12,36].includes(t.months) && typeof t.daily==='boolean'; }}
      load={t=>{onChange(t.ids.filter(id=>assets.some(a=>a.id===id && a.metric==='close')));setMonths(t.months);setDaily(t.daily);setFrom(t.from??'');setTo(t.to??'');setFrequency(t.frequency??'day');}}/>}
    {ids.length >= 2 && <div className="comparison-tools"><NativeSelect aria-label="对比指标" value={daily?'day':'range'} onChange={e=>setDaily(e.target.value==='day')}>
      <option value="range">区间涨跌幅</option><option value="day">单日涨跌幅</option></NativeSelect>
      <Button disabled={!model} onClick={()=>setTable(!table)}>{table?'显示图表':'显示表格'}</Button></div>}
    <div className="comparison-tools">
      <Button disabled={ids.length >= 4} onClick={() => { setSearch(''); setPicking(true); }}>＋对比标的（{ids.length}/4）</Button>
      {ids.length >= 2 && <>{!expanded && <Button onClick={() => setExpanded(true)}>放大图表</Button>}
      <NativeSelect aria-label="对比周期" value={months} onChange={e => setMonths(Number(e.target.value))}>
    <option value="1">近 1 个月</option><option value="3">近 3 个月</option><option value="6">近 6 个月</option><option value="12">近 1 年</option><option value="36">近 3 年</option><option value="0">全部</option><option value="-1">自定义</option>
  </NativeSelect>{months===-1 && <><Input type="date" aria-label="起始日期" max={to} value={from} onChange={e=>setFrom(e.target.value)}/>
    <Input type="date" aria-label="结束日期" min={from} value={to} onChange={e=>setTo(e.target.value)}/></>}
    <NativeSelect aria-label="图表取样频率" value={frequency} onChange={e=>setFrequency(e.target.value)}><option value="day">每日</option><option value="week">每周末值</option><option value="month">每月末值</option></NativeSelect></>}</div>
    {ids.length >= 2 && <div className="comparison-tools">{ids.map(id => <Button key={id} variant="ghost" aria-label={'移出对比 ' + id}
      onClick={() => { if(ids.length===2) setExpanded(false); onChange(ids.filter(value => value !== id)); }}>{id} ×</Button>)}</div>}
    {picking && <section aria-label="加入对比"><Button onClick={()=>setPicking(false)}>收起搜索</Button><NativeSelect aria-label="按类别搜索" value={group} onChange={e=>setGroup(e.target.value)}><option value="">全部类别</option>{Array.from(new Set(assets.map(a=>a.group))).filter(Boolean).map(g=><option key={g}>{g}</option>)}</NativeSelect>
      <Input type="search" aria-label="搜索对比标的" placeholder="搜索价格类标的" value={search} onChange={e => setSearch(e.target.value)}/>
      <div className="watchlist-results">{candidates.map(asset => <div key={asset.id} className="watchlist-row">
        <span>{assetLabel(asset)}</span><Button aria-label={'加入对比 ' + asset.id} onClick={() => {
          if (ids.length < 4) onChange([...ids, asset.id]);
          setPicking(false);
        }}>加入</Button></div>)}{!candidates.length && <p>没有可添加的匹配标的</p>}</div>
    </section>}
    {!current ? <LoadingStatus message="正在加载行情"/> :
      current.errors.length ? <RetryNotice message={current.errors.join('、') + ' 行情加载失败'} onRetry={comparison.retry}/> :
      ids.length === 1 ? (current.items[0]?.rows.length ? <MarketChart asset={ids[0]} label="收盘价" rows={current.items[0].rows} states={[]}/> : null) :
      model ? <><p>{model.start} 至 {model.end} · 按收盘价计算</p>{table ?
        <FinancialDataGrid label="对比行情明细" rows={model.series[0].data.map(([time],index)=>({
          id:new Date(time).toISOString().slice(0,10),index
        }))} columns={[
          {accessorKey:'id',header:'日期',sortingFn:'basic'},
          ...model.series.map((series,index)=>({
            id:'series-'+index,header:series.id,sortingFn:'basic' as const,sortUndefined:'last' as const,
            accessorFn:(row:{index:number})=>series.data[row.index][1]??undefined,
            cell:({getValue}:{getValue:()=>unknown})=>{
              const value=getValue();
              return typeof value==='number'?value.toFixed(2)+'%':'—';
            }
          }))
        ]}/> : <div ref={setHost}/>}</> : <p>缺少可比较的共同价格区间，请调整周期或标的。</p>}
  </>;
  return <>
    {expanded && ids.length >= 2 ? <Modal wide title={daily?'单日涨跌幅':'区间涨跌幅'} onClose={() => setExpanded(false)}>{content}</Modal> :
      <Card title={ids.length===1 ? ids[0]+' · 收盘价' : daily?'单日涨跌幅':'区间涨跌幅'} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');
      if(ids.length<4 && !ids.includes(id) && assets.some(a=>a.id===id && a.metric==='close')) onChange([...ids,id]);}}>{content}</Card>}
  </>;
}

function LiveQuotes({ids,onRemove}: {ids: string[]; onRemove: (id:string)=>void}) {
  const market = useRealtimeMarket(true, false, ids);
  return <RealtimeWatchlist market={market} onRemove={onRemove}/>;
}

export default function Watchlist() {
  const app = useApp();
  const {data:catalog,isError:error,refetch:reloadAssets}=useCatalog();
  const previous=history.state?.watchReturn?.owner===app.user?.username?history.state?.watchReturn:undefined;
  const [query,setQuery]=useState<string>(previous?.query??'');
  const [selection, setSelection] = useState<string[]|undefined>(previous?.ids);
  const assets = visibleAssets(catalog || [], app.user);
  const [watchGroup,setWatchGroup] = useState(previous?.group || '');
  const [news,setNews] = useState<string>(previous?.news??'');
  const [removed,setRemoved] = useState<{id:string;index:number;groups:string[];selected:string[]}>();
  const byId = new Map(assets.map(asset=>[asset.id,asset]));
  const allWatched = app.state.watchlist.flatMap(id=>byId.get(id) ?? []);

  const activeGroup=app.state.watchGroups?.find(g=>g.name===watchGroup);
  const liveIds = useMemo(() => realtimeOnlyIds(app.state.watchlist, catalog ?? [], activeGroup?.ids),
    [app.state.watchlist, catalog, activeGroup]);
  const watched = allWatched.filter(item=>!activeGroup || activeGroup.ids.includes(item.id));
  const latest=useLatestQuotes(watched);
  const quote=(a:MarketAsset)=>latest.data?.quotes.get(a.id);
  const eligible = watched.filter(item => item.metric === 'close').map(item => item.id);
  const selected = selection?.filter(id => byId.get(id)?.metric === 'close') ?? eligible.slice(0, 1);
  const matches = query.trim() ? searchAssets(assets,query).filter(item=>!app.state.watchlist.includes(item.id)) : [];
  function add(id: string) {
    app.update(state => ({...state, watchlist: [...new Set([...state.watchlist,id])],
      watchGroups: state.watchGroups?.map(g=>g.name===activeGroup?.name ? {...g,ids:[...new Set([...g.ids,id])]} : g)}));
    setRemoved(undefined);
    setQuery('');
    setSelection(selected.length ? selected : undefined);
  }
  function remove(id:string) {
    setRemoved({id,selected,index:app.state.watchlist.indexOf(id),groups:app.state.watchGroups?.filter(g=>g.ids.includes(id)).map(g=>g.name)??[]});
    if (selected.includes(id)) {
      const rest=selected.filter(value=>value!==id);
      setSelection(rest.length ? rest : undefined);
    }
    app.update(state=>({...state,watchlist:state.watchlist.filter(value=>value!==id)}));
  }
  function undo() {
    if (!removed) return;
    app.update(state=>{
      const watchlist=[...state.watchlist];
      if (!watchlist.includes(removed.id)) watchlist.splice(removed.index,0,removed.id);
      return {...state,watchlist,watchGroups:state.watchGroups?.map(g=>removed.groups.includes(g.name)
        ? {...g,ids:[...new Set([...g.ids,removed.id])]} : g)};
    });
    setSelection(removed.selected);
    setRemoved(undefined);
  }
  return <><PageHead title="自选"/><div className={'watchlist-layout'+(selected.length?'':' list-only')}>
    <Card title="我的自选" action={!!eligible.length && <small aria-live="polite">对比已选 {selected.length} / 4</small>} className="watch-assets">
      {!!app.state.watchGroups?.length && <NativeSelect aria-label="自选分组" value={watchGroup} onChange={e=>{setWatchGroup(e.target.value);setSelection(undefined);setRemoved(undefined);}}>
        <option value="">全部自选</option>{app.state.watchGroups.map(g=><option key={g.name}>{g.name}</option>)}
      </NativeSelect>}
      <Input type="search" aria-label="搜索资产并添加自选" placeholder="输入资产名称或代码，添加自选" value={query} onChange={e => setQuery(e.target.value)}/>
      {removed && <div className="watchlist-row" role="status">已移出 {removed.id}<Button variant="ghost" onClick={undo}>撤销</Button></div>}
      {error ? <RetryNotice message="资产目录加载失败" onRetry={()=>reloadAssets()}/> : !catalog ? <LoadingStatus message="正在加载资产目录"/> :
        query.trim() && <div className="watchlist-results">{matches.length ? matches.map(item => <div className="watchlist-row" key={item.id}>
          <span>{assetLabel(item)}</span>
          <Button aria-label={'添加 ' + item.id} onClick={() => add(item.id)}>添加</Button></div>) : <p>没有匹配的可添加资产</p>}</div>}
      {(catalog || error) && !!liveIds.length && <details open><summary>实时行情 · 仅报价</summary>
        {app.user?.permissions.includes('market:read') ? <LiveQuotes ids={liveIds} onRemove={remove}/> : <>
          <div className="watch-hint">{app.user?'当前账号没有实时行情权限':<LoginButton>登录查看实时报价</LoginButton>}</div>
          {liveIds.map(id=><div key={id} className="watchlist-row">
            <span>{instrumentName(id)}{instrumentName(id)!==id && <small> · {id}</small>}</span>
            <IconButton icon="close" label={'移出自选 '+id} onClick={()=>remove(id)}/>
          </div>)}
        </>}
      </details>}
      {!!latest.data?.failures.length && <RetryNotice message={latest.data.failures.join('、')+' 报价读取失败'} onRetry={latest.retry}/>}
      {!!eligible.length && <p className="watch-hint">点名称看行情，勾选 1 个看走势、2–4 个对比</p>}
      {Array.from(new Set(watched.map(item=>item.group))).map(group=><details key={group} open>
        <summary>{group || '其他'}</summary>
        <FinancialDataGrid label={(group || '其他')+'自选报价'} rows={watched.filter(item=>item.group===group)} columns={[
          {accessorKey:'id',header:'标的',cell:({row:{original:item}})=><div className="watch-asset" draggable={item.metric==='close'} onDragStart={e=>e.dataTransfer.setData('text/plain',item.id)}>
            {item.metric==='close' && <input type="checkbox" style={{accentColor:CHART_COLORS[selected.indexOf(item.id)]}} aria-label={'对比 ' + item.id}
              checked={selected.includes(item.id)} disabled={!selected.includes(item.id) && selected.length>=4}
              onChange={e=>setSelection(e.target.checked ? [...selected,item.id] : selected.filter(id=>id!==item.id))}/>}
            <a onClick={()=>history.replaceState({...history.state,searchReturn:window.scrollY,watchReturn:{owner:app.user?.username,query,news,ids:selected,group:watchGroup}},'')} href={'#/data?tab=history&asset='+encodeURIComponent(item.id)}>{item.name || item.id}
              <small>{item.metric==='yield'?'收益率':'收盘价'} · {quote(item)?.business_date ?? (latest.data?'—':'加载中')}</small></a>
          </div>},
          quoteColumn('price',quote),quoteColumn('return',quote),
          {id:'remove',header:'',cell:({row})=><IconButton icon="close" label={'移出自选 '+row.id} onClick={()=>remove(row.id)}/>}
        ]}/>
      </details>)}
    </Card>
    {!!selected.length && <Comparison ids={selected} assets={assets} onChange={setSelection}/>}
    {!!selected.length && <div className="watch-news">{selected.length>1 && <NativeSelect aria-label="资讯标的" value={selected.includes(news)?news:selected[0]} onChange={e=>setNews(e.target.value)}>{selected.map(id=><option key={id}>{id}</option>)}</NativeSelect>}<AssetNews key={selected.includes(news)?news:selected[0]} asset={selected.includes(news)?news:selected[0]}
      windCode={assets.find(a=>a.id===(selected.includes(news)?news:selected[0]))?.code}/></div>}</div></>;
}
