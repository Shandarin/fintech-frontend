import { FinancialDataGrid, quoteColumn } from '../features/market/FinancialDataGrid';
import React, { useEffect, useState } from 'react';
import { SavedViews } from '../components/SavedViews';
import { Button, Card, Field, IconButton, Modal, PageHead } from '../components/ui';
import { Input } from '../components/ui/input';
import { NativeSelect } from '../components/ui/native-select';
import { LoadingStatus, RetryNotice } from '../components/RequestStatus';
import { visibleAssets, type MarketAsset } from '../features/market/assets';
import { screenAssets, operators, type NumericRule, type Criteria } from '../services/screenAssets';
import { type Quote } from '../features/market/quotes';
import { useCatalog } from '../features/market/queries';
import { useLatestQuotes } from '../features/market/useLatestQuotes';
import { useApp } from '../state/AppContext';

const empty = { query: '', group: '', metric: '' };
const storageKey = 'fintech.asset-screens.v1';
function validCriteria(value:unknown) {
  const c=value as Criteria;
  return !!c && [c.query,c.group,c.metric].every(v=>typeof v==='string')
    && (c.limit===undefined || typeof c.limit==='string')
    && (!c.groups || Array.isArray(c.groups) && c.groups.every(g=>typeof g==='string'))
    && (!c.rules || Array.isArray(c.rules) && c.rules.every(r=>r && typeof r.limit==='string' && Object.hasOwn(operators,r.op)));
}

export default function Screener() {
  const app = useApp();
  const [text,setText]=useState('');
  const [busy,setBusy]=useState(false);
  const [failure,setFailure]=useState('');
  const [result,setResult]=useState<Map<string,Quote | undefined>>();
  const request=React.useRef<AbortController | null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  async function screen(){
    if(!text.trim() || busy)return;
    const controller=new AbortController();
    request.current=controller;
    setBusy(true);setFailure('');
    try{
      const {criteria:c,matches}=await screenAssets(text,controller.signal);
      if(controller.signal.aborted)return;
      apply({...c,group:''});
      setDraft(undefined);setLoadAll(false);setResult(matches);
    }catch(e){if(!controller.signal.aborted)setFailure(e instanceof Error ? e.message : '筛选失败，请重试。');}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  const [criteria, setCriteria] = useState<Criteria>(empty);
  const [draft,setDraft] = useState<Criteria>();
  const [target,setTarget] = useState('');
  const favoriteKey='fintech.screen.favorite-fields'+(app.user?'.member.'+encodeURIComponent(app.user.username):'');
  const [favorites,setFavorites] = useState<string[]>(()=>{
    try { const data=JSON.parse(localStorage.getItem(favoriteKey)||'[]');
      return Array.isArray(data)?data.filter(k=>k==='price'||k==='return'):[]; } catch { return []; }
  });
  const [selected, setSelected] = useState<string[]>([]);
  const {data:catalog,isError:error,refetch:reloadAssets}=useCatalog();
  const [notice, setNotice] = useState('');
  const assets = visibleAssets(catalog || [], app.user);
  const groups = Array.from(new Set(assets.map(a => a.group).filter(Boolean))).sort();
  const inUniverse = (a:MarketAsset, c:Criteria) => {
    const selectedGroups=c.groups ?? (c.group?[c.group]:[]);
    return (!selectedGroups.length || selectedGroups.includes(a.group)) && (!c.metric || c.metric===a.metric) && [a.id,a.name,a.code].some(v=>v?.toLowerCase().includes(c.query.trim().toLowerCase()));
  };
  const universe = assets.filter(a=>inUniverse(a,criteria));
  const preview = assets.filter(a=>inUniverse(a,draft ?? criteria));
  const rulesOf = (c:Criteria):NumericRule[] => [...(c.rules??[]), ...(c.field ? [{field:c.field,op:c.op??'gt',limit:c.limit??''}] : [])];
  const hasRules = (c:Criteria) => !!(c.field || c.rules?.length);
  const matches = result ? assets.filter(a=>result.has(a.id)) : universe;
  const [loadAll,setLoadAll]=useState(false);
  const needQuotes = !hasRules(criteria) && (matches.length<=40 || loadAll);
  const firstPage=needQuotes ? matches.slice(0,8) : [];
  const first=useLatestQuotes(firstPage);
  const requested = new Set(needQuotes ? matches.slice(8) : !result && hasRules(criteria) ? universe.filter(a=>a.metric==='close') : []);
  if (draft && hasRules(draft)) preview.forEach(a=>{if(a.metric==='close')requested.add(a);});
  firstPage.forEach(a=>requested.delete(a));
  const latest=useLatestQuotes([...requested],!firstPage.length || !!first.data);
  const loading=!!firstPage.length && !first.data || !!requested.size && !latest.data;
  const failures=[...(first.data?.failures??[]),...(latest.data?.failures??[])];
  function retryQuotes(){if(first.data?.failures.length)first.retry();if(latest.data?.failures.length)latest.retry();}
  const currentQuote=(a:MarketAsset)=>first.data?.quotes.get(a.id) ?? latest.data?.quotes.get(a.id);
  function passes(a:MarketAsset,c:Criteria) {
    if (!hasRules(c)) return true;
    if (a.metric!=='close') return false;
    const quote=currentQuote(a);
    return rulesOf(c).every(rule=>{
    const value=rule.field==='price' ? quote?.value==null?null:Number(quote.value) : quote?.daily_return==null?null:100*quote.daily_return;
    if(!rule.limit.trim() || value==null)return false;
    const n=Number(rule.limit);
    return ({lt:value<n,lte:value<=n,gt:value>n,gte:value>=n,eq:value===n} as Record<string,boolean>)[rule.op] ?? false;
    });
  }
  const invalidDraft=!!draft?.field && (!draft.limit?.trim() || !Number.isFinite(Number(draft.limit)));
  const counting=draft && hasRules(draft) && loading;
  const rows = result ? matches : universe.filter(a=>passes(a,criteria));
  const quote=(a:MarketAsset)=>result?.get(a.id) ?? currentQuote(a);
  const existing=target.trim() ? app.state.watchGroups?.find(g=>g.name===target.trim())?.ids ?? [] : app.state.watchlist;
  const existingIds=new Set(existing);
  const selectedIds=new Set(selected);
  const available = rows.map(a=>a.id);
  const chosen = available.filter(id=>selectedIds.has(id) && !existingIds.has(id));
  function apply(next: Criteria) {
    setLoadAll(false);setTarget('');setResult(undefined);setFailure('');setCriteria(next); setSelected([]); setNotice('');
  }
  function add() {
    app.update(state => ({ ...state, watchlist: Array.from(new Set([...state.watchlist, ...chosen])),
      watchGroups: target.trim() ? [...(state.watchGroups??[]).filter(g=>g.name!==target.trim()),
        {name:target.trim(),ids:Array.from(new Set([...(state.watchGroups?.find(g=>g.name===target.trim())?.ids??[]),...chosen]))}] : state.watchGroups }), undefined, 'self');
    setNotice('已加入自选：' + chosen.length + ' 个标的'); setSelected([]);setTarget('');
  }
  return <><PageHead title="资产筛选"/><Card title="筛选条件">
    <div className="card-inner screener-body">
    <form className="comparison-tools" onSubmit={e=>{e.preventDefault();void screen();}}>
      <Input aria-label="自然语言筛选" maxLength={500} value={text} disabled={busy} onChange={e=>setText(e.target.value)}
        placeholder="例如：中国权益中，单日涨幅至少 2%，收盘价低于 100" />
      <Button type="submit" variant="primary" busy={busy} disabled={!text.trim() || busy || !catalog}>AI 筛选</Button>
    </form>
    <small className="muted">条件发送至 AI 解析，按各标的最新行情筛选。支持名称、资产类别、收盘价和单日涨跌幅。</small>
    {failure && <p role="alert">{failure} 已保留原筛选结果。</p>}
    <fieldset disabled={busy} style={{minWidth:0,border:0,padding:0,margin:0}} className="screener-body">
    <div className="comparison-tools">
      <Button onClick={()=>setDraft({...criteria})}>手动筛选</Button>
      {(criteria.groups??[criteria.group]).filter(Boolean).map((group,_,all)=><Button key={group} onClick={()=>apply({...criteria,group:'',groups:all.filter(g=>g!==group)})}>{group} ×</Button>)}
      {criteria.metric && <Button onClick={()=>apply({...criteria,metric:''})}>{criteria.metric==='close'?'收盘价':'收益率'} ×</Button>}
      {criteria.query && <Button onClick={()=>apply({...criteria,query:''})}>{criteria.query} ×</Button>}
      {rulesOf(criteria).map((r,i,all)=><Button key={i} onClick={()=>apply({...criteria,field:'',rules:all.filter((_,index)=>index!==i)})}>{r.field==='price'?'收盘价':'单日涨跌幅 (%)'} {operators[r.op]}{r.limit} ×</Button>)}
      <Button variant="ghost" onClick={()=>{apply(empty);setText('');}}>清空条件</Button>
    </div>
    <SavedViews title="筛选方案" storageKey={storageKey} value={criteria} valid={validCriteria} load={apply}/>
    {draft && <Modal title="编辑筛选条件" onClose={()=>setDraft(undefined)} footer={<>
      <Button onClick={()=>setDraft(undefined)}>取消</Button>
      <Button variant="primary" disabled={invalidDraft || !!counting || !catalog} onClick={()=>{apply(draft);setDraft(undefined);}}>
        {invalidDraft?'请填写有效数值':counting || !catalog?'正在统计…':'查看 '+preview.filter(a=>passes(a,draft)).length+' 个结果'}
      </Button></>}>
      <section className="screen-editor">
      <Field label="标的名称"><Input type="search" aria-label="标的名称" value={draft.query} onChange={e=>setDraft({...draft,query:e.target.value})}/></Field>
      <fieldset><legend>资产类别</legend>{groups.map(g=>{const current=draft.groups??(draft.group?[draft.group]:[]);return <label key={g}><input type="checkbox" checked={current.includes(g)}
        onChange={e=>setDraft({...draft,group:'',groups:e.target.checked?[...current,g]:current.filter(v=>v!==g)})}/>{g} </label>;})}</fieldset>
      <Field label="指标类型"><NativeSelect aria-label="指标类型" value={draft.metric} onChange={e=>setDraft({...draft,metric:e.target.value})}>
        <option value="">全部指标</option><option value="close">收盘价</option><option value="yield">收益率</option></NativeSelect></Field>
      {draft.rules?.map((r,i)=><div className="comparison-tools" key={i}>{r.field==='price'?'收盘价':'单日涨跌幅 (%)'} {operators[r.op]}{r.limit}
        <Button onClick={()=>setDraft({...draft,rules:draft.rules?.filter((_,j)=>j!==i)})}>移除条件</Button></div>)}
      <div className="screen-rule">
      <Field label="数值指标"><NativeSelect aria-label="数值指标" value={draft.field??''} onChange={e=>setDraft({...draft,field:e.target.value})}><option value="">不限</option>
        {[['price','最新收盘价'],['return','单日涨跌幅 (%)']].map(([v,label])=><option key={v} value={v}>{label}</option>)}</NativeSelect></Field>
      {draft.field && <><Field label="比较方式"><NativeSelect aria-label="比较方式" value={draft.op??'gt'} onChange={e=>setDraft({...draft,op:e.target.value})}><option value="gt">大于</option><option value="gte">大于等于</option><option value="lt">小于</option><option value="lte">小于等于</option><option value="eq">等于</option></NativeSelect></Field>
        <Field label={draft.field==='return'?'数值（%）':'数值（原单位）'}><Input type="number" aria-label="阈值" value={draft.limit??''} onChange={e=>setDraft({...draft,limit:e.target.value})}/></Field></>}
      </div>
      {!!favorites.length && <div className="comparison-tools">常用指标 {favorites.map(k=><Button key={k} onClick={()=>setDraft({...draft,field:k})}>{k==='price'?'最新收盘价':'单日涨跌幅'}</Button>)}</div>}
      {draft.field && <Button onClick={()=>{
        const field=draft.field!;const next=favorites.includes(field)?favorites.filter(k=>k!==field):[...favorites,field];
        try { localStorage.setItem(favoriteKey,JSON.stringify(next));setFavorites(next); } catch {setNotice('当前浏览器无法保存常用指标');}
      }}>{favorites.includes(draft.field)?'取消指标收藏':'收藏指标'}</Button>}
      {draft.field && <Button disabled={invalidDraft} onClick={()=>setDraft({...draft,rules:rulesOf(draft),field:'',limit:''})}>继续添加条件</Button>}
      {hasRules(draft) && !!failures.length && <RetryNotice message="部分报价读取失败，匹配数仅含已获取的报价" onRetry={retryQuotes}/>}
      </section></Modal>}
    </fieldset></div></Card>
    <Card title={!catalog || (!result && hasRules(criteria) && !latest.data)?'筛选结果':'筛选结果 · '+rows.length+' 个标的'}>
    <div className="card-inner screener-body">
      {!!selected.length && <div className="comparison-tools">
      <Input list="screen-targets" aria-label="目标自选分组" placeholder="目标分组（默认：全部自选）" value={target} onChange={e=>{setTarget(e.target.value);}}/>
      <datalist id="screen-targets">{app.state.watchGroups?.map(g=><option key={g.name} value={g.name}/>)}</datalist>
      <Button variant="primary" disabled={!chosen.length || busy} onClick={add}>{chosen.length?'加入自选（'+chosen.length+'）':'已在该分组'}</Button>
      </div>}
      {!needQuotes && !hasRules(criteria) && <Button onClick={()=>setLoadAll(true)}>加载 {matches.length} 个标的报价</Button>}
      {needQuotes && loading && <small role="status">正在加载报价…</small>}
      {!!failures.length && <RetryNotice message={failures.join('、')+' 报价读取失败'} onRetry={retryQuotes}/>}
      <span role="status">{notice}</span>
      {error ? <RetryNotice message="资产目录加载失败" onRetry={()=>reloadAssets()}/> : !catalog || (!result && hasRules(criteria) && !latest.data) ? <LoadingStatus message="正在加载资产目录"/> :
        rows.length ? <FinancialDataGrid label="资产筛选结果" rows={rows} columns={[
          {id:'select',header:()=><input type="checkbox" aria-label="全选标的" disabled={!available.length}
            checked={!!available.length && available.every(id=>selectedIds.has(id))} onChange={e=>setSelected(e.target.checked?available:[])}/>,
            cell:({row:{original:a}})=><input type="checkbox" aria-label={'选择 '+a.id}
              checked={selectedIds.has(a.id)} onChange={e=>setSelected(e.target.checked?[...selected,a.id]:selected.filter(id=>id!==a.id))}/>},
          {accessorKey:'id',header:'标的名称',cell:({row:{original:a}})=><a href={'#/data?tab=history&asset='+encodeURIComponent(a.id)} title={a.id}>{a.name || a.id}<small className="screen-meta">{[a.group,a.metric==='close'?'收盘价':'收益率'].filter(Boolean).join(' · ')}</small></a>},
          quoteColumn('price',quote),quoteColumn('return',quote),
          {id:'star',header:'自选',cell:({row:{id}})=><IconButton icon="star" className={app.state.watchlist.includes(id)?'market-star-selected':''} aria-pressed={app.state.watchlist.includes(id)} label={(app.state.watchlist.includes(id)?'移出自选 ':'加入自选 ')+id}
            onClick={()=>app.update(state=>({...state,watchlist:state.watchlist.includes(id)?state.watchlist.filter(v=>v!==id):[...state.watchlist,id]}),undefined,'self')}/>},
          {id:'date',header:'数据日期',accessorFn:(a:MarketAsset)=>quote(a)?.business_date??'—'},
        ]}/> : <p>没有匹配的标的</p>}
    </div></Card></>;
}
