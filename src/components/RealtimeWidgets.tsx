import { Input } from './ui/input';
import { NativeSelect } from './ui/native-select';
import { Table } from './ui/table';
import React,{useEffect,useState} from 'react';
import {Button,IconButton,Field,Modal,Info} from './ui';
import {instrumentName,issueText,priceFields,matchInstrumentCode,marketRequest,watchlistReturn,type IntradayResponse,type SearchResponse,type QuoteView} from '../services/realtimeMarket';
import {signedPercent} from '../lib/format';
import {RetryNotice} from './RequestStatus';
import type {RealtimeMarket} from '../state/useRealtimeMarket';

export function AddWatchlist({market}:{market:RealtimeMarket}) {
  const [open,setOpen]=useState(false),[code,setCode]=useState(''),[error,setError]=useState('');
  const [found,setFound]=useState<SearchResponse|null>(null),[loading,setLoading]=useState(false),[adding,setAdding]=useState(false);
  const local=matchInstrumentCode(code,market.catalog);
  const matches=[...new Map([...local,...(found?.items||[])].map(i=>[i.instrument_id,i])).values()];
  useEffect(()=>{
    setFound(null);setError('');if(!open || !code.trim()){setLoading(false);return;}
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;setLoading(true);
    const search=async()=>{
      try{
        const result=await marketRequest<SearchResponse>('search?'+new URLSearchParams({q:code.trim()}),controller.signal);
        if(controller.signal.aborted)return;
        setFound(result);market.remember(result.items);
        if(result.status==='PENDING'){timer=setTimeout(search,5000);return;}
        if(result.status!=='OK')setError(issueText(result.status));
      }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'搜索失败');}
      if(!controller.signal.aborted)setLoading(false);
    };
    timer=setTimeout(search,600);return()=>{controller.abort();clearTimeout(timer);};
  },[open,code]);
  const add=async(id:string)=>{
    if(market.watch.includes(id)){setError('已在自选列表中');return;}
    if(market.watch.length>=100){setError('自选列表最多添加 100 个资产');return;}
    setAdding(true);setError('');
    try{
      const result=await marketRequest<{items:QuoteView[];errors:{code:string}[]}>('quotes?'+new URLSearchParams({instrument_ids:id}),AbortSignal.timeout(12000));
      if(!result.items.some(item=>item.quote?.instrument_id===id)){setError(issueText(result.errors[0]?.code||'UNVERIFIED')+'，暂时无法添加');return;}
      market.setWatch([...market.watch,id]);market.setSelected(id);setOpen(false);setCode('');
    }catch(e){setError(e instanceof Error?e.message:'报价验证失败');}finally{setAdding(false);}
  };
  const submit=()=>{if(matches.length===1)void add(matches[0].instrument_id);else setError(matches.length?'请选择具体市场的资产':loading?'正在搜索，请稍候':'没有找到支持的证券');};
  const presets = market.watch.length ? [] : market.catalog.filter(item => item.capabilities?.some(source => source.available)).slice(0, 4);
  return <>{!market.watch.length ? <div className="dashboard-presets">
    <Button icon="plus" disabled={adding} onClick={()=>{setOpen(true);setError('');}}>搜索添加自选</Button>
    {presets.map(item => <Button key={item.instrument_id} disabled={adding} onClick={()=>void add(item.instrument_id)}>
      ＋ {instrumentName(item.instrument_id)} · {item.venue}
    </Button>)}
    {!open && error && <span role="alert">{error}</span>}
  </div> : <IconButton icon="plus" label="添加自选" onClick={()=>{setOpen(true);setError('');}}/>}
    {open && <Modal title="添加自选" onClose={()=>{if(!adding){setOpen(false);setCode('');}}} footer={<Button variant="primary" disabled={!code.trim() || adding} busy={adding} onClick={submit}>添加</Button>}>
      <form onSubmit={e=>{e.preventDefault();if(!adding)submit();}}><Field label="代码或名称" error={error}><Input value={code} disabled={adding} onChange={e=>setCode(e.target.value)} placeholder="例如 600036、招商银行、00700" autoComplete="off"/></Field></form>
      {loading && <p role="status">{found?.status==='PENDING'?'行情源准备中…':'正在搜索证券…'}</p>}
      {matches.length>0 && <div className="realtime-code-matches">{matches.map(i=><Button key={i.instrument_id} disabled={adding} onClick={()=>void add(i.instrument_id)}>{instrumentName(i.instrument_id)} · {i.venue} · {i.asset_type}</Button>)}</div>}
      {!loading && found?.status==='OK' && !matches.length && <p>没有找到支持的股票、ETF 或指数。</p>}
    </Modal>}
  </>;
}
function RealtimeStatus({market}:{market:RealtimeMarket}) {
  if(market.status==='已连接' && !market.failure)return null;
  return <p className="small muted" role="status">{market.status}{market.failure?' · '+market.failure:''}{market.status!=='已连接' && Object.keys(market.quotes).length?'；下方报价不代表当前状态':''}{market.status!=='已连接' && <Button variant="ghost" onClick={market.retry}>重试连接</Button>}</p>;
}
function WatchlistChange({id,q,connected}:{id:string;q?:QuoteView['quote'];connected:boolean}) {
  const [close,setClose]=useState<IntradayResponse>();
  const [error,setError]=useState('');
  const price=q?.last_price || q?.index_value;
  const ready=connected && !!price?.value && !!price.source_time;
  useEffect(()=>{
    if(!ready)return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    const refresh=async()=>{
      try {
        const result=await marketRequest<IntradayResponse>('intraday?'+new URLSearchParams({instrument_id:id}),controller.signal);
        if(controller.signal.aborted)return;
        setClose(result);
        setError(result.error || (result.data?'':issueText(result.status)));
      }catch(e){
        if(controller.signal.aborted)return;
        setClose(undefined);
        setError(e instanceof Error?e.message:'昨收价读取失败');
      }
      timer=setTimeout(refresh,60000);
    };
    void refresh();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[id,ready]);
  const change=ready?watchlistReturn(q,close):null;
  return <td className={change===null?'muted':change>0?'realtime-change-up':change<0?'realtime-change-down':'muted'} title={change===null?(error || '缺少同一交易日的报价或有效昨收价'):'昨收 '+close?.data?.previous_close}>{change===null?'—':signedPercent(change)}</td>;
}
export function RealtimeWatchlist({market,onRemove}:{market:RealtimeMarket;onRemove?:(id:string)=>void}) {
  const [timedOut,setTimedOut]=useState(false);
  const [attempt,retry]=useState(0);
  const waiting=market.watch.filter(id=>['PENDING','UNVERIFIED'].includes(market.errors[id]||market.quotes[id]?.error||'')).join(',');
  useEffect(()=>{
    setTimedOut(false);
    if(!waiting)return;
    const timer=setTimeout(()=>setTimedOut(true),15000);
    return ()=>clearTimeout(timer);
  },[waiting,attempt]);
  const [venue,setVenue]=useState('ALL');
  const [sort,setSort]=useState<'NONE'|'ASC'|'DESC'>('NONE');
  const venueOf=(id:string)=>market.catalog.find(i=>i.instrument_id===id)?.venue || id.split(':')[1];
  const venues=[...new Set(market.watch.map(venueOf))];
  const rows=market.watch.filter(id=>venue==='ALL' || !venues.includes(venue) || venueOf(id)===venue);
  if(sort!=='NONE')rows.sort((a,b)=>{
    const av=market.quotes[a]?.quote,bv=market.quotes[b]?.quote;
    const ap=av?priceFields(av)[0]?.price.value:null,bp=bv?priceFields(bv)[0]?.price.value:null;
    if(ap==null)return bp==null?0:1;if(bp==null)return -1;
    return (Number(ap)-Number(bp))*(sort==='ASC'?1:-1);
  });
  const venueName=(v:string)=>({XSHG:'沪市',XSHE:'深市',XHKG:'港股',US:'美股',OTC:'外汇',SPOT:'外汇'} as Record<string,string>)[v]||v;
  if (!market.watch.length) return <><AddWatchlist market={market}/><RealtimeStatus market={market}/></>;
  return <div className="realtime-table-panel">
    <RealtimeStatus market={market}/>
    <div className="realtime-table-scroll"><Table className="realtime-table">
      <thead><tr><th scope="col"><NativeSelect aria-label="自选市场" value={venues.includes(venue)?venue:'ALL'} onChange={e=>setVenue(e.target.value)}><option value="ALL">全部</option>{venues.map(v=><option key={v} value={v}>{venueName(v)}</option>)}</NativeSelect></th>
        <th scope="col" aria-sort={sort==='ASC'?'ascending':sort==='DESC'?'descending':'none'}><button type="button" onClick={()=>setSort(sort==='ASC'?'DESC':'ASC')}>当前价 <span aria-hidden="true">{sort==='ASC'?'↑':sort==='DESC'?'↓':'↕'}</span></button></th>
        <th scope="col">涨跌幅</th>{!onRemove && <><th scope="col">成交量</th><th scope="col">总市值</th><th scope="col">年初至今</th></>}<th scope="col"><Info label="自选指标说明">涨跌幅按当前成交价或指数值相对上一交易日收盘价计算；缺少有效昨收价或交易日期不匹配时显示 —。成交量、市值及年初至今收益尚未提供。外汇参考汇率不是可成交报价。</Info></th>
      </tr></thead>
      <tbody>{rows.map(id=>{
        const view=market.quotes[id],q=view?.quote,fields=q?priceFields(q):[];
        const v=venueOf(id),tag=({XSHG:'SH',XSHE:'SZ',XHKG:'HK',US:'US',OTC:'FX',SPOT:'FX'} as Record<string,string>)[v]||v;
        const code=id.startsWith('FX:')?id.split(':').slice(-2).join('/'):id.split(':').at(-1);
        const assetLabel=<><strong>{instrumentName(id)}</strong><span><b className={'realtime-market-tag tag-'+tag}>{tag}</b> {code}</span></>;
        const error=market.errors[id]||view?.error;
        return <tr key={id} className={!onRemove && market.selected===id?'selected':''}>
          <th scope="row">{onRemove ? <div className="realtime-asset">{assetLabel}</div> :
            <button type="button" className="realtime-asset" aria-pressed={market.selected===id} onClick={()=>market.setSelected(id)}>{assetLabel}</button>}</th>
          <td className="realtime-current">{fields.length?fields.map(({label,price})=><div key={label}><strong>{price.value}</strong><small>{label}</small>{price.source_time && <small>{new Date(price.source_time).toLocaleString('zh-CN')}</small>}</div>):!error && <span className="muted">—</span>}{error && <small className="realtime-row-error">{timedOut && ['PENDING','UNVERIFIED'].includes(error)?<Button variant="ghost" onClick={()=>{retry(v=>v+1);market.retry();}}>超时，重试</Button>:issueText(error)}</small>}</td>
          <WatchlistChange id={id} q={q} connected={market.connected}/>{!onRemove && <><td className="muted">—</td><td className="muted">—</td><td className="muted">—</td></>}
          <td><div className="realtime-row-actions"><Info label={instrumentName(id)+'报价详情'}>{view?<>{q.provider} · {q.feed} · {issueText(view.freshness)}<br/>{fields.map(({label,price})=><span key={label}>{label}来源时间：{price.source_time?new Date(price.source_time).toLocaleString('zh-CN'):'未知'}<br/></span>)}来源状态：{view.source_health}<br/>数据等级：{q.data_tier}；延迟：{q.delay_seconds===null?'未知':q.delay_seconds+' 秒'}；市场状态：{q.market_status}</>:'等待报价'}</Info><IconButton icon="close" label={onRemove ? '移出自选 ' + id : '移除'+instrumentName(id)} onClick={()=>onRemove ? onRemove(id) : market.setWatch(market.watch.filter(item=>item!==id))}/></div></td>
        </tr>;
      })}</tbody>
    </Table></div>
  </div>;
}
const MinuteChart = React.lazy(() => import('./MinuteChart'));
export function IntradayWidget({market}:{market:RealtimeMarket}) {
  const result=market.intraday,data=result?.data;
  const today=data?new Intl.DateTimeFormat('en-CA',{timeZone:data.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()):'';
  return <div className="card-inner">
    <div className="realtime-chart-toolbar"><label>自选资产 <NativeSelect value={market.selected} onChange={e=>market.setSelected(e.target.value)} aria-label="走势资产">
      {!market.watch.length && <option value="">请先添加自选</option>}{market.watch.map(id=><option key={id} value={id}>{instrumentName(id)}</option>)}
    </NativeSelect></label><RealtimeStatus market={market}/></div>
    <RetryNotice message={market.intradayError} onRetry={market.retry}/>
    {data ? <><p><strong>{data.trading_date===today?'今日':'最近来源交易日'} · {data.trading_date}</strong> · 腾讯 · {data.timezone} · {issueText(result.freshness||'UNKNOWN')}</p>
      {data.trading_date!==today && <Info label="交易日期说明">休市或来源尚未更新时显示最近来源交易日，不将旧数据标为今日行情。</Info>}
      {result.error && <p role="alert">{issueText(result.error)} · 保留最后有效曲线</p>}
      <React.Suspense fallback={<p role="status">正在加载分时图</p>}><MinuteChart data={data}/></React.Suspense><Info label="分时数据口径">来源分钟价格，非逐笔成交，不插值补点。分时与实时报价的来源分别标注。</Info></>
      :<p>{!market.selected?'请在实时自选中添加资产。':result?issueText(result.status)+(result.status==='UNSUPPORTED'?'：当前分时接口仅支持目录中的 A 股、港股、ETF 和指数。':''):'正在读取分时数据…'}</p>}
  </div>;
}
