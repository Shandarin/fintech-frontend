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
  const [status,ops]=await Promise.all([
    read<unknown>('stream/status',signal),read<unknown>('stream/operations',signal),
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
  return {checked:ops.checked_at,elapsed,services,components:Object.entries(status.components).sort((a,b)=>Number(a[1])-Number(b[1])),ready:status.ready,ttl:ops.ttl_seconds,sessions,policies};
}

export default function System() {
  const [data,setData]=useState<Awaited<ReturnType<typeof inspect>>>();
  const [market,setMarket]=useState<boolean>();
  const [checked,setChecked]=useState('');
  const [busy,setBusy]=useState(false);
  const [failed,fail]=useState(false);
  const [rev,refresh]=useState(0);
  useEffect(()=>{
    const c=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function load(){
      setBusy(true);
      const [replay,catalog]=await Promise.allSettled([
        inspect(c.signal),
        requestJson('/market-api/v1','assets?limit=1',{signal:c.signal})
      ]);
      if(c.signal.aborted)return;
      setChecked(new Date().toISOString());
      setBusy(false);
      setMarket(catalog.status==='fulfilled' && catalog.value.status===200 && isRecord(catalog.value.body) && Array.isArray(catalog.value.body.items));
      fail(replay.status==='rejected');
      if(replay.status==='fulfilled')setData(replay.value);
      timer=setTimeout(load,15000);
    }
    void load();
    return ()=>{c.abort();clearTimeout(timer);};
  },[rev]);

  return <>
    <PageHead title="服务状态" actions={<Button icon="refresh" busy={busy} onClick={()=>refresh(n=>n+1)}>刷新</Button>}/>
    {!checked && <LoadingStatus/>}
    {checked && <Card title="功能状态" action={<small className="muted">检查于 {localTime(checked)} · 每 15 秒刷新</small>}>
      <div className="ev-health">
        <div><span>行情目录</span><Badge tone={market?'green':'red'} dot>{market?'可读取':'读取失败'}</Badge></div>
        <div><span>历史回放</span><Badge tone={failed?'red':data?.ready?'green':'amber'} dot>{failed?'检查失败':data?.ready?'已就绪':'尚未就绪'}</Badge></div>
      </div>
    </Card>}
    {failed && <RetryNotice message={'回放状态读取失败'+(data?'，下方为上次成功结果 · '+localTime(data.checked):'')} onRetry={()=>refresh(n=>n+1)}/>}
    {data && <div className="ev-page" data-operations>
      <details><summary>依赖与耗时</summary>
      <Card title="回放链路" action={<Badge tone={data.ready?'green':'amber'} dot>{data.ready?'回放就绪':'尚未就绪'}</Badge>}>
        <div className="ev-health">{data.components.map(([name,up])=>
          <div key={name}><span>{componentNames.get(name)||name}</span><Badge tone={up?'green':'red'} dot>{up?'正常':'异常'}</Badge></div>)}</div>
        <div className="ev-note">回放状态读取耗时 {data.elapsed.toFixed(1)} ms</div>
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
