import { useApp } from '../state/AppContext';
import { LoginButton } from '../components/AccountPanel';
import { Checkbox } from '../components/ui/checkbox';
import { Input } from '../components/ui/input';
import { NativeSelect } from '../components/ui/native-select';
import { Textarea } from '../components/ui/textarea';
import { Table } from '../components/ui/table';
import React,{useEffect,useState} from 'react';
import {Button,Card,Field,Modal,PageHead,Tabs} from '../components/ui';
import {defaultMonitorRules,collapseEvents,mergeHistory,monitorApi,monitorText,safeSource,useMonitoring,type Definition,type MonitorRule,type MonitorEvent,type EventPage} from '../state/Monitoring';
import {instrumentName,marketRequest,type SearchResponse} from '../services/realtimeMarket';
type Source={source:string;configured:boolean;status:string;checked_at:string|null};
type Status={sources:Source[];ai_remaining:number;ai_daily_limit:number;rule_limit:number;running:number};
type Target={domain:string;dataset:string;entity_id:string;metric:string};
const emptyRule=():Definition=>({name:'',type:'PRICE',instrument_id:'',combination:'ALL',conditions:[{field:'last_price',operator:'LT',threshold:''}],cooldown_minutes:30,browser_notify:false,once:false,schedule:{kind:'DAILY',timezone:'Asia/Shanghai',time:'09:00',weekday:1,hours:24}});
function newRule(type: string | null): Definition {
 if (type!=='ANNOUNCEMENT' && type!=='DATA' && type!=='AI') return emptyRule();
 return {...emptyRule(),type,domain:'market',dataset:'main',entity_id:'',metric:'',changes:'BOTH',category:'REPORT',question:'',trigger:'',domains:[]};
}
function ruleFromLocation(): Definition {
 const params = new URLSearchParams(location.hash.split('?')[1]);
 const preset = defaultMonitorRules.find(item=>item.id===params.get('preset'));
 return preset ? {...newRule(preset.rule.type),...preset.rule} : newRule(params.get('type'));
}
const date=(v:string|null)=>v?new Date(v).toLocaleString():'—';
const fields:Record<string,string>={last_price:'成交价',bid_price:'买价',ask_price:'卖价',index_value:'指数值',indicative_rate:'即期参考汇价',change_percent:'涨跌幅（%）'};
function localTime(value?: string) {
 const time = new Date(value ?? '');
 if (!Number.isFinite(time.getTime())) return '';
 return new Date(time.getTime() - time.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
export function RuleEditor({rule,onClose,onSaved,seed}:{seed?:{type:"AI"|"PRICE";text:string};rule:MonitorRule|null;onClose:()=>void;onSaved:()=>void}){
 const [d,setD]=useState<Definition>(()=>rule?.definition ?? (seed ? {...newRule(seed.type),question:seed.type==="AI"?seed.text:undefined} : ruleFromLocation())),[enabled,setEnabled]=useState(rule?.enabled??true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[query,setQuery]=useState(seed?.type==='PRICE'?seed.text:''),[matches,setMatches]=useState<{instrument_id:string;name:string}[]>([]),[targets,setTargets]=useState<Target[]>([]),[times,setTimes]=useState<string[]>([]),[searchState,setSearchState]=useState('');
 const [domains,setDomains]=useState(d.domains?.join(', ') ?? '');
 const missingTime=d.type==='AI' && d.schedule?.kind==='ONCE' && !localTime(d.schedule.at);
 const patch=(p:Partial<Definition>)=>setD(x=>({...x,...p}));
 useEffect(()=>{if(d.type!=='DATA')return;let live=true;monitorApi<{datasets:Target[]}>('targets').then(x=>{if(live)setTargets(x.datasets);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[d.type]);
 useEffect(()=>{const abort=new AbortController();if(!query.trim()){setMatches([]);return;}const timer=setTimeout(async()=>{setSearchState('搜索中…');try{const data=await marketRequest<SearchResponse>('search?q='+encodeURIComponent(query),abort.signal);setMatches(data.items.flatMap(item => item.name ? [{instrument_id:item.instrument_id,name:item.name}] : []));setSearchState(data.status==='OK'?(data.items?.length?'':'未找到匹配资产'):'等待来源查询，请稍后重试');}catch(e){if(!abort.signal.aborted)setSearchState(e instanceof Error?e.message:'搜索失败');}},600);return()=>{clearTimeout(timer);abort.abort();};},[query]);
 useEffect(()=>{if(d.type!=='AI' || missingTime){setTimes([]);return;}const abort=new AbortController();monitorApi<{times:string[]}>('schedule/preview','POST',d.schedule,abort.signal).then(v=>{setTimes(v.times);setError('');}).catch(e=>{if(!abort.signal.aborted){setTimes([]);setError(e.message);}});return()=>abort.abort();},[d.type,d.schedule,missingTime]);
 const save=async()=>{setBusy(true);setError('');try{await monitorApi(rule?'rules/'+rule.id:'rules',rule?'PUT':'POST',{version:rule?.version||0,enabled,definition:d.type==='AI'?{...d,domains:domains.split(/[,，]/).map(s=>s.trim()).filter(Boolean)}:d});onSaved();onClose();}catch(e){setError(e instanceof Error?e.message:'保存失败');}finally{setBusy(false);}};
 const changeType=(type:Definition['type'])=>{setDomains('');setD({...newRule(type),name:d.name});};
 return <Modal title={rule?'编辑监控':'新增监控'} onClose={()=>{if(!busy)onClose();}} wide footer={<><Button onClick={onClose} disabled={busy}>取消</Button><Button variant="primary" busy={busy} disabled={missingTime} onClick={save}>保存监控</Button></>}><div className="monitor-form">
  <Field label="名称"><Input value={d.name} maxLength={120} onChange={e=>patch({name:e.target.value})} placeholder="例如：招商银行低于 40 元"/></Field>
  <Field label="监控类型"><NativeSelect value={d.type} onChange={e=>changeType(e.target.value as Definition['type'])}>{['PRICE','DATA','ANNOUNCEMENT','AI'].map(t=><option key={t} value={t}>{monitorText(t)}</option>)}</NativeSelect></Field>
  {(d.type==='PRICE'||d.type==='ANNOUNCEMENT')&&<div className="monitor-span"><Field label="资产代码或名称"><Input value={query} onChange={e=>setQuery(e.target.value)} placeholder="输入代码或名称搜索"/></Field>{searchState&&<small role="status">{searchState}</small>}<div className="monitor-search">{matches.filter(m=>d.type!=='ANNOUNCEMENT'||/^EQUITY:(XSHG|XSHE|XHKG):/.test(m.instrument_id)).map(m=><button type="button" key={m.instrument_id} onClick={()=>{patch({instrument_id:m.instrument_id});setQuery('');}}>{m.name} <small>{m.instrument_id}</small></button>)}</div>{d.instrument_id&&<p>已选择：{instrumentName(d.instrument_id)} <small>{d.instrument_id}</small></p>}</div>}
  {d.type==='PRICE'&&<div className="monitor-span">
    <section className="monitor-condition-card" aria-labelledby="price-condition-heading">
      <header><h3 id="price-condition-heading">{d.instrument_id ? instrumentName(d.instrument_id) + ' 的价格提醒' : '价格提醒条件'}</h3>
        <NativeSelect aria-label="条件组合" value={d.combination} onChange={e=>patch({combination:e.target.value})}>
          <option value="ALL">全部满足</option><option value="ANY">任一满足</option>
        </NativeSelect>
      </header>
      {d.conditions?.map((c,i)=><React.Fragment key={i}>
        {i>0 && <div className="monitor-connector">{d.combination==='ANY'?'或':'且'}</div>}
        <div className="monitor-condition" role="group" aria-label={'条件 '+(i+1)}>
          <NativeSelect aria-label={'价格字段 '+(i+1)} value={c.field} onChange={e=>patch({conditions:d.conditions!.map((v,n)=>n===i?{...v,field:e.target.value}:v)})}>
            {Object.entries(fields).map(([v,n])=><option key={v} value={v}>{n}</option>)}
          </NativeSelect>
          <NativeSelect className="monitor-operator" aria-label={'判断方式 '+(i+1)} value={c.operator} onChange={e=>patch({conditions:d.conditions!.map((v,n)=>n===i?{...v,operator:e.target.value}:v)})}>
            {Object.entries({GT:'高于',LT:'低于',CROSS_UP:'向上突破',CROSS_DOWN:'向下突破'}).map(([v,n])=><option key={v} value={v}>{n}</option>)}
          </NativeSelect>
          <Input aria-label={'阈值 '+(i+1)} placeholder="阈值" inputMode="decimal" value={c.threshold} onChange={e=>patch({conditions:d.conditions!.map((v,n)=>n===i?{...v,threshold:e.target.value}:v)})}/>
          <Button disabled={d.conditions!.length===1} onClick={()=>patch({conditions:d.conditions!.filter((_,n)=>n!==i)})}>移除</Button>
        </div>
      </React.Fragment>)}
      <Button icon="plus" disabled={(d.conditions?.length||0)>=8} onClick={()=>patch({conditions:[...(d.conditions||[]),{field:'last_price',operator:'GT',threshold:''}]})}>添加条件</Button>
    </section>
    <p className="monitor-muted">共享最新行情；来源不提供的价格字段不会参与判断。</p><Field label="重复触发冷却（分钟）"><Input type="number" min="0" max="10080" value={d.cooldown_minutes} onChange={e=>patch({cooldown_minutes:Number(e.target.value)})}/></Field></div>}
  {d.type==='DATA'&&<><Field label="数据系列"><NativeSelect value={[d.domain,d.dataset,d.entity_id,d.metric].join('|')} onChange={e=>{const [domain,dataset,entity_id,metric]=e.target.value.split('|');patch({domain,dataset,entity_id,metric});}}><option value="">选择现有数据</option>{targets.map(t=><option key={[t.domain,t.dataset,t.entity_id,t.metric].join('|')} value={[t.domain,t.dataset,t.entity_id,t.metric].join('|')}>{t.entity_id} · {t.metric} · {t.dataset} / {t.domain}</option>)}</NativeSelect></Field><Field label="关注变化"><NativeSelect value={d.changes} onChange={e=>patch({changes:e.target.value})}><option value="BOTH">新记录与修订</option><option value="NEW">仅新记录</option><option value="REVISION">仅旧记录修订</option></NativeSelect></Field></>}
  {d.type==='ANNOUNCEMENT'&&<Field label="公告类别"><NativeSelect value={d.category} onChange={e=>patch({category:e.target.value})}><option value="REPORT">财报 / 业绩报告</option><option value="FORECAST">业绩预告 / 盈喜盈警</option><option value="DIVIDEND">分红 / 派息</option></NativeSelect></Field>}
  {d.type==='AI'&&<><div className="monitor-span"><Field label="关注问题"><Textarea rows={3} maxLength={4000} value={d.question} onChange={e=>patch({question:e.target.value})} placeholder="例如：关注腾讯最新发布的季度财报"/></Field><Field label="什么情况下提醒"><Textarea rows={2} maxLength={4000} value={d.trigger} onChange={e=>patch({trigger:e.target.value})} placeholder="例如：正式发布新的财报，且披露营收同比增长超过 10%"/></Field></div><Field label="限定来源域名（可选，逗号分隔）"><Input value={domains} onChange={e=>setDomains(e.target.value)} placeholder="例如：hkexnews.hk"/></Field><Field label="执行计划"><NativeSelect value={d.schedule?.kind} onChange={e=>patch({schedule:{...d.schedule!,kind:e.target.value}})}><option value="DAILY">每天</option><option value="WEEKLY">每周</option><option value="INTERVAL">固定间隔</option><option value="ONCE">仅一次</option></NativeSelect></Field><Field label="时区"><NativeSelect value={d.schedule?.timezone} onChange={e=>patch({schedule:{...d.schedule!,timezone:e.target.value}})}>{['Asia/Shanghai','Asia/Hong_Kong','America/New_York','UTC'].map(z=><option key={z}>{z}</option>)}</NativeSelect></Field>{['DAILY','WEEKLY'].includes(d.schedule?.kind||'')&&<Field label="时间"><Input type="time" value={d.schedule?.time} onChange={e=>patch({schedule:{...d.schedule!,time:e.target.value}})}/></Field>}{d.schedule?.kind==='WEEKLY'&&<Field label="星期"><NativeSelect value={d.schedule.weekday} onChange={e=>patch({schedule:{...d.schedule!,weekday:Number(e.target.value)}})}>{['一','二','三','四','五','六','日'].map((n,i)=><option key={n} value={i+1}>星期{n}</option>)}</NativeSelect></Field>}{d.schedule?.kind==='INTERVAL'&&<Field label="间隔小时"><Input type="number" min="1" max="8760" value={d.schedule.hours} onChange={e=>patch({schedule:{...d.schedule!,hours:Number(e.target.value)}})}/></Field>}{d.schedule?.kind==='ONCE'&&<Field label="执行时间（本机时区）"><Input type="datetime-local" defaultValue={localTime(d.schedule.at)} onChange={e=>patch({schedule:{...d.schedule!,at:e.target.value?new Date(e.target.value).toISOString():undefined}})}/></Field>}<p className="monitor-span monitor-muted">下次执行：{times.length?times.map(date).join('；'):'请填写有效时间'}。无新证据不提醒；所有规则合计默认每天 20 次。</p></>}
  {(d.type==='DATA'||d.type==='ANNOUNCEMENT')&&<p className="monitor-span monitor-muted">每 15 分钟检查。首次建立基准，不提醒已有历史记录。</p>}
  <label><Checkbox aria-label="保存后启用" checked={enabled} onCheckedChange={setEnabled}/> 保存后启用</label>
  <label><Checkbox aria-label="触发一次后暂停" checked={!!d.once} onCheckedChange={once=>patch({once})}/> 触发一次后暂停</label>
  <label className="monitor-span"><Checkbox aria-label="同时发送浏览器通知" checked={!!d.browser_notify} onCheckedChange={browser_notify=>patch({browser_notify})}/> 同时发送浏览器通知</label>
  {error&&<p className="monitor-span monitor-error" role="alert">{error}</p>}
 </div></Modal>;
}
function Evidence({body}:{body:Record<string,unknown>}){
 const labels:Record<string,string>={title:'标题',summary:'摘要',url:'原文',published_at:'来源发布时间',business_date:'业务日期',discovered_at:'发现时间',source:'来源',source_id:'来源',value:'数值',unit:'单位',change_kind:'变化',reason:'判断理由',error:'错误',values:'条件实际值',conditions:'条件',quote:'行情快照',scheduled_at:'计划时间',started_at:'执行时间',late_seconds:'延迟秒数'};
 const render=(key:string,value:unknown):React.ReactNode=>{
  const link=key==='url'?safeSource(value):null;if(link)return <a href={link} target="_blank" rel="noreferrer">查看来源 ↗</a>;
  if(key==='values'&&value&&typeof value==='object')return Object.entries(value).map(([f,v])=><div key={f}>{fields[f]||f}：{String(v)}</div>);
  if(key==='conditions'&&Array.isArray(value))return value.map((c,i)=><div key={i}>{fields[c.field]||c.field} · {({GT:'高于',LT:'低于',CROSS_UP:'向上突破',CROSS_DOWN:'向下突破'} as Record<string,string>)[c.operator]||c.operator} {c.threshold}</div>);
  if(key==='quote'&&value&&typeof value==='object'){const q=value as Record<string,unknown>;return <><strong>{instrumentName(String(q.instrument_id))}</strong>{Object.entries(fields).filter(([f])=>q[f]).map(([f,n])=>{const p=q[f] as {value:string;source_time:string|null};return <div key={f}>{n} {p.value} {String(q.currency||'')} <small>来源时间：{date(p.source_time)}</small></div>;})}<div>来源：{String(q.provider)} · {String(q.feed)}</div><details><summary>完整来源记录</summary><pre>{JSON.stringify(q,null,2)}</pre></details></>;}
  if(key.endsWith('_at')&&typeof value==='string')return date(value);
  if(value&&typeof value==='object')return <details><summary>查看记录</summary><pre>{JSON.stringify(value,null,2)}</pre></details>;
  return key==='error'?monitorText(String(value)):String(value??'—');
 };
 return <dl className="monitor-evidence">{Object.entries(body).map(([key,value])=><React.Fragment key={key}><dt>{labels[key]||key}</dt><dd>{render(key,value)}</dd></React.Fragment>)}</dl>;
}
export default function Monitoring(){
 const {user}=useApp();
 if(user?.permissions.includes('monitoring:read')) return <MonitorDashboard/>;
 return <><PageHead title="监控中心"/>
   <div className="monitor-empty">
     {user ? '当前账号没有查看监控的权限。' : <>
       <p>登录后可查看个人监控规则和触发记录。</p>
       <LoginButton>登录查看监控</LoginButton>
     </>}
   </div>
 </>;
}

function MonitorDashboard(){
 const section=(p:URLSearchParams)=>['events','status'].includes(p.get('tab')||'')?p.get('tab')!:'rules';
 const shared=useMonitoring();const canRead = !!shared.page;const params=new URLSearchParams(location.hash.split('?')[1]);const [tab,setTab]=useState(section(params)),[rules,setRules]=useState<MonitorRule[]>([]),[status,setStatus]=useState<Status|null>(null),[runs,setRuns]=useState<Record<string,unknown>[]>([]),[editor,setEditor]=useState<MonitorRule|null|undefined>(section(params)==='rules' && params.has('new')?null:undefined),[selected,setSelected]=useState<MonitorEvent|null>(null),[revision,reload]=useState(0),[error,setError]=useState(''),[busy,setBusy]=useState(''),[deleteRule,setDeleteRule]=useState<MonitorRule|null>(null),[permission,setPermission]=useState(typeof Notification==='undefined'?'unsupported':Notification.permission);
 const refresh=()=>{reload(n=>n+1);shared.refresh();};
 useEffect(()=>{const changed=()=>{const p=new URLSearchParams(location.hash.split('?')[1]);setTab(section(p));setSelected(null);setEditor(section(p)==='rules' && p.has('new')?null:undefined);};window.addEventListener('hashchange',changed);return()=>window.removeEventListener('hashchange',changed);},[]);
 useEffect(()=>{if(!canRead)return;let live=true;const load=()=>Promise.all([monitorApi<{items:MonitorRule[]}>('rules'),monitorApi<Status>('status'),monitorApi<{items:Record<string,unknown>[]}>('runs')]).then(([r,s,log])=>{if(live){setRules(r.items);setStatus(s);setRuns(log.items);}}).catch(e=>{if(live)setError(e.message);});void load();const t=setInterval(load,30000);return()=>{live=false;clearInterval(t);};},[revision,canRead,shared.page?.latest_id]);
 const {setPage}=shared;
 useEffect(()=>()=>setPage(collapseEvents),[setPage]);
 useEffect(()=>{const id=new URLSearchParams(location.hash.split('?')[1]).get('event');const found=shared.page?.items.find(e=>e.id===id);if(found && tab==='events')setSelected(found);},[shared.page,tab]);
 const action=async(key:string,fn:()=>Promise<unknown>)=>{setBusy(key);setError('');try{await fn();refresh();}catch(e){setError(e instanceof Error?e.message:'操作失败');}finally{setBusy('');}};
 const events=shared.page?.items ?? [];
 const cursor=shared.page?.next_cursor;
 const more=async()=>{
   if(!cursor)return;
   setPage(previous=>previous && {...previous,expanded:true});
   const page=await monitorApi<EventPage>('events?before='+encodeURIComponent(cursor));
   setPage(previous=>previous?.expanded && previous.next_cursor===cursor ? {...previous,items:mergeHistory(previous.items,page.items),next_cursor:page.next_cursor} : previous);
 };
 const read=async(id?:string)=>{
   const through=shared.page!.latest_id;
   if(id)await monitorApi('events/'+id+'/read','POST');
   else await monitorApi('events/read','POST',{through});
   const read_at=new Date().toISOString();
   setPage(previous=>previous && {...previous,items:previous.items.map(e=>
     !e.read_at && (id ? e.id===id : BigInt(e.id)<=BigInt(through)) ? {...e,read_at} : e)});
 };
 const open=(e:MonitorEvent)=>{setSelected(e);if(shared.write && !e.read_at)void action('read',()=>read(e.id));};
 return <><PageHead title="监控中心" actions={<><span className="monitor-muted" role="status">{shared.connection}{canRead&&!shared.write?" · 只读":""}</span>{canRead && <><Button onClick={async()=>{if('Notification' in window)setPermission(await Notification.requestPermission());}} disabled={permission==='unsupported'||permission==='granted'}>{permission==='granted'?'浏览器通知已开启':permission==='denied'?'浏览器通知被阻止':'开启浏览器通知'}</Button>{tab==='rules' && shared.write && <Button variant="primary" icon="plus" onClick={()=>setEditor(null)}>新增监控</Button>}</>}</>}/><Tabs value={tab} onChange={next=>{location.hash='/monitoring?tab='+next;}} items={[{id:'rules',label:'监控规则',count:rules.length},{id:'events',label:'触发记录',count:shared.page?.unread},{id:'status',label:'运行状态'}]}/>{(error||shared.error)&&<p className="monitor-error" role="alert">{error||shared.error} <Button onClick={()=>{setError('');refresh();}}>重试</Button></p>}
 {canRead&&tab==='rules'&&<Card><div className="monitor-table-wrap"><Table className="monitor-table"><thead><tr><th>监控</th><th>类型</th><th>状态</th><th>下次检查</th>{shared.write && <th>操作</th>}</tr></thead><tbody>{rules.map(r=><tr key={r.id}><td><strong>{r.name}</strong><small>{r.definition.instrument_id?instrumentName(r.definition.instrument_id):r.definition.entity_id||r.definition.question}</small></td><td>{monitorText(r.kind)}</td><td>{r.enabled?monitorText(r.status):'已暂停'}</td><td>{date(r.next_at)}</td>{shared.write && <td><Button disabled={!!busy} onClick={()=>setEditor(r)}>编辑</Button><Button disabled={!!busy} onClick={()=>action(r.id,()=>monitorApi('rules/'+r.id,'PUT',{version:r.version,enabled:!r.enabled,definition:r.definition}))}>{r.enabled?'暂停':'恢复'}</Button><Button disabled={!!busy||!r.enabled} onClick={()=>action(r.id,()=>monitorApi('rules/'+r.id+'/check','POST',{version:r.version}))}>立即检查</Button><Button disabled={!!busy} onClick={()=>setDeleteRule(r)}>删除</Button></td>}</tr>)}</tbody></Table>{!rules.length&&<p className="monitor-empty">还没有监控规则。{shared.write && '创建条件，满足后自动提醒。'}</p>}</div></Card>}
 {canRead&&tab==='events'&&<Card title="触发记录" action={shared.write && <Button disabled={!shared.page?.unread||!!busy} onClick={()=>action('read',()=>read())}>全部已读</Button>}><div>{events.map(e=><button className="monitor-event-row" key={e.id} onClick={()=>open(e)}><span>{!e.read_at&&<i className="monitor-dot"/>}{e.title}</span><small>{monitorText(e.kind)} · {date(e.created_at)}</small></button>)}{!events.length&&<p className="monitor-empty">暂无触发记录</p>}{cursor&&<Button disabled={!!busy} onClick={()=>action('more',more)}>更早记录</Button>}</div></Card>}
 {canRead&&tab==='status'&&<><div className="monitor-status-grid"><Card title="任务运行"><p>运行中 {status?.running??'—'} · 启用 {rules.filter(r=>r.enabled).length} / {status?.rule_limit??'—'}</p><p className="monitor-muted">后端在线时持续执行；网页关闭后事件仍保留。</p></Card><Card title="AI 执行额度"><p>今日剩余 {status?.ai_remaining??'—'} / {status?.ai_daily_limit??'—'} 次</p><p className="monitor-muted">按上海时区重置；手动检查、验证和重试均计入。</p></Card></div><Card title="来源状态"><div className="monitor-table-wrap"><Table className="monitor-table"><thead><tr><th>来源</th><th>状态</th><th>最近检查</th><th/></tr></thead><tbody>{status?.sources.map(s=><tr key={s.source}><td>{{qwen:'千问联网搜索',openai:'OpenAI 联网搜索',cninfo:'巨潮资讯 · A 股',hkex:'披露易 · 港股'}[s.source]||s.source}</td><td>{monitorText(s.status)}</td><td>{date(s.checked_at)}</td><td>{shared.write && <Button disabled={!!busy||!s.configured} busy={busy===s.source} onClick={()=>action(s.source,()=>monitorApi('sources/'+s.source+'/check','POST'))}>验证连接</Button>}</td></tr>)}</tbody></Table></div></Card><Card title="最近执行"><div className="monitor-table-wrap"><Table className="monitor-table"><thead><tr><th>规则</th><th>执行时间</th><th>结果</th></tr></thead><tbody>{runs.map(r=><tr key={String(r.id)}><td>{rules.find(v=>v.id===r.rule_id)?.name||'已删除规则'}</td><td>{date(String(r.started_at))}</td><td><details><summary>{monitorText(String(r.status))}</summary><Evidence body={r.detail as Record<string,unknown>}/></details></td></tr>)}</tbody></Table></div></Card></>}
 {shared.write&&editor!==undefined&&<RuleEditor rule={editor} onClose={()=>setEditor(undefined)} onSaved={refresh}/>}
 {selected&&<Modal drawer title={selected.title} onClose={()=>setSelected(null)}><p>{monitorText(selected.kind)} · {date(selected.created_at)}</p><Evidence body={selected.body}/></Modal>}
 {deleteRule&&<Modal title="删除监控" onClose={()=>setDeleteRule(null)} footer={<><Button onClick={()=>setDeleteRule(null)}>取消</Button><Button variant="danger" busy={!!busy} onClick={()=>action('delete',async()=>{await monitorApi('rules/'+deleteRule.id+'?version='+deleteRule.version,'DELETE');setDeleteRule(null);})}>删除</Button></>}><p>删除“{deleteRule.name}”？已有触发记录将保留。</p></Modal>}
 </>;
}

