import React, { useEffect, useMemo, useState } from 'react';
import Highcharts from 'highcharts/highstock.js';
import { Button, Card, IconButton, Modal, PageHead } from '../components/ui';
import { Input } from '../components/ui/input';
import { NativeSelect } from '../components/ui/native-select';
import { LoadingStatus, RetryNotice } from '../components/RequestStatus';
import { normaliseAssets, visibleAssets, type AssetRow, type MarketAsset } from '../features/market/assets';
import { comparePrices } from '../features/market/comparison';
import { normaliseQuoteRows, type Quote } from '../features/market/quotes';
import { pages } from '../services/pagedApi';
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
  const [daily,setDaily] = useState(false);
  const [table,setTable] = useState(false);
  const candidates = assets.filter(asset => asset.metric === 'close' && (!group || group === asset.group) && !ids.includes(asset.id) &&
    asset.id.toLowerCase().includes(search.trim().toLowerCase()));
  const [from,setFrom] = useState('');
  const [to,setTo] = useState('');
  const [frequency,setFrequency] = useState('day');
  const [months, setMonths] = useState(3);
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ key: string; items: { id: string; rows: Quote[] }[]; errors: string[] }>();
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const key = JSON.stringify(ids);
  useEffect(() => {
    setResult(undefined);
    const selected: string[] = JSON.parse(key);
    if (selected.length < 2) return;
    const controller = new AbortController();
    Promise.allSettled(selected.map(async id => ({
      id, rows: normaliseQuoteRows(await pages<Quote>('market-api/v1/market/daily-return', controller.signal,
        { dataset: 'main', asset_id: id, metric: 'close' }))
    }))).then(results => {
      if (!controller.signal.aborted) setResult({ key,
        items: results.flatMap(r => r.status === 'fulfilled' ? [r.value] : []),
        errors: selected.filter((_, i) => results[i].status === 'rejected')
      });
    });
    return () => controller.abort();
  }, [key, attempt]);
  const current = result?.key === key ? result : undefined;
  const model = useMemo(() => {
    if (!current || current.errors.length) return;
    const items=months===-1 ? current.items.map(item=>({...item,rows:item.rows.filter(r=>(!from||r.business_date>=from)&&(!to||r.business_date<=to))})) : current.items;
    const model=comparePrices(items,Math.max(0,months),daily);
    if (!model || frequency==='day') return model;
    function bucket(time:number) {
      if (frequency==='month') return new Date(time).toISOString().slice(0,7);
      return Math.floor((time+3*86400000)/(7*86400000));
    }
    return {...model,series:model.series.map(s=>({...s,data:s.data.filter(([time],i,data)=>i===0 || i===data.length-1 || bucket(time)!==bucket(data[i+1][0]))}))};
  }, [current,months,daily,from,to,frequency]);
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
    <SavedViews title="图表模板" storageKey="fintech.chart.views" value={{ids,months,daily,from,to,frequency}}
      valid={v => { const t=v as {ids?:unknown[];months:number;daily:boolean}; return !!t && Array.isArray(t.ids) && t.ids.length<=4 && t.ids.every(id=>typeof id==='string') && [-1,0,1,3,12].includes(t.months) && typeof t.daily==='boolean'; }}
      load={t=>{onChange(t.ids.filter(id=>assets.some(a=>a.id===id && a.metric==='close')));setMonths(t.months);setDaily(t.daily);setFrom(t.from??'');setTo(t.to??'');setFrequency(t.frequency??'day');}}/>
    <div className="comparison-tools"><NativeSelect aria-label="对比指标" value={daily?'day':'range'} onChange={e=>setDaily(e.target.value==='day')}>
      <option value="range">区间涨跌幅</option><option value="day">单日涨跌幅</option></NativeSelect>
      <Button disabled={!model} onClick={()=>setTable(!table)}>{table?'显示图表':'显示表格'}</Button></div>
    <div className="comparison-tools">
      <Button disabled={ids.length >= 4} onClick={() => { setSearch(''); setPicking(true); }}>＋对比标的</Button>
      {!expanded && <Button onClick={() => setExpanded(true)}>放大图表</Button>}
      <NativeSelect aria-label="对比周期" value={months} onChange={e => setMonths(Number(e.target.value))}>
    <option value="1">近 1 个月</option><option value="3">近 3 个月</option><option value="12">近 1 年</option><option value="0">全部</option><option value="-1">自定义</option>
  </NativeSelect>{months===-1 && <><Input type="date" aria-label="起始日期" max={to} value={from} onChange={e=>setFrom(e.target.value)}/>
    <Input type="date" aria-label="结束日期" min={from} value={to} onChange={e=>setTo(e.target.value)}/></>}
    <NativeSelect aria-label="图表取样频率" value={frequency} onChange={e=>setFrequency(e.target.value)}><option value="day">每日</option><option value="week">每周末值</option><option value="month">每月末值</option></NativeSelect></div>
    <div className="comparison-tools">{ids.map(id => <Button key={id} variant="ghost" aria-label={'移出对比 ' + id}
      onClick={() => onChange(ids.filter(value => value !== id))}>{id} ×</Button>)}</div>
    {picking && <section aria-label="加入对比"><Button onClick={()=>setPicking(false)}>收起搜索</Button><NativeSelect aria-label="按类别搜索" value={group} onChange={e=>setGroup(e.target.value)}><option value="">全部类别</option>{Array.from(new Set(assets.map(a=>a.group))).filter(Boolean).map(g=><option key={g}>{g}</option>)}</NativeSelect>
      <Input type="search" aria-label="搜索对比标的" placeholder="搜索价格类标的" value={search} onChange={e => setSearch(e.target.value)}/>
      <div className="watchlist-results">{candidates.map(asset => <div key={asset.id} className="watchlist-row">
        <span>{asset.id}</span><Button aria-label={'加入对比 ' + asset.id} onClick={() => {
          if (ids.length < 4) onChange([...ids, asset.id]);
          setPicking(false);
        }}>加入</Button></div>)}{!candidates.length && <p>没有可添加的匹配标的</p>}</div>
    </section>}
    {ids.length < 2 ? <p>请选择 2–4 个价格类标的进行对比。</p> : !current ? <LoadingStatus message="正在加载行情"/> :
      current.errors.length ? <RetryNotice message={current.errors.join('、') + ' 行情加载失败'} onRetry={() => retry(n => n + 1)}/> :
      model ? <><p>{model.start} 至 {model.end} · 按收盘价计算</p>{table ? <div className="table-scroll"><table className="screen-results"><thead><tr><th>日期</th>{ids.map(id=><th className="numeric" key={id}>{id}</th>)}</tr></thead><tbody>{model.series[0].data.map(([time],i)=><tr key={time}><td>{new Date(time).toISOString().slice(0,10)}</td>{model.series.map(s=><td className="numeric" key={s.id}>{s.data[i][1]==null?'—':s.data[i][1]!.toFixed(2)+'%'}</td>)}</tr>)}</tbody></table></div> : <div ref={setHost}/>}</> : <p>缺少可比较的共同价格区间，请调整周期或标的。</p>}
  </>;
  return <>
    {expanded ? <Modal wide title={daily?'单日涨跌幅':'区间涨跌幅'} onClose={() => setExpanded(false)}>{content}</Modal> :
      <Card title={daily?'单日涨跌幅':'区间涨跌幅'} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');
      if(ids.length<4 && !ids.includes(id) && assets.some(a=>a.id===id && a.metric==='close')) onChange([...ids,id]);}}>{content}</Card>}
  </>;
}

export default function Watchlist() {
  const app = useApp();
  const [catalog, setCatalog] = useState<MarketAsset[]>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<string[]>();
  useEffect(() => {
    const controller = new AbortController();
    setError(false);
    pages<AssetRow>('market-api/v1/assets', controller.signal).then(normaliseAssets).then(rows => {
      if (!controller.signal.aborted) setCatalog(rows);
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [attempt]);
  const assets = visibleAssets(catalog || [], app.user);
  const [watchGroup,setWatchGroup] = useState('');
  const [news,setNews] = useState('');
  const [quotesOpen,setQuotesOpen] = useState(false);
  const [sortDown,setSortDown] = useState(true);
  const allWatched=assets.filter(a=>app.state.watchlist.includes(a.id));
  const latest=useLatestQuotes(quotesOpen ? allWatched : []);
  const activeGroup=app.state.watchGroups?.find(g=>g.name===watchGroup);
  const watched = allWatched.filter(item=>!activeGroup || activeGroup.ids.includes(item.id));
  const eligible = watched.filter(item => item.metric === 'close').map(item => item.id);
  const selected = selection?.filter(id => assets.some(asset => asset.metric === 'close' && asset.id === id)) ?? eligible.slice(0, 2);
  const matches = query.trim() ? assets.filter(item => !app.state.watchlist.includes(item.id) &&
    item.id.toLowerCase().includes(query.trim().toLowerCase())) : [];
  function toggleWatch(id: string) {
    if (app.state.watchlist.includes(id)) setSelection(selected.filter(value => value !== id));
    app.update(state => ({ ...state, watchlist: state.watchlist.includes(id) ?
      state.watchlist.filter(value => value !== id) : [...state.watchlist, id] }), undefined, 'self');
  }
  return <><PageHead title="自选" actions={<Button onClick={()=>setQuotesOpen(!quotesOpen)}>{quotesOpen?'收起报价':'自选报价'}</Button>}/><div className={'watchlist-layout'+(quotesOpen?' quotes-open':'')}>
    <Card title="我的自选"><NativeSelect aria-label="自选分组" value={watchGroup} onChange={e=>{setWatchGroup(e.target.value);setSelection(undefined);}}>
      <option value="">全部自选</option>{app.state.watchGroups?.map(g=><option key={g.name}>{g.name}</option>)}</NativeSelect>
      <Input type="search" aria-label="搜索资产并添加自选" placeholder="搜索资产，添加自选" value={query} onChange={e => setQuery(e.target.value)}/>
      {error ? <RetryNotice message="资产目录加载失败" onRetry={() => retry(n => n + 1)}/> : !catalog ? <LoadingStatus message="正在加载资产目录"/> : <>
        {query.trim() && <div className="watchlist-results">{matches.length ? matches.map(item => <div className="watchlist-row" key={item.id}><span>{item.id}</span>
          <Button aria-label={'添加 ' + item.id} onClick={() => toggleWatch(item.id)}>添加</Button></div>) : <p>没有匹配的可添加资产</p>}</div>}
        {Array.from(new Set(watched.map(item=>item.group))).map(group=><details key={group} open><summary>{group || '其他'}</summary>{watched.filter(item=>item.group===group).map(item => <div className="watchlist-row" key={item.id}
          draggable={item.metric==='close'} onDragStart={e=>e.dataTransfer.setData('text/plain',item.id)}>
          <input type="checkbox" style={{accentColor:CHART_COLORS[selected.indexOf(item.id)]}} aria-label={'对比 ' + item.id} checked={selected.includes(item.id)}
            disabled={item.metric !== 'close' || (!selected.includes(item.id) && selected.length >= 4)}
            onChange={e => setSelection(e.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))}/>
          <a href={'#/data?tab=history&asset=' + encodeURIComponent(item.id)}>{item.id}</a>
          {item.metric === 'yield' && <small>收益率 · 仅查看</small>}
          <IconButton icon="close" label={'移出自选 ' + item.id} onClick={() => toggleWatch(item.id)}/>
        </div>)}</details>)}
      </>}
    </Card><Comparison ids={selected} assets={assets} onChange={setSelection}/>

    {quotesOpen && <Card className="quote-sidebar" title="自选报价" action={<><Button aria-label="关闭报价栏" onClick={()=>setQuotesOpen(false)}>关闭</Button><Button onClick={()=>setSortDown(!sortDown)}>单日涨跌幅 {sortDown?'↓':'↑'}</Button></>}>
      {!latest.data ? <LoadingStatus message="正在加载报价"/> : <>
      {!!latest.data.failures.length && <RetryNotice message={latest.data.failures.join('、')+' 报价读取失败'} onRetry={latest.retry}/>}
      <div className="table-scroll"><table className="screen-results"><thead><tr><th>标的</th><th>日期</th><th className="numeric">最新值</th><th className="numeric">单日涨跌幅</th></tr></thead><tbody>{[...allWatched].sort((a,b)=>{
        const x=latest.data?.quotes.get(a.id)?.daily_return,y=latest.data?.quotes.get(b.id)?.daily_return;
        return x==null ? Number(y!=null) : y==null ? -1 : (sortDown?-1:1)*(x-y);
      }).map(a=>{const r=latest.data?.quotes.get(a.id);return <tr key={a.id}><td><Button disabled={a.metric!=='close'||selected.includes(a.id)||selected.length>=4} onClick={()=>setSelection([...selected,a.id])}>{a.id}</Button></td><td>{r?.business_date??'—'}</td><td className="numeric">{r?.value??'—'}</td><td className="numeric">{r?.daily_return==null?'—':(r.daily_return>0?'+':'')+(100*r.daily_return).toFixed(2)+'%'}</td></tr>;})}</tbody></table></div></>}
    </Card>}
    {!!selected.length && <Card className="watch-news" title="标的资讯"><NativeSelect aria-label="资讯标的" value={selected.includes(news)?news:selected[0]} onChange={e=>setNews(e.target.value)}>{selected.map(id=><option key={id}>{id}</option>)}</NativeSelect><AssetNews key={selected.includes(news)?news:selected[0]} asset={selected.includes(news)?news:selected[0]}/></Card>}</div></>;
}
