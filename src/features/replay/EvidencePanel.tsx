import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, FileDown } from 'lucide-react';
import { Badge, Button, Card, Field, Info, SearchBox } from '../../components/ui';
import { NativeSelect } from '../../components/ui/native-select';
import { Table } from '../../components/ui/table';
import { Input } from '../../components/ui/input';
import RecordSource from '../../components/RecordSource';
import { LoadingStatus, RetryNotice } from '../../components/RequestStatus';
import { downloadFile } from '../../lib/files';
import { isDate } from '../../lib/validation';
import { pages } from '../../services/pagedApi';
import { read } from '../../services/replay';
import { modelFrom, sessionFrom, latestReplay, statusTitle, featureTitle, regimeName, regimeProbability } from './model';
import { evidenceLink, parseCatalog, parseReport, parseSequences, parseTrace, type Run } from './evidence';

const labelRate = (v:number|null) => v===null ? '—' : regimeProbability(v,2);
const num = (v:number|null) => v===null ? '—' : v.toLocaleString('zh-CN',{maximumFractionDigits:5});
function Save({name,data}:{name:string;data:unknown}) {
  return <Button variant="ghost" onClick={()=>downloadFile(name+'.json', JSON.stringify(data,null,2),'application/json')}>
    <FileDown size={15}/>导出明细</Button>;
}
function Fetch<T>({load,children,title}:{load:(s:AbortSignal)=>Promise<T>; children:(v:T)=>React.ReactNode; title:string}) {
  const [version,retry]=useState(0);
  const [data,setData]=useState<T>();
  const [failed,fail]=useState(false);
  // The owner keys this boundary by the entire selection. Never display a stale result for a new model or day.
  useEffect(()=>{
    const c=new AbortController();
    fail(false);
    load(c.signal).then(value=>{ if(!c.signal.aborted) setData(value); })
      .catch(()=>{ if(!c.signal.aborted) fail(true); });
    return ()=>c.abort();
  },[version]);
  if(failed) return <RetryNotice message={title+'读取失败，请核对版本和日期'} onRetry={()=>retry(n=>n+1)}/>;
  if(data===undefined) return <LoadingStatus message={'正在读取'+title}/>;
  return <>{children(data)}</>;
}
function CatalogPanel({run}:{run:Run}) {
  const [query,search]=useState('');
  const [gaps,setGaps]=useState(false);
  const {session}=run;
  return <Fetch title="特征目录" load={async signal=>parseCatalog(await read('features/catalog?'+new URLSearchParams({session_id:session.session_id}),signal),run)}>{data=>{
    const shown=data.items.filter(f=>(!gaps||f.missing) &&
      [featureTitle(f.name),f.name,f.group,f.formula,...f.inputs].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
    return <Card title={'特征目录 · '+data.items.length+' 项'} action={<Save name={'catalog-'+data.session_id} data={data}/>}>
      <div className="ev-line">
        <SearchBox value={query} onChange={search} placeholder="名称、公式或输入来源"/>
        <label><input type="checkbox" checked={gaps} onChange={e=>setGaps(e.target.checked)}/> 仅看缺失</label>
        <span className="ev-push">已保存 {data.observations} / {data.expected_results} 日　模型输入 {run.model.feature_names.length} 列</span>
      </div>
      {!!shown.length && <div className="table-scroll"><Table className="data-table" aria-label="特征目录">
        <thead><tr><th>特征与模型列号</th><th>计算口径与来源</th><th>有效观测区间</th><th>有效 / 缺失</th><th>核对</th></tr></thead>
        <tbody>{shown.map(f=><tr key={f.name}>
          <td><b>{featureTitle(f.name)}</b><small>{f.name}　#{f.positions.join(' · ')}</small></td>
          <td className="ev-wrap">{f.formula || f.group || '—'}<small>{f.inputs.join(' · ')}{f.window ? '　窗口 '+f.window : ''}</small></td>
          <td>{f.first_date && f.last_date ? f.first_date+' 至 '+f.last_date : '—'}</td>
          <td>{f.valid} / <b className={f.missing?'negative':''}>{f.missing}</b></td>
          <td>{f.last_date && <a className="text-link" href={evidenceLink(session,'trace',f.last_date,'',f.name)}>查来源</a>}</td>
        </tr>)}</tbody>
      </Table></div>}
    </Card>;
  }}</Fetch>;
}

function ImpactPanel({run}:{run:Run}) {
  const [metric,change]=useState<'flip_rate'|'mean_tv'>('flip_rate');
  return <Fetch title="模型分析" load={async signal=>parseReport(await read('models/'+encodeURIComponent(run.model.model_id)+'/evidence',signal),run)}>
    {report=>report && <>
      <Card title="分组特征重要性" action={<Save name={'analysis-'+report.model_id} data={report}/>}>
        <div className="ev-line">
          <Badge tone="amber">原测试段</Badge><b>{report.first_date} 至 {report.last_date}</b>
          <span>{report.rows} 个观测日</span>
          <Info label="敏感度计算">固定模型，将一组输入替换为训练期中位数，按原顺序推理。状态改变率按天计。平均概率变化取三态概率差绝对值之和的一半再求日均。各组独立计算，不可相加。</Info>
          <div className="ev-push"><NativeSelect aria-label="重要性指标" value={metric} onChange={e=>change(e.target.value==='mean_tv'?'mean_tv':'flip_rate')}>
            <option value="flip_rate">状态改变率</option><option value="mean_tv">平均概率变化</option></NativeSelect></div>
        </div>
        <div className="ev-bars" aria-label="分组敏感度图">
          {[...report.groups].sort((a,b)=>b[metric]-a[metric]).map(g=><details key={g.name}>
            <summary><span>{g.name}</span><span className="ev-track"><span style={{width:100*g[metric]+'%'}}/></span>
              <b title={String(g[metric])}>{labelRate(g[metric])}</b>
              <span>{metric==='flip_rate'?g.flips+' 天':g.features.length+' 列'}</span></summary>
            <p>{g.features.map(featureTitle).join('　·　')}</p>
          </details>)}
        </div>
        <p className="ev-note">逐组替换为训练期中位数后重新推理。数值越高，模型对这组输入越敏感。该指标无法单独证明准确率提升。</p>
      </Card>
      {!!report.warnings.length && <Card title="预警回测" subtitle="原测试段已参与研究复盘。每次首次触发只匹配未来 1 至 30 个观测日的一次风险越线。未观测到完整窗口的未命中事件单列。">
        {report.warnings.map(w=><section className="ev-warning" key={w.version}>
          <div><b>{w.name}</b><small>{w.target}</small></div>
          <div><span>精确率</span><strong>{labelRate(w.precision)}</strong><small>{w.early_hits} / {w.scored} 次</small></div>
          <div><span>召回率</span><strong>{labelRate(w.recall)}</strong><small>{w.early_hits} / {w.onsets} 次</small></div>
          <div><span>月均未命中</span><strong>{num(w.unmatched_per_month)}</strong><small>待观察 {w.censored} 次</small></div>
          <div><span>平均提前</span><strong>{w.mean_lead_days===null?'—':num(w.mean_lead_days)+' 日'}</strong><small>共触发 {w.events} 次</small></div>
        </section>)}
        <p className="ev-note">只计提前 1 至 30 个观测日的首次命中。这里检验风险越线，不能据此判断熊市拐点。原测试段已经复盘过。</p>
      </Card>}
    </>}
  </Fetch>;
}

function CepPanel({run}:{run:Run}) {
  const [window,resize]=useState(10);
  const [revision,refresh]=useState(0);
  const {session}=run;
  const active=['RUNNING','QUEUED','DRAINING'].includes(session.status);
  useEffect(()=>{
    if(!active) return;
    const timer=setInterval(()=>refresh(n=>n+1),15000);
    return ()=>clearInterval(timer);
  },[active]);
  return <Card title="复杂事件处理 · CEP" action={<div className="ev-switch">
    <NativeSelect value={window} aria-label="事件窗口" onChange={e=>resize(Number(e.target.value))}>
      {[3,5,10,20,30,60].map(n=><option key={n} value={n}>限 {n} 个观测日</option>)}</NativeSelect>
    <Button variant="ghost" icon="refresh" onClick={()=>refresh(n=>n+1)}>刷新</Button></div>}>
    <Fetch key={window+'-'+revision} title="事件序列" load={async signal=>parseSequences(await read('stream/sessions/'+encodeURIComponent(session.session_id)+'/cep?window='+window,signal),run,window)}>
      {data=>data.supported && <>
        <div className="ev-line"><b>波动上升 → 5 日动量为负 → 转入熊市</b>
          <Info label="事件匹配规则">依次在三个不同交易观测日满足条件，首尾距离不能超过所选窗口。按回放事件时间排序，遇到缺失日会等到数据补齐。价格资产的波动率和动量用小数表示，债券用百分点。点击任意步骤核对输入。匹配完成日用于确认事件。</Info>
          <span>已处理 {data.processed} 日{data.through && ' · 截至 '+data.through}</span>
          <span className="ev-push">超时 {data.expired}　待确认 {data.pending}</span><Badge tone="amber">匹配 {data.items.length} 次</Badge>
          <Save name={'cep-'+session.session_id+'-'+window} data={data}/></div>
        {data.items.map(item=><div className="ev-chain" key={item.event_id}>
          <b>相距 {item.span} 日</b>
          {item.steps.map((s,i)=><div key={s.event_id}>
            {i>0 && <ArrowRight size={14}/>}
            <a href={evidenceLink(session,'trace',s.business_date,s.event_id)}>
              <time>{s.business_date}</time><b>{s.title}</b>
              <small title={s.metric}>{s.condition}</small>
              <small title={s.previous+' → '+s.value}>{s.metric==='state_id' ? [s.previous,s.value].map(n=>regimeName(run.model.state_names?.[n])||String(n)).join(' → ') : num(s.previous)+' → '+num(s.value)}</small>
            </a></div>)}
        </div>)}
      </>}
    </Fetch>
  </Card>;
}
const matchName:Record<string,string>={snapshot:'冻结快照',current_verified:'与现版本核对',frozen_record:'冻结记录号',aligned_value:'对齐值相同'};
function TracePanel({run,params}:{run:Run;params:URLSearchParams}) {
  const {session,model}=run;
  const date=params.get('date') || session.end_date, event=params.get('event') || '', feature=params.get('feature') || '';
  const query=new URLSearchParams({session_id:session.session_id,...(event?{event_id:event}:{date})});
  if(feature) query.set('feature',feature);
  // The keyed request remounts the list. Keep its position without scrolling the page.
  const listScroll=useRef(0);
  const revealFeature=useCallback((list:HTMLDivElement|null)=>{
    if(!list) return;
    list.scrollTop=listScroll.current;
    const active=list.querySelector('a[aria-current="true"]');
    if(active) {
      const box=list.getBoundingClientRect(), row=active.getBoundingClientRect();
      if(row.top<box.top || row.bottom>box.bottom) {
        list.scrollTop+=(row.top+row.bottom-box.top-box.bottom)/2;
      }
    }
    return ()=>{listScroll.current=list.scrollTop;};
  },[]);
  return <>
    <div className="ev-line ev-pick">
      <Field label="观测日"><Input type="date" min={session.start_date} max={session.end_date} value={date} onChange={e=>{
        if(isDate(e.target.value)) location.hash=evidenceLink(session,'trace',e.target.value,'',feature);
      }}/></Field>
      <Field label="追溯范围"><NativeSelect value={feature} onChange={e=>{location.hash=evidenceLink(session,'trace',date,event,e.target.value);}}>
        <option value="">当日全部输入</option>
        {[...new Set(model.feature_names)].map(name=><option key={name} value={name}>{featureTitle(name)}</option>)}
      </NativeSelect></Field>
      <a className="text-link ev-push" href={'#/regimes?'+new URLSearchParams({session:session.session_id,model:session.model_id,date})}>查看当日回放</a>
    </div>
    <Fetch key={String(query)} title="输入来源" load={async signal=>parseTrace(await read('features/trace?'+query,signal),run,date,event)}>
      {trace=><>
        <Card title={trace.asset_id+' · '+trace.business_date+' · '+regimeName(trace.state_name)}
          action={<Save name={'trace-'+trace.event_id} data={trace}/>}>
          <div className="ev-line ev-path">
            <b>原始记录</b><ArrowRight size={14}/><b>清洗与对齐</b><ArrowRight size={14}/>
            <b>{trace.feature_version}</b><ArrowRight size={14}/><b>{trace.model_id}</b>
          </div>
          <details className="ev-ids"><summary>事件与版本摘要</summary>
            <dl className="key-values">
              <div><dt>事件</dt><dd>{trace.event_id}</dd></div><div><dt>会话</dt><dd>{trace.session_id}</dd></div>
              <div><dt>处理时间</dt><dd>{trace.processed_at}</dd></div>
              <div><dt>模型 SHA-256</dt><dd>{trace.model_sha256}</dd></div><div><dt>快照 SHA-256</dt><dd>{trace.snapshot_sha256}</dd></div>
            </dl>
          </details>
          {trace.notes.map(note=><p key={note} className="ev-note">{note}</p>)}
        </Card>
        <div className="ev-trace">
          <Card title="模型输入" subtitle="选择一个特征，查看其可核验的窗口来源。空值表示没有保存。">
            <div className="ev-list" ref={revealFeature}>{Object.entries(trace.features).map(([name,value])=>
              <a key={name} aria-current={feature===name?'true':undefined} href={evidenceLink(session,'trace',date,trace.event_id,name)}>
                <span>{featureTitle(name)}</span><b title={value===null?'':String(value)}>{num(value)}</b></a>)}</div>
          </Card>
          {!!trace.sources.length && <Card title={(feature?featureTitle(feature):'源记录')+' · '+trace.sources.length+' 条'}
            subtitle="对齐值相同表示当前记录与快照数值相符。缺少原记录号时无法确认历史修订版。可用时间只显示有依据的时点。">
            <div className="ev-list">{trace.sources.map((s,i)=><details key={i} open={i===0} className="ev-source">
              <summary><time>{s.business_date}</time>　<b>{s.entity_id}</b>　{s.value}　<Badge>{matchName[s.match] || s.match}</Badge></summary>
              <dl className="key-values">
                {([['来源',s.domain+' · '+s.metric],['记录号',s.record_id],['原件位置',s.source_locator],['批次',s.batch_id],['版本',s.revision],
                  ['可用时间',s.available_at],['来源编号',s.source_id],['文件 SHA-256',s.sha256],['关联特征',s.features.map(featureTitle).join('、')]]
                ).map(([name,value])=>value && <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
              </dl>
              {(s.domain==='indicator'||s.domain==='market') && /^[a-f0-9]{64}$/.test(s.record_id) && s.batch_id &&
                <RecordSource domain={s.domain} recordId={s.record_id}/>}
            </details>)}</div>
          </Card>}
        </div>
      </>}
    </Fetch>
  </>;
}

const views=[['catalog','特征目录'],['impact','重要性与回测'],['cep','复杂事件'],['trace','单日溯源']];
async function options(signal:AbortSignal) {
  const [available,list]=await Promise.all([pages<unknown>('api/v1/models',signal),pages<unknown>('api/v1/stream/sessions',signal)]);
  const models=available.flatMap(m=>modelFrom(m)??[]),sessions=list.flatMap(s=>sessionFrom(s)??[]);
  const preferred=[...new Set(models.map(m=>m.asset_id))].flatMap(asset=>latestReplay(models,sessions,asset)??[]);
  const variants=sessions.flatMap(session=>{
    const model=models.find(m=>m.model_id===session.model_id);
    return model?[{model,session}]:[];
  });
  return {preferred,variants};
}
export default function Evidence() {
  const [hash,update]=useState(location.hash);
  useEffect(()=>{
    const change=()=>update(location.hash);
    window.addEventListener('hashchange',change);
    return ()=>window.removeEventListener('hashchange',change);
  },[]);
  const params=new URLSearchParams(hash.split('?')[1]);
  const id=params.get('session'), model=params.get('model');
  const view=views.find(v=>v[0]===params.get('view'))?.[0] || 'catalog';
  return <div className="ev-page"><Fetch title="回放清单" load={options}>{({preferred,variants})=>{
    const run=id ? variants.find(r=>r.session.session_id===id && (!model||r.model.model_id===model)) :
      model ? variants.find(r=>r.model.model_id===model) : preferred.find(r=>r.model.asset_id==='沪深300') || preferred[0] || variants[0];
    const choices=[...preferred,...variants.filter(r=>!preferred.some(p=>p.session.session_id===r.session.session_id))];
    return <>
      <div className="ev-line ev-filter">
        <Field label="研究标的与版本"><NativeSelect value={run?.model.model_id||''} onChange={e=>{
          const next=choices.find(r=>r.model.model_id===e.target.value);
          if(next) location.hash=evidenceLink(next.session,view);
        }}>
          {!run && <option value="" disabled>选择模型</option>}
          {[...new Map(choices.map(r=>[r.model.model_id,r.model])).values()].map(m=>
            <option key={m.model_id} value={m.model_id}>{m.asset_id} · {m.model_id.slice(-8)}</option>)}
        </NativeSelect></Field>
        {run && <Field label="回放记录"><NativeSelect value={run.session.session_id} onChange={e=>{
          const next=variants.find(r=>r.session.session_id===e.target.value);
          if(next) location.hash=evidenceLink(next.session,view);
        }}>{choices.filter(r=>r.model.model_id===run.model.model_id).map(({session:s})=>
          <option key={s.session_id} value={s.session_id}>{s.start_date} — {s.end_date} · {statusTitle(s.status)} · {s.session_id.slice(-6)}</option>)}
        </NativeSelect></Field>}
        {run && <span className="ev-push">{run.model.feature_version}　训练截止 {run.model.training_end}</span>}
      </div>
      {!run && (model||id) && <RetryNotice message="当前会话与模型不匹配或不在回放清单内" onRetry={()=>{location.hash='#/regimes?tab=evidence';}}/>}
      {run && <>
        <nav aria-label="研究证据" className="ev-nav">{views.map(([key,label])=>
          <a key={key} aria-current={key===view?'page':undefined} href={evidenceLink(run.session,key,params.get('date')||'')}>{label}</a>)}</nav>
        <div className="ev-group" key={run.session.session_id}>
          {view==='catalog'?<CatalogPanel run={run}/>:view==='impact'?<ImpactPanel run={run}/>:view==='cep'?<CepPanel run={run}/>:<TracePanel run={run} params={params}/>}
        </div>
      </>}
    </>;
  }}</Fetch></div>;
}
