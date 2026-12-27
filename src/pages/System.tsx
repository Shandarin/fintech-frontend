import { useEffect, useState } from 'react';
import { Badge, Button, Card, PageHead } from '../components/ui';
import { Table } from '../components/ui/table';
import { RetryNotice, LoadingStatus } from '../components/RequestStatus';
import { isFiniteNumber, isRecord, isText } from '../lib/validation';
import { requestJson } from '../services/httpClient';
import { read } from '../services/replay';
import { statusTitle } from '../features/replay/model';

const componentNames = new Map([['mysql','MySQL'],['redis','Redis'],['clickhouse','ClickHouse'],['flink','Flink'],['kafka','Kafka'],['controller','回放控制器'],['inference','模型推理']]);
const serviceNames = new Map([['data','数据服务'],['feature','特征服务'],['alert','预警服务']]);
const serviceState = new Map([['embedded','进程内'],['registered','已注册'],['unresolved','未发现']]);
const localTime=(s:string)=>new Date(s).toLocaleString('zh-CN',{hour12:false});
async function inspect(signal:AbortSignal) {
  const started=performance.now();
  const [status,ops,market]=await Promise.all([
    read<unknown>('stream/status',signal),read<unknown>('stream/operations',signal),
    requestJson('/market-api/v1','assets?limit=1',{signal}).then(r=>
      r.status===200 && isRecord(r.body) && Array.isArray(r.body.items)).catch(()=>false),
  ]);
  const elapsed=performance.now()-started;
  if (!isRecord(status)||!isRecord(status.components)||!Object.values(status.components).every(v=>typeof v==='boolean')||
    typeof status.ready!=='boolean'||!isRecord(ops)||!isText(ops.checked_at)||!isRecord(ops.services)||
    !Array.isArray(ops.sessions)||!Array.isArray(ops.policies)||!isFiniteNumber(ops.ttl_seconds)) throw new Error();
  const services=Object.entries(ops.services).flatMap(([name,v])=>isText(v)&&serviceState.has(v)?[{name,state:v}]:[]);
  const sessions=ops.sessions.flatMap((s:unknown)=>{
    if (!isRecord(s)||!isText(s.session_id)||!isText(s.model_id)||!isText(s.status)||!isText(s.created_at)||!isText(s.updated_at)||
      !isFiniteNumber(s.result_count)||!isFiniteNumber(s.expected_results)||!isFiniteNumber(s.sent)) return [];
    const ms=Date.parse(s.updated_at)-Date.parse(s.created_at);
    return [{id:s.session_id,model:s.model_id,status:s.status,expected:s.expected_results,count:s.result_count,
      sent:s.sent,start:s.created_at,ms:ms>0 && s.status==='COMPLETED'?ms:null}];
  });
  const policies=ops.policies.flatMap((p:unknown)=>isRecord(p)&&isFiniteNumber(p.version)&&isFiniteNumber(p.ttl_seconds)&&isText(p.changed_at)?
    [{id:p.version,ttl:p.ttl_seconds,date:p.changed_at,source:isFiniteNumber(p.restored_from)?p.restored_from:null}]:[]);
  return {market,checked:ops.checked_at,elapsed,services,components:Object.entries(status.components).sort((a,b)=>Number(a[1])-Number(b[1])),ready:status.ready,ttl:ops.ttl_seconds,sessions,policies};
}

export default function System() {
  const [data,setData]=useState<Awaited<ReturnType<typeof inspect>>>();
  const [failed,fail]=useState(false);
  const [rev,refresh]=useState(0);
  useEffect(()=>{
    const c=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function load(){
      try {
        const next=await inspect(c.signal);
        if (!c.signal.aborted) { setData(next);fail(false); }
      } catch { if(!c.signal.aborted) fail(true); }
      if(!c.signal.aborted) timer=setTimeout(load,15000);
    }
    void load();
    return ()=>{c.abort();clearTimeout(timer);};
  },[rev]);

  return <>
    <PageHead title="服务状态" actions={<Button icon="refresh" onClick={()=>refresh(n=>n+1)}>刷新</Button>}/>
    {failed && <RetryNotice message={'服务状态读取失败'+(data?'，上次成功检查于 '+localTime(data.checked):'')} onRetry={()=>refresh(n=>n+1)}/>}
    {!failed && !data && <LoadingStatus/>}
    {data && <div className="ev-page" data-operations>
      <Card title={failed?'上次检查结果':'功能状态'} action={<span className="muted">{localTime(data.checked)} · 每 15 秒刷新</span>}>
        <div className="ev-health">{[
          {name:'行情目录',ok:data.market,status:data.market?'可读取':'读取失败'},
          {name:'历史回放',ok:data.ready,status:data.ready?'已就绪':'尚未就绪'},
          ...data.services.map(s=>({name:serviceNames.get(s.name)||s.name,ok:s.state!=='unresolved',status:serviceState.get(s.state)}))
        ].sort((a,b)=>Number(a.ok)-Number(b.ok)).map(s=><div key={s.name}><span>{s.name}</span><Badge tone={s.ok?'neutral':'red'} dot>{s.status}</Badge></div>)}</div>
      </Card>
      <details><summary>依赖与耗时</summary>
      <Card title="回放链路" action={<Badge tone={data.ready?'green':'amber'} dot>{data.ready?'回放就绪':'尚未就绪'}</Badge>}>
        <div className="ev-health">{data.components.map(([name,up])=>
          <div key={name}><span>{componentNames.get(name)||name}</span><Badge tone={up?'green':'red'} dot>{up?'正常':'异常'}</Badge></div>)}</div>
        <div className="ev-note">本次浏览器读取耗时 {data.elapsed.toFixed(1)} ms</div>
      </Card>

        <Card title="服务发现" subtitle="紧凑部署在同一进程内调用。独立部署通过 Redis 发现服务，健康实例每 4 秒续约，12 秒过期。">
          <dl className="key-values ev-services">{data.services.map(s=>
            <div key={s.name}><dt>{serviceNames.get(s.name)||s.name}</dt><dd><Badge tone={s.state==='unresolved'?'red':'neutral'}>{serviceState.get(s.state)}</Badge></dd></div>)}</dl>
        </Card>
      </details>
        {!!data.policies.length && <details><summary>特征缓存策略 · {data.ttl} 秒</summary><Card title="特征缓存策略" action={<Badge>当前生效 {data.ttl} 秒</Badge>}>
          <div className="table-scroll"><Table className="data-table"><thead><tr><th>版本</th><th>有效期</th><th>变更时间</th><th>来源</th></tr></thead>
            <tbody>{data.policies.map(p=><tr key={p.id}><td>v{p.id}</td><td>{p.ttl} 秒</td><td>{localTime(p.date)}</td><td>{p.source?'恢复 v'+p.source:'设定'}</td></tr>)}</tbody>
          </Table></div>
        </Card></details>}
      {!!data.sessions.length && <details><summary>最近回放 · {data.sessions.length} 个会话</summary><Card title="最近回放" subtitle="在途数按已发观测减已落库结果估计，计数可能异步。完成耗时从创建到最后更新，包含排队、预热与调度时间。">
        <div className="table-scroll"><Table className="data-table"><thead><tr><th>开始时间</th><th>会话</th><th>模型版本</th><th>状态</th><th>已完成 / 预计</th><th>在途</th><th>完成耗时</th></tr></thead>
          <tbody>{data.sessions.map(s=><tr key={s.id}>
            <td>{localTime(s.start)}</td><td><a className="text-link" title={s.id} href={'#/regimes?'+new URLSearchParams({model:s.model,session:s.id})}>{s.id.slice(0,8)}</a></td>
            <td title={s.model}>{s.model.slice(-8)}</td><td>{statusTitle(s.status)}</td>
            <td>{s.count} / {s.expected}</td><td>{Math.max(0,s.sent-s.count)}</td><td>{s.ms===null?'—':(s.ms/1000).toFixed(3)+' s'}</td>
          </tr>)}</tbody></Table></div>
      </Card></details>}
    </div>}
  </>;
}
