import { account, protectedRequest } from '../services/identity';
import { streamChat } from '../services/chat';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ChevronDown, History, Maximize2, Minimize2, MessageSquarePlus } from 'lucide-react';
import { screenAssets, operators } from '../services/screenAssets';
import { useMonitoring } from '../state/Monitoring';
import { Textarea } from './ui/textarea';
import { Button } from './ui';

const RuleEditor = lazy(() => import('../pages/Monitoring').then(m => ({default:m.RuleEditor})));
const modes = {chat:'对话',screen:'资产筛选', PRICE:'价格预警', AI:'定时搜索'};
type Mode = keyof typeof modes;
const hints = {chat:'输入问题，可提供资产代码查询行情',screen:'输入资产类别、名称、收盘价或单日涨跌幅', PRICE:'输入要监控的资产名称或代码', AI:'输入想要定期搜索的问题'};
type Turn = {mode:Mode; text:string; answer:string; assets?:string[]; failed?:boolean};

function newConversation(){
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;
  bytes[8]=(bytes[8]&63)|128;
  return Array.from(bytes,(b,i)=>([4,6,8,10].includes(i)?'-':'')+b.toString(16).padStart(2,'0')).join('');
}

export function Assistant() {
  const monitor = useMonitoring();
  const [open,setOpen]=useState(false);
  const [large,setLarge]=useState(false);
  const [history,setHistory]=useState(false);
  const [mode,setMode]=useState<Mode>('chat');
  const storageKey='fintech.chat.'+JSON.stringify(account()?.username??null);
  const [conversation,setConversation]=useState(()=>{
    try { return sessionStorage.getItem(storageKey)||newConversation(); }
    catch { return newConversation(); }
  });
  const [partial,setPartial]=useState('');
  const [draft,setDraft]=useState({chat:'',screen:'',PRICE:'',AI:''});
  const [seed,setSeed]=useState<{type:'PRICE'|'AI';text:string}>();
  const [turns,setTurns]=useState<Turn[]>([]);
  const [start,setStart]=useState(0);
  const [busy,setBusy]=useState(false);
  const request=useRef<AbortController|null>(null);
  const input=useRef<HTMLTextAreaElement>(null);
  const launch=useRef<HTMLButtonElement>(null);
  const log=useRef<HTMLDivElement>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  useEffect(()=>{
    const abort=new AbortController();
    try {
      if(!sessionStorage.getItem(storageKey))return;
    } catch {return;}
    protectedRequest('/api/v1/assistant/history?conversation='+encodeURIComponent(conversation),{signal:abort.signal})
      .then(async res=>{
        if(!res.ok)return;
        const rows:{question:string;answer:string}[]=await res.json();
        if(!abort.signal.aborted && Array.isArray(rows))
          setTurns(current=>current.length?current:rows.map(row=>({mode:'chat',text:row.question,answer:row.answer})));
      }).catch(()=>{});
    return ()=>abort.abort();
  },[conversation,storageKey]);
  useEffect(()=>{ if(open && !history && !seed) input.current?.focus(); },[open,mode,history,seed]);
  useEffect(()=>{ if(log.current) log.current.scrollTop=history?0:log.current.scrollHeight; },[turns,open,history,busy,partial]);
  const floatingLaunch=useRef<HTMLButtonElement>(null);
  const fromFloating=useRef(false);
  function close(){ setOpen(false); requestAnimationFrame(()=>(fromFloating.current?floatingLaunch:launch).current?.focus()); }
  function fill(value:string){ setDraft(d=>({...d,[mode]:value})); input.current?.focus(); }
  function add(turn:Turn){ setTurns(t=>[...t,turn]); }
  async function send(){
    const text=draft[mode].trim();
    if(busy || !text)return;
    if(mode==='AI'||mode==='PRICE'){
      if(monitor.write)setSeed({type:mode,text});
      return;
    }
    const controller=new AbortController();
    request.current=controller;
    setBusy(true);
    try {
      if(mode==='chat'){
        let answer='';
        await streamChat(conversation,text,controller.signal,chunk=>{answer+=chunk;setPartial(answer);});
        try{sessionStorage.setItem(storageKey,conversation);}catch{}
        add({mode,text,answer});
        setDraft(d=>({...d,chat:''}));
        return;
      }
      const {criteria:c,matches}=await screenAssets(text,controller.signal);
      const filters=[c.query,...(c.groups??[]),c.metric==='close'?'收盘价':c.metric==='yield'?'收益率':'',
        ...(c.rules??[]).map(r=>(r.field==='price'?'收盘价':'单日涨跌幅 (%)')+' '+operators[r.op]+' '+r.limit)];
      add({mode,text,answer:[filters.filter(Boolean).join(' · '),'匹配 '+matches.size+' 个标的'].filter(Boolean).join('，'),assets:[...matches.keys()]});
      setDraft(d=>({...d,screen:''}));
    } catch(e){
      if(!controller.signal.aborted)add({mode,text,answer:e instanceof Error && e.constructor===Error?e.message:'请求失败，请重试。',failed:true});
    } finally { setPartial(''); setBusy(false); }
  }
  const visible=history?turns.slice().reverse():turns.slice(start);
  const brand=<span className="assistant-logo" aria-hidden="true">AI</span>;
  return <>
    <button ref={launch} className="assistant-launch" aria-expanded={open} aria-label={open ? "收起投资助手" : "展开投资助手"} title="投资助手" onClick={()=>{if(open)close();else{fromFloating.current=false;setOpen(true);}}}>
      {brand}
    </button>
    {!open && <button ref={floatingLaunch} className="assistant-floating" aria-label="投资助手" onClick={()=>{fromFloating.current=true;setOpen(true);}}>
      {brand}<span className="assistant-caption">投资助手</span>
    </button>}
    {open && <section className={'assistant-panel'+(large?' enlarged':'')} aria-label="投资助手"
      onKeyDown={e=>{if(e.key==='Escape'&&!seed)close();}}>
      <header>
        <button aria-label="收起助手" onClick={close}><ChevronDown size={21}/></button>
        {brand}<strong>投资助手</strong>
        <button aria-label="新对话" disabled={busy} onClick={()=>{try{sessionStorage.removeItem(storageKey);}catch{}setConversation(newConversation());setStart(turns.length);setHistory(false);setDraft({chat:'',screen:'',PRICE:'',AI:''});setMode('chat');input.current?.focus();}}><MessageSquarePlus size={18}/></button>
        <button aria-label="本次访问历史" aria-pressed={history} onClick={()=>setHistory(!history)}><History size={18}/></button>
        <button aria-label={large?'恢复大小':'放大助手'} onClick={()=>setLarge(!large)}>{large?<Minimize2 size={17}/>:<Maximize2 size={17}/>}</button>
      </header>
      <div className="assistant-log" ref={log} aria-live="polite">
        {history?<h3>本次访问历史 · {turns.length} 条</h3>:!visible.length&&!busy&&<>
          <h2>你好，我是投资助手</h2>
          <p>你可以试试</p>
          <button onClick={()=>{setMode('screen');setDraft(d=>({...d,screen:'筛选中国权益中单日涨幅至少 2% 的资产'}));input.current?.focus();}}>筛选单日涨幅至少 2% 的中国权益资产</button>
          <button onClick={()=>setMode('PRICE')}>为关注的资产设置价格预警</button>
          <button onClick={()=>setMode('AI')}>定期搜索公司公告和财报动态</button>
        </>}
        {visible.map((t,i)=><article key={i}>
          <small>{modes[t.mode]}</small><p>{t.text}</p><div style={{whiteSpace:"pre-wrap"}}>{t.answer}</div>
          {t.assets?.map(id=><a key={id} href={'#/data?tab=history&asset='+encodeURIComponent(id)} onClick={close}>{id}</a>)}
          <button disabled={busy} onClick={()=>{setMode(t.mode);setDraft(d=>({...d,[t.mode]:t.text}));setHistory(false);input.current?.focus();}}>{t.failed?'重新编辑':'复用输入'}</button>
        </article>)}
        {busy&&<p role="status">{mode==='chat'?draft.chat+'\n'+(partial||'正在回答…'):'正在筛选 · '+draft.screen}</p>}
      </div>
      {history?<Button onClick={()=>setHistory(false)}>返回对话</Button>:<>
        <div className="assistant-compose">
          <Textarea ref={input} aria-label={modes[mode]} rows={3} placeholder={hints[mode]} value={draft[mode]} readOnly={busy}
            maxLength={mode==='AI'?4000:mode==='chat'?2000:500} onChange={e=>fill(e.target.value)}
            onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send();}}}/>
          <div><div className="assistant-modes" role="group" aria-label="助手模式">{(Object.keys(modes) as Mode[]).map(m=><button key={m} disabled={busy} aria-pressed={mode===m} onClick={()=>setMode(m)}>{modes[m]}</button>)}</div>
          <Button variant="primary" disabled={busy||!draft[mode].trim()||((mode==='AI'||mode==='PRICE')&&!monitor.write)} onClick={send}>{mode==='screen'||mode==='chat'?'发送':'设置'}</Button></div>
        </div>
        {mode!=='chat' && <small>{mode==='screen'?'每次独立筛选，条件将发送至 AI。':!monitor.write?'当前无法写入监控，请检查登录、权限和服务连接。':mode==='AI'?'使用联网搜索，确认时间和条件后保存。':'下一步选择标的和价格条件，保存后生效。'}</small>}
      </>}
    </section>}
    {seed&&monitor.write&&<Suspense fallback={<span role="status">加载监控设置…</span>}>
      <RuleEditor rule={null} seed={seed} onClose={()=>setSeed(undefined)} onSaved={()=>{
        add({mode:seed.type,text:seed.text,answer:'监控规则已保存，可在监控中心查看。'});
        setDraft(d=>({...d,[seed.type]:''})); monitor.refresh();
      }}/>
    </Suspense>}
  </>;
}
