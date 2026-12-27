import React, { useEffect, useState } from 'react';
import { NativeSelect } from '../../components/ui/native-select';
import { Input } from '../../components/ui/input';
import { Button, Card, Field, Modal } from '../../components/ui';
import { LoadingStatus, RetryNotice } from '../../components/RequestStatus';
import MarketChart from '../../components/MarketChart';
import { hasQuoteValue, normaliseQuoteRows, type Quote } from '../market/quotes';
import { downloadCsv } from '../../lib/files';
import { pages } from '../../services/pagedApi';
import { requestJson } from '../../services/httpClient';

type Series = { id: string; column_name: string; unit: string; last_date: string; provider?: string; frequency?: string; official_url?: string };
type Source = { id: string; name: string; provider: string; region: string; topic: string; official_url: string;
  access_type: string; status: string; terms_url?: string; note?: string; last_error?: string; last_success?: string; last_period?: string };
const accessLabels: Record<string,string> = { open: '免费免 Key', key: '免费需 Key', commercial: '需商业授权', permission: '转载需授权', account: '免费需账户' };
const states: Record<string,string> = { QUEUED:'待回补', UPDATED:'已更新', FAILED:'最近采集失败', KEY_REQUIRED:'待配置', CATALOG:'仅目录', SKIPPED:'已跳过失效来源' };
const regions = ['中国内地','美国','欧洲','香港','新加坡','全球'];
function seriesTitle(s: Series) {
  if(s.column_name && !/^序列\s*\d+$/.test(s.column_name)) return s.column_name;
  if(s.id==='commodity.turnover') return '商品期货日成交额';
  return [s.provider,s.id,s.column_name].filter(Boolean).join(' · ');
}
function availability(source:Source){
  if(source.last_period || source.status==='UPDATED') return '可查看';
  if(source.status==='KEY_REQUIRED' || ['key','commercial','permission','account'].includes(source.access_type)) return '需授权';
  if(source.status==='CATALOG') return '仅目录';
  return '暂无可核对数据';
}
const noStates: never[] = [];

function provenance(row: Quote, fallback?: string) {
  const record=row as Quote & {payload?: string; source_file_hash?: string; source_locator?: string};
  let url=fallback || '';
  if (typeof record.payload==='string') {
    try {
      const data=JSON.parse(record.payload);
      if (typeof data?.download_url==='string' && data.download_url.startsWith('https://')) url=data.download_url;
    } catch { /* Older observations can have only a catalogue link. */ }
  }
  return [url,record.source_locator || '',record.source_file_hash || ''];
}

function SeriesChart({ series }: { series: Series }) {
  const [range,setRange] = useState('3');
  const [rows,setRows] = useState<Quote[]>([]);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState('');
  const [reload,setReload] = useState(0);
  const [exporting,setExporting] = useState(false);
  const [exportError,setExportError] = useState('');
  const path='market-api/v1/indicators/'+encodeURIComponent(series.id)+'/observations';
  const title=seriesTitle(series);
  const unit=series.unit==='unknown'?'':series.unit;
  useEffect(()=>{
    const ctl=new AbortController();
    const params: Record<string,string>={dataset:'main'};
    if(range!=='all' && series.last_date){
      const start=new Date(series.last_date+'T00:00:00Z');
      start.setUTCFullYear(start.getUTCFullYear()-Number(range));
      params.from=start.toISOString().slice(0,10);
    }
    setBusy(true); setError(''); setRows([]);
    pages<Quote>(path,ctl.signal,params).then(normaliseQuoteRows).then(data=>{
      if(!ctl.signal.aborted)setRows(data);
    }).catch(()=>{if(!ctl.signal.aborted)setError('指标观测加载失败');})
      .finally(()=>{if(!ctl.signal.aborted)setBusy(false);});
    return ()=>ctl.abort();
  },[path,range,series.last_date,reload]);
  function exportRows(history:Quote[],scope:string){
    downloadCsv(title+'-'+scope+'.csv',['日期',title,'单位','发布机构','指标 ID','记录 ID','来源','原表位置','原始文件 SHA-256'],
      history.map(r=>[r.business_date,r.value,unit,series.provider || '',series.id,r.record_id || '',...provenance(r,series.official_url)]));
  }
  async function exportAll(){
    setExporting(true);setExportError('');
    try{
      const history=normaliseQuoteRows(await pages<Quote>(path,new AbortController().signal,{dataset:'main'}));
      exportRows(history,'全部历史');
    }catch{setExportError('历史导出失败');}finally{setExporting(false);}
  }
  const latest=[...rows].reverse().find(hasQuoteValue);
  return <>
    <div className="market-controls"><Field label="加载历史"><NativeSelect value={range} onChange={e=>setRange(e.target.value)}>
      <option value="3">最近三年</option><option value="10">最近十年</option><option value="all">全部历史</option>
    </NativeSelect></Field><small className="muted">{busy?'加载中…':rows.length?'已加载'+(range==='all'?'全部历史':range+'年')+' · '+rows.length+' 条':''}</small></div>
    {busy && <LoadingStatus message="正在加载指标"/>}
    <RetryNotice message={error} onRetry={()=>setReload(v=>v+1)}/>
    {latest && <Card className="market-quote-card"><div className="quote-heading"><div>
      <div className="quote-title-row"><h2>{title}</h2></div>
      <div className="quote-latest"><strong>{Number(latest.value).toLocaleString('zh-CN',{maximumFractionDigits:8})}</strong> {unit}</div>
      <div className="quote-asof">{latest.business_date}　{series.provider}　{series.frequency}</div>
      {series.official_url && <a href={series.official_url} rel="noreferrer" target="_blank">查看官方来源</a>}
    </div><Button icon="download" busy={exporting} onClick={exportAll}>导出全部历史</Button></div>
    <RetryNotice message={exportError} onRetry={exportAll}/>
    <div className="market-chart-wrap"><MarketChart rows={rows} states={noStates} label={title} exportRange={visible=>exportRows(visible,"图中区间")}/></div></Card>}
  </>;
}

export function Indicators({ view }: { view: 'series' | 'sources' }) {
  const [expanded,setExpanded]=useState(false);
  const [filters,setFilters]=useState({q:'',region:'',topic:'',provider:'',access:''});
  const [page,setPage]=useState<string[]>(['']);
  const [next,setNext]=useState('');
  const [series,setSeries]=useState<Series[]>([]);
  const [sources,setSources]=useState<Source[]>([]);
  const [filterSeries,setFilterSeries]=useState('');
  const [chosen,setChosen]=useState('');
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const [reload,setReload]=useState(0);
  useEffect(() => { setPage(['']); }, [view]);
  const candidates=series.filter(item=>(seriesTitle(item)+' '+item.id).toLowerCase().includes(filterSeries.trim().toLowerCase()));
  function filter(key:keyof typeof filters,value:string){setFilterSeries('');setPage(['']);setFilters(f=>({...f,[key]:value}));}
  useEffect(()=>{
    const ctl=new AbortController();
    setBusy(true);setNext('');setError('');setSeries([]);setSources([]);
    const query=new URLSearchParams({...filters,limit:'50',cursor:page[page.length-1]});
    const path=view==='series'?'indicators':'indicator-sources';
    const timer=setTimeout(async()=>{
      try {
        const response=await requestJson('/market-api/v1',path+'?'+query,{signal:ctl.signal});
        const body=response.body as {items?: (Series|Source)[];next_cursor?:string};
        if(response.status!==200 || !Array.isArray(body?.items) || body.items.some(item=>!item || typeof item.id!=='string'))throw Error();
        if(!ctl.signal.aborted){
          if(view==='series')setSeries(body.items as Series[]);else setSources(body.items as Source[]);
          setNext(body.next_cursor || '');
        }
      }catch{if(!ctl.signal.aborted)setError('目录加载失败');}
      finally{if(!ctl.signal.aborted)setBusy(false);}
    },200);
    return ()=>{clearTimeout(timer);ctl.abort();};
  },[filters,page,view,reload]);
  const selected=series.find(s=>s.id===chosen) || series[0];
  return <>
    <div className="market-controls indicator-search"><div className="market-control-fields">
      <Field label="搜索"><Input value={filters.q} placeholder="名称、机构或指标代码" onChange={e=>filter('q',e.target.value)}/></Field>
      <Field label="地区"><NativeSelect value={filters.region} onChange={e=>filter('region',e.target.value)}><option value="">全部地区</option>{regions.map(r=><option key={r}>{r}</option>)}</NativeSelect></Field>
      <Button aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'收起':'筛选'} { [filters.topic,filters.provider,filters.access].filter(Boolean).length || '' }</Button>
      {expanded && <Modal drawer title="筛选指标" onClose={()=>setExpanded(false)}
        footer={<Button variant="primary" onClick={()=>setExpanded(false)}>查看结果</Button>}>
      <Field label="主题"><Input value={filters.topic} onChange={e=>filter('topic',e.target.value)} placeholder="全部主题"/></Field>
      <Field label="发布机构"><Input value={filters.provider} onChange={e=>filter('provider',e.target.value)} placeholder="全部机构"/></Field>
      <Field label="接入条件"><NativeSelect value={filters.access} onChange={e=>filter('access',e.target.value)}><option value="">全部</option>{Object.entries(accessLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</NativeSelect></Field>
      <Button variant="ghost" onClick={()=>{setFilters({q:'',region:'',topic:'',provider:'',access:''});setPage(['']);}}>重置筛选</Button></Modal>}
    <Button icon="refresh" busy={busy} onClick={()=>setReload(v=>v+1)}>刷新</Button></div></div>
    {busy && <LoadingStatus message="正在加载目录"/>}
    {!busy && !error && !series.length && !sources.length && <p role="status">没有匹配的结果</p>}
    <RetryNotice message={error} onRetry={()=>setReload(v=>v+1)}/>
    {view==='series' && selected && <><div className="comparison-tools"><Input type="search" aria-label="搜索本页指标" placeholder="搜索本页指标" value={filterSeries} onChange={e=>setFilterSeries(e.target.value)}/>
      <NativeSelect aria-label="指标" value={candidates.includes(selected)?selected.id:''} onChange={e=>setChosen(e.target.value)}>
      <option value="" disabled>{candidates.length?'选择指标':'本页没有匹配指标'}</option>
      {candidates.map(s=><option key={s.id} value={s.id}>{seriesTitle(s)}</option>)}
    </NativeSelect></div><SeriesChart key={selected.id} series={selected}/></>}
    {view==='sources' && sources.length>0 && <div className="table-scroll"><table className="data-table indicator-origins"><thead><tr>
      {['数据集','地区 / 主题','可用性','官方入口'].map(s=><th key={s}>{s}</th>)}
    </tr></thead><tbody>{sources.map(s=><tr key={s.id}><td>{s.name}<small className="block">{s.provider} · {s.id}</small><details>
        <summary>采集与使用条件</summary>
        <p>{states[s.status] || s.status}{s.last_period && ' · 最新统计期 '+s.last_period}</p>
        {s.last_success && <small>上次成功 {s.last_success}</small>}
        {s.last_error && <small>{s.last_error}</small>}
        <p>{accessLabels[s.access_type] || s.access_type}</p>{s.note && <p>{s.note}</p>}
        {s.terms_url && <a href={s.terms_url} target="_blank" rel="noreferrer">查阅下载、展示及导出条件</a>}</details></td>
      <td>{[s.region,s.topic].filter(Boolean).join(' · ')}</td><td>{availability(s)}</td>
      <td>{s.official_url && <a href={s.official_url} target="_blank" rel="noreferrer">{s.access_type==='commercial'?'咨询授权':s.access_type==='key'?'申请凭证':s.access_type==='permission'?'申请使用许可':s.access_type==='account'?'账户入口':'官方数据'}</a>}</td></tr>)}</tbody></table></div>}
    {(page.length>1 || next) && <div className="market-controls"><Button disabled={page.length===1 || busy} onClick={()=>setPage(p=>p.slice(0,-1))}>上一页</Button>
      <span>第 {page.length} 页</span><Button disabled={!next || busy} onClick={()=>setPage(p=>[...p,next])}>下一页</Button></div>}
  </>;
}
