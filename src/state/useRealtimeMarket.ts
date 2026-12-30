import {useEffect,useMemo,useRef,useState} from 'react';
import {queryOptions,useQueries,useQuery, useQueryClient} from '@tanstack/react-query';
import {requestLimit} from '../lib/limit';
import {watchlistReturn,type SearchResponse,quoteRetryDelay,validWatch,marketRequest,rememberInstruments,MarketHttpError,validSequence,type Instrument,type QuoteView,type ItemError,type IntradayResponse} from '../services/realtimeMarket';

import {useApp} from './AppContext';

const restore = requestLimit(4);
const intraday = requestLimit(4);

function restoreOptions(id:string) {
  return queryOptions({
    queryKey:['restore',id],staleTime:Infinity,retry:false,
    queryFn:({signal})=>restore(signal,async()=>{
      const result=await marketRequest<SearchResponse>('search?'+new URLSearchParams({q:id}),signal);
      const item=result.items.find(i=>i.instrument_id===id);
      if(item)rememberInstruments([item]);
      return {item,code:result.status==='OK'?'UNSUPPORTED':result.status};
    }),
    refetchInterval:({state:{data,error}})=>{
      if(error instanceof MarketHttpError && [401,403,503].includes(error.status))return false;
      if(error)return 30_000;
      if(!data || data.item)return false;
      return ['PENDING','UNVERIFIED'].includes(data.code)?5000:
        ['UPSTREAM_UNAVAILABLE','RATE_LIMITED'].includes(data.code)?30_000:false;
    }
  });
}

export function useIntraday(id:string,enabled:boolean,quote?:QuoteView['quote']) {
  return useQuery({
    queryKey:['intraday',id],enabled:enabled && !!id,
    queryFn:({signal})=>intraday(signal,()=>marketRequest<IntradayResponse>(
      'intraday?'+new URLSearchParams({instrument_id:id}),signal)),
    staleTime:quote ? Infinity : 30_000,
    retry:false,
    refetchInterval:({state:{data,error}})=>{
      if(error instanceof MarketHttpError && [401,403,503].includes(error.status))return false;
      if(error)return 30_000;
      if(data?.status==='PENDING')return 5_000;
      if(data && ['UNSUPPORTED','DISABLED'].includes(data.status))return false;
      // A valid previous close can be reused for every tick of the same trading day.
      return quote && watchlistReturn(quote,data)!==null ? false : 60_000;
    }
  });
}

export function useRealtimeMarket(active:boolean,showIntraday:boolean,scope?:string[]) {
  const [revision,setRevision]=useState(0);
  const client=useQueryClient();
  const retry=()=>{
    setRevision(value=>value+1);
    void client.invalidateQueries({queryKey:['intraday']});
    void client.invalidateQueries({queryKey:['restore']});
  };
  const {state,update,user}=useApp();
  const watch=useMemo(()=>validWatch(scope ?? state.watchlist),[scope,state.watchlist]);
  const add=(id:string)=>update(s=>({...s,watchlist:[...new Set([...s.watchlist,id])]}));
  const remove=(id:string)=>update(s=>({...s,watchlist:s.watchlist.filter(item=>item!==id)}));
  const [selected,setSelected]=useState(watch[0]||'');
  const [catalog,setCatalog]=useState<Instrument[]>([]),[quotes,setQuotes]=useState<Record<string,QuoteView>>({});
  const [errors,setErrors]=useState<Record<string,string>>({}),[status,setStatus]=useState('未连接'),[failure,setFailure]=useState('');
  const intradayQuery=useIntraday(selected,active && showIntraday);
  const [loaded,setLoaded]=useState(false);
  const connected=active && watch.length>0;
  const remember=(items:Instrument[])=>setCatalog(current=>[...new Map([...current,...rememberInstruments(items)].map(i=>[i.instrument_id,i])).values()]);
  const socket=useRef<WebSocket|null>(null),desired=useRef(watch),requestId=useRef(0),latestRequest=useRef('');
  const known=new Set(catalog.map(i=>i.instrument_id));
  const missing=connected && loaded ? watch.filter(id=>!known.has(id)) : [];
  const recovered=useQueries({queries:missing.map(restoreOptions)});
  const restoring:Record<string,string>={};
  const restored:Instrument[]=[];
  recovered.forEach(({data,error},index)=>{
    const id=missing[index];
    if(data?.item){known.add(id);restored.push(data.item);}
    else restoring[id]=error?.message || data?.code || 'PENDING';
  });
  desired.current=watch.filter(id=>known.has(id));
  const subscriptions=desired.current.join(',');
  const send=()=>{if(socket.current?.readyState===WebSocket.OPEN){latestRequest.current=String(++requestId.current);socket.current.send(JSON.stringify({action:'set_subscriptions',request_id:latestRequest.current,instrument_ids:desired.current}));}};
  useEffect(()=>{if(!watch.includes(selected))setSelected(watch[0]||'');},[watch]);
  useEffect(()=>{send();},[subscriptions]);
  useEffect(()=>{
    setQuotes({});setErrors({});setLoaded(false);setFailure('');
    if(!connected){setStatus('未连接');return;}
    const controller=new AbortController();let stopped=false,timer:ReturnType<typeof setTimeout>,retry=0,lastSeen=Date.now(),sequence:{id:string;sequence:number}|null=null;
    let pendingRetry:ReturnType<typeof setTimeout>|undefined;
    const connect=async()=>{
      let pendingAttempts=0;
      setStatus(retry?'正在重连':'正在连接');
      try {
        const instruments=await marketRequest<{items:Instrument[]}>('instruments',controller.signal);
        if(stopped)return;
        remember(instruments.items);
        setLoaded(true);
        const ticket=await marketRequest<{ticket:string}>('ws-ticket',controller.signal,'POST');
        if(stopped)return;
        const url=new URL(user ? '/ws/v1/market' : '/market-ws/v1/market',location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';url.searchParams.set('ticket',ticket.ticket);
        const ws=new WebSocket(url);socket.current=ws;sequence=null;lastSeen=Date.now();
        ws.onmessage=event=>{
          if(stopped)return;
          try {
            const m=JSON.parse(event.data);
            if(!validSequence(sequence,m)){setFailure('消息序号中断，正在重新同步');ws.close();return;}
            sequence={id:m.connection_id,sequence:m.sequence};lastSeen=Date.now();
            if(m.type==='hello'){retry=0;setStatus('已连接');setFailure('');send();}
            if(m.type==='subscription_ack' && m.request_id===latestRequest.current){
              const rejected:ItemError[]=m.rejected;setErrors(Object.fromEntries(rejected.map(e=>[e.instrument_id,e.code])));
              if(pendingRetry)clearTimeout(pendingRetry);
              const delay=quoteRetryDelay(rejected,pendingAttempts);
              if(delay && rejected.some(e=>desired.current.includes(e.instrument_id))){
                pendingAttempts++;
                pendingRetry=setTimeout(send,delay);
              }else pendingAttempts=0;
            }
            if((m.type==='snapshot' && m.request_id===latestRequest.current) || m.type==='quote_update') {
              setQuotes(Object.fromEntries((m.items as QuoteView[]).filter(v=>v.quote && desired.current.includes(v.quote.instrument_id)).map(v=>[v.quote.instrument_id,v])));
            }
            if(m.type==='error')setFailure('订阅请求被拒绝：'+m.code);
          }catch{setFailure('行情协议解析失败，正在重新连接');ws.close();}
        };
        ws.onclose=()=>{if(stopped)return;clearTimeout(pendingRetry);socket.current=null;setStatus('连接中断');timer=setTimeout(connect,Math.min(60000,7000*2**retry++));};
        ws.onerror=()=>ws.close();
      }catch(e){
        if(stopped)return;setStatus('连接失败');setFailure(e instanceof Error?e.message:'行情连接失败');
        if(!(e instanceof MarketHttpError && [401,403,503].includes(e.status)))timer=setTimeout(connect,Math.min(60000,7000*2**retry++));
      }
    };
    void connect();
    const health=setInterval(()=>{if(socket.current && Date.now()-lastSeen>45000)socket.current.close();},5000);
    return ()=>{stopped=true;controller.abort();clearTimeout(timer);clearTimeout(pendingRetry);clearInterval(health);socket.current?.close();socket.current=null;};
  },[connected,revision]);
  return {connected:status==='已连接',retry,watch,add,remove,remember,selected,setSelected,catalog:[...catalog,...restored],quotes,
    errors:{...errors,...restoring},status,failure,intraday:intradayQuery.data,intradayError:intradayQuery.error?.message??''};
}
export type RealtimeMarket=ReturnType<typeof useRealtimeMarket>;
