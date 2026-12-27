import { useApp } from '../../state/AppContext';
import { useNewsCodes } from '../market/queries';
import { newsCode } from '../market/assets';
import { Headlines, type NewsView } from './Headlines';
import { NativeSelect } from '../../components/ui/native-select';
import { Input } from '../../components/ui/input';
import { Table } from '../../components/ui/table';
import React, { useEffect, useRef, useState } from 'react';
import { RetryNotice, LoadingStatus } from '../../components/RequestStatus';
import { SavedViewControls } from '../../components/SavedViews';
import RecordSource from '../../components/RecordSource';
import { Badge, Button, Card, IconButton, Modal, Tabs } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { pages } from '../../services/pagedApi';
import { requestJson } from '../../services/httpClient';
import { DOCUMENT_TYPE_LABELS, SOCIAL_COUNTER_LABELS, present, parsePayload, normaliseDocument, normaliseDocumentPage, groupHeadlines, newsMeta, type Doc, type DocPage, type Payload } from './model';

function SocialSnapshots({ postId }: { postId: string }): React.ReactElement | null {
  const [rows, setRows] = useState<{ record_id: string; fields: Payload }[]>([]);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setRows([]);
    setError('');
    pages<{ record_id: string; payload: string }>('market-api/v1/social/' + encodeURIComponent(postId) + '/snapshots', controller.signal, { dataset: 'main' }).then(data => {
      const parsed = data.map(row => {
        if (!row || typeof row.record_id !== 'string' || !row.record_id.trim()) throw new Error('Invalid social snapshot');
        return { record_id: row.record_id, fields: parsePayload(row.payload) };
      }).filter(row => Object.values(row.fields).some(present));
      if (!controller.signal.aborted) setRows(parsed);
    }).catch(() => { if (!controller.signal.aborted) setError('互动记录暂时无法加载'); });
    return () => controller.abort();
  }, [postId, reload]);
  if (error) return <RetryNotice message={error} onRetry={() => setReload(value => value + 1)}/>;
  if (!rows.length) return null;
  const columns = Object.entries(SOCIAL_COUNTER_LABELS).filter(([key]) => rows.some(row => present(row.fields[key])));
  const hasDate = rows.some(row => present(row.fields.last_snapshot_at));
  return <details className="document-snapshots"><summary>互动记录 <span>{rows.length}</span></summary>
    <div className="table-scroll"><Table className="data-table"><thead><tr>{hasDate && <th>记录时间</th>}{columns.map(([key, label]) => <th key={key} className="numeric">{label}</th>)}<th>来源</th></tr></thead><tbody>{rows.map(row => <tr key={row.record_id}>{hasDate && <td>{row.fields.last_snapshot_at}</td>}{columns.map(([key]) => <td key={key} className="numeric">{row.fields[key]}</td>)}<td><RecordSource domain="social" recordId={row.record_id} /></td></tr>)}</tbody></Table></div>
  </details>;
}

export function DocDetail({ id, onClose, footer }: { id: string; footer?: React.ReactNode; onClose: () => void }): React.ReactElement | null {
  const [doc, setDoc] = useState<Doc>();
  const [fields, setFields] = useState<Payload>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [loadedId, setLoadedId] = useState('');
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const selectedDoc = doc?.record_id === id ? doc : undefined;
  useEffect(() => {
    const controller = new AbortController();
    setDoc(undefined);
    setFields({});
    setLoading(true);
    setError('');
    setLoadedId('');
    requestJson('/market-api/v1', 'documents/' + encodeURIComponent(id) + '?dataset=main', { signal: controller.signal }).then(response => {
      if (response.status !== 200 || !Array.isArray(response.body)) throw new Error('Invalid document response');
      const item = response.body.map(normaliseDocument).find(record => record?.record_id === id);
      if (!controller.signal.aborted && item) {
        const payload = parsePayload(item.payload);
        const meaningful = item.title.trim() || item.metric.trim() || item.entity_id.trim() ||
          (item.date_known && item.business_date) || Object.values(payload).some(present);
        if (meaningful) { setFields(payload); setDoc(item); }
      }
    }).catch(() => { if (!controller.signal.aborted) setError('资料暂时无法加载'); })
      .finally(() => { if (!controller.signal.aborted) { setLoadedId(id); setLoading(false); } });
    return () => controller.abort();
  }, [id, reload]);
  useEffect(() => {
    if (loadedId === id && !loading && !error && !selectedDoc) closeRef.current();
  }, [loadedId, id, loading, error, selectedDoc]);
  if (loadedId === id && !loading && !error && !selectedDoc) return null;
  const meta = selectedDoc && newsMeta(selectedDoc);
  return <Modal title={selectedDoc?.title || '资料详情'} drawer onClose={onClose} footer={footer}>
    {error && <RetryNotice message={error} onRetry={() => setReload(value => value + 1)}/>}
    {loading && <LoadingStatus message="正在加载"/>}
    {selectedDoc && <article className="document-reader">
      <div className="story-meta">
        {selectedDoc.metric && <Badge>{DOCUMENT_TYPE_LABELS[selectedDoc.metric] || selectedDoc.metric}</Badge>}
        {meta?.source && <span>{meta.source}</span>}
        {present(fields.author_display_name) && <span>{fields.author_display_name}</span>}
        {selectedDoc.publishedAt ? <time dateTime={selectedDoc.publishedAt}>{selectedDoc.publishedAt.slice(0,16).replace('T',' ')}</time>
          : !!selectedDoc.date_known && selectedDoc.business_date && <time dateTime={selectedDoc.business_date}>{selectedDoc.business_date}</time>}
      </div>
      {present(fields.text) && <div className="document-body">{fields.text}</div>}
      <div className="document-origin"><RecordSource domain="document" recordId={selectedDoc.record_id} /></div>
      {selectedDoc.metric === 'social' && selectedDoc.entity_id && <SocialSnapshots key={selectedDoc.entity_id} postId={selectedDoc.entity_id} />}
    </article>}
  </Modal>;
}

function newsLocation(){
  const q=new URLSearchParams(location.hash.split('?')[1]);
  const stock=q.get('view')==='stock';
  const code=q.get('code')||'';
  return {stock,code:stock && /^(SH|SZ)\d{6}$/.test(code)?code:''};
}

export function Documents({initialCode=""}:{initialCode?:string}={}): React.ReactElement {
  const {state}=useApp();
  const [showViews,setShowViews] = useState(false);
  const scan=useRef<AbortController | null>(null);
  const [scanned,setScanned]=useState(0);
  const [day,setDay]=useState<string>();
  const restoring=useRef(false);
  const [kind,setKind] = useState('');
  const [recent,setRecent]=useState<string[]>([]);
  const [view, setView] = useState<NewsView>(initialCode || newsLocation().stock?'stock':'market');
  const [topics,setTopics] = useState('');
  const [terms,setTerms] = useState('');
  const [matchAll,setMatchAll] = useState(false);
  const [allTerms,setAllTerms] = useState(false);
  const [draft, setDraft] = useState(initialCode || newsLocation().code);
  const [code, setCode] = useState(initialCode || newsLocation().code);
  const {data:codes=[],isLoading:loadingCodes,isError:catalogError,refetch:reloadCodes}=useNewsCodes(view==='stock');
  const [cursors, setCursors] = useState(['']);
  const saved = useRef<Partial<Record<NewsView,{day?:string;top:number;kind:string;draft:string;code:string;terms:string;topics:string;matchAll:boolean;allTerms:boolean;cursors:string[]}>>>({});
  function switchMode(next:NewsView, navigate=true) {
    if(navigate && !initialCode && next!==view) {
      const lastCode=saved.current[next]?.code || '';
      location.hash='/data?tab=news'+(next==='stock'?'&view=stock'+(/^(SH|SZ)\d{6}$/.test(lastCode)?'&code='+lastCode:''):'');
    }
    if(next===view) return;
    saved.current[view]={day,kind,top:window.scrollY,draft,code,topics,terms,matchAll,allTerms,cursors};
    const last=saved.current[next];
    restoring.current=true;
    setDraft(last?.draft??''); setCode(last?.code??''); setTerms(last?.terms??''); setTopics(last?.topics??'');
    setMatchAll(last?.matchAll??false);
    setAllTerms(last?.allTerms??false); setCursors(last?.cursors??['']); setView(next); setSelected(''); setPage(undefined);
  }
  useEffect(()=>{
    if(initialCode) return;
    function restore(){
      const {stock,code:requested}=newsLocation();
      switchMode(stock?'stock':'market',false);
      if(stock && requested && requested!==(view==='stock'?code:saved.current.stock?.code)) {
        setCode(requested);setDraft(requested);setCursors(['']);
      }
    }
    window.addEventListener('hashchange',restore);
    return ()=>window.removeEventListener('hashchange',restore);
  });
  const [page, setPage] = useState<DocPage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    scan.current=controller;setScanned(0);
    setPage(undefined);
    const previous=restoring.current && saved.current[view]?.code===code && saved.current[view]?.terms===terms?saved.current[view]:undefined;
    setKind(previous?.kind||'');setDay(previous?.day);
    setLoading(true);
    setError('');
    if(view==='stock' && !code){restoring.current=false;setLoading(false);return;}
    const query = new URLSearchParams({ dataset: 'main', limit: '20', cursor: cursors.at(-1)! });
    if (code) query.set('code', code);
    async function loadPage() {
      const words = terms.toLocaleLowerCase().split(/[，,]/).map(s=>s.trim()).filter(Boolean);
      const seen = new Set<string>();
      while (!controller.signal.aborted) {
        const cursor=query.get('cursor') || '';
        if (seen.has(cursor)) throw new Error('分页游标重复');
        seen.add(cursor);
        const response=await requestJson('/market-api/v1',(code?'news/by-security?':'documents?')+query,{signal:controller.signal});
        if (response.status!==200) throw new Error('资讯读取失败');
        const data=normaliseDocumentPage(response.body);
        if(controller.signal.aborted)return;
        setScanned(count=>count+data.items.length);
        const items=data.items.filter(item=>{
          const title=item.title.toLocaleLowerCase();
          return !words.length || (allTerms ? words.every(w=>title.includes(w)) : words.some(w=>title.includes(w)));
        });
        if (items.length || !data.next_cursor) return {...data,items};
        query.set('cursor',data.next_cursor);
      }
    }
    loadPage().then(data=>{
      if (!controller.signal.aborted) {
        restoring.current=false;
        setPage(data);
        if(previous?.kind && !data?.items.some(row=>row.metric===previous.kind))setKind('');
        if(previous && !initialCode)requestAnimationFrame(()=>{if(!controller.signal.aborted)window.scrollTo(0,previous.top);});
      }
    }).catch(() => { if (!controller.signal.aborted) setError('资讯暂时无法加载'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [cursors, code, reload, terms, allTerms, view]);
  const term = draft.trim().toUpperCase();
  const suggestions = codes.filter(value => value.includes(term)).slice(0, 40);
  const codeMatches=codes.filter(value=>/^\d{6}$/.test(term) && /^(SH|SZ)/.test(value) && value.slice(2)===term);
  const selectedCode=codeMatches.length===1 && !codes.includes(term)?codeMatches[0]:term;
  function search(value: string, keywords=topics.trim(), all=matchAll) {
    if(!initialCode && newsLocation().stock) {
      const hash='#/data?tab=news&view=stock'+(/^(SH|SZ)\d{6}$/.test(value)?'&code='+value:'');
      history.replaceState(history.state,'',hash);
    }
    setTerms(keywords); setTopics(keywords);
    setAllTerms(all); setMatchAll(all);
    if(value) setRecent(old=>[value,...old.filter(v=>v!==value)].slice(0,5));
    setDraft(value);
    setCode(value);
    setCursors(['']);
    setPage(undefined);
    setSelected('');
  }
  function openStock(value:string) {
    switchMode('stock');
    search(value,'',false);
  }
  const shortcuts = Array.from(new Set([...recent,...state.watchlist.flatMap(id=>{
    const key=newsCode(id);
    return key && codes.includes(key)?[key]:[];
  })])).filter(value=>value!==code);
  const types = [...new Set(page?.items.map(row=>row.metric).filter(Boolean))];
  const multiple = topics.split(/[，,]/).filter(word=>word.trim()).length > 1;
  const days = groupHeadlines(page?.items.filter(row=>!kind || row.metric===kind) || []);
  const groups=days.filter(([date])=>date===(days.some(([key])=>key===day)?day:days[0]?.[0]));
  const articles = groups.flatMap(([,rows])=>rows);
  const position = articles.findIndex(row=>row.record_id===selected);
  return <div className="news-workspace">
    <Tabs items={[{id:'market',label:'市场资讯'},{id:'stock',label:'个股新闻'}]} value={view} onChange={next=>switchMode(next as NewsView)}/>
    <div className="news-toolbar">
      <form className="news-search-form" role="search" aria-label="搜索资讯" onSubmit={event=>{
        event.preventDefault();
        if(view==='stock' && codeMatches.length>1 && !codes.includes(term))return;
        search(view==='stock'?selectedCode:'');
      }}>
        {view==='stock' && <>
          <Input className="news-security" aria-label="证券代码" required type="search" placeholder="证券代码，如 600519" maxLength={128}
            pattern=".*\S.*" list="news-security-codes" value={draft} onChange={event=>setDraft(event.target.value)}/>
          <datalist id="news-security-codes">{suggestions.map(value=><option key={value} value={value}/>)}</datalist>
        </>}
        <Input aria-label="标题关键词" type="search" value={topics} placeholder="搜索标题，多个词用逗号分隔" onChange={e=>setTopics(e.target.value)}/>
        {multiple && <label><input type="checkbox" checked={matchAll} onChange={e=>setMatchAll(e.target.checked)}/>匹配全部</label>}
        {types.length>1 && <NativeSelect aria-label="本页资料类型" value={kind} onChange={e=>{setKind(e.target.value);setDay(undefined);}}>
          <option value="">本页全部类型</option>
          {types.map(type=><option key={type} value={type}>{DOCUMENT_TYPE_LABELS[type] || type}</option>)}
        </NativeSelect>}
        <Button type="submit" disabled={view==='stock' && loadingCodes && /^\d{6}$/.test(term)} icon="search" variant="primary">搜索</Button>
        {(code || draft || terms || topics || kind) && <Button variant="ghost" onClick={()=>{
          search('','',false);
        }}>重置</Button>}
      </form>
      <div className="news-actions">
        <Button icon="layers" variant="ghost" aria-expanded={showViews} onClick={()=>setShowViews(v=>!v)}>资讯视图</Button>
        <IconButton icon="refresh" label="刷新资讯" disabled={loading || (view==='stock' && !code)} onClick={()=>setReload(value=>value+1)}/>
      </div>
    </div>
    <div hidden={!showViews} className="news-views">
      <SavedViewControls title="资讯视图" storageKey="fintech.news.views" value={{view,code,terms,allTerms}}
        valid={v=>{const r=v as {code:string;terms:string;allTerms:boolean};return !!r && typeof r.code==='string' && typeof r.terms==='string' && typeof r.allTerms==='boolean';}}
        load={value=>{switchMode(value.code || value.view==='stock'?'stock':'market');search(value.code,value.terms,value.allTerms);}}/>
    </div>
    {view==='stock' && codeMatches.length>1 && !codes.includes(term) && <div className="news-shortcuts">请选择证券{codeMatches.map(value=><Button key={value} onClick={()=>search(value)}>{value}</Button>)}</div>}
    {view==='stock' && (loadingCodes || shortcuts.length>0) && <div className="news-shortcuts">
      {loadingCodes && <small role="status">正在加载证券目录…</small>}
      {shortcuts.map(value=><Button key={value} variant="ghost" onClick={()=>search(value)}>{recent.includes(value)?'最近':'自选'} · {value}</Button>)}
    </div>}
    {terms && <div className="news-query">标题含「{terms}」<IconButton icon="close" label="清除关键词" onClick={()=>search(code,'',false)}/></div>}
    {(error || (view==="stock" && catalogError)) && <RetryNotice message={error || '证券目录暂时无法加载'} onRetry={() => {if(catalogError)void reloadCodes();setReload(value => value + 1);}}/>}
    {loading && !terms && <LoadingStatus message="正在加载资讯"/>}
    {terms && <div className="comparison-tools"><small role="status">从当前页起已检索 {scanned} 条{loading?'…':''}</small>
      {loading && <Button onClick={()=>{scan.current?.abort();setLoading(false);setError('检索已停止');}}>停止检索</Button>}
    </div>}
    {days.length>1 && <div className="comparison-tools"><label>本页日期 <NativeSelect value={groups[0]?.[0]??''} onChange={e=>setDay(e.target.value)}>
      {days.map(([date,rows])=><option key={date} value={date}>{date||'日期未知'} · {rows.length} 条</option>)}
    </NativeSelect></label></div>}
    {!loading && page && !page.items.length && <p role="status">没有匹配的资讯</p>}
    {view==='stock' && !code && !loadingCodes && !shortcuts.length && <p className="news-prompt">输入证券代码，查看关联新闻。</p>}
    <Headlines groups={groups} code={code} open={setSelected} onStock={openStock}/>
    {(view !== 'stock' || code) && (cursors.length > 1 || page?.next_cursor) && <div className="news-pagination"><span aria-label={`当前第 ${cursors.length} 页`}>{cursors.length}</span><div><Button disabled={cursors.length === 1} onClick={() => setCursors(value => value.slice(0, -1))}>上一页</Button><Button disabled={loading || !page?.next_cursor} onClick={() => page?.next_cursor && setCursors(value => [...value, page.next_cursor])}>下一页</Button></div></div>}
    {selected && <DocDetail id={selected} onClose={() => setSelected('')} footer={articles.length>1 && position>=0 && <>
      <span className="news-position" aria-live="polite">{position+1} / {articles.length}</span>
      <Button disabled={position===0} onClick={()=>setSelected(articles[position-1].record_id)}>上一篇</Button>
      <Button disabled={position===articles.length-1} onClick={()=>setSelected(articles[position+1].record_id)}>下一篇</Button>
    </>}/>}
  </div>;
}

export type AssetStory = Pick<Doc,'date_known'|'record_id'|'business_date'|'title'>;
export function AssetNews({ asset, windCode, onStories }: { asset: string; windCode?:string; onStories?: (items:AssetStory[])=>void }): React.ReactElement | null {
  const [rows, setRows] = useState<AssetStory[]>([]);
  const [more,setMore]=useState(false);
  const code=newsCode(asset,windCode);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setRows([]);
    setError('');
    requestJson('/market-api/v1', 'market/news?' + new URLSearchParams({ asset_id: asset, dataset: 'main', limit: '10' }), { signal: controller.signal }).then(response => {
      if (response.status !== 200) throw new Error('Invalid news response');
      const data = normaliseDocumentPage(response.body);
      if (!controller.signal.aborted) { setRows(data.items); onStories?.(data.items); }
    }).catch(() => { if (!controller.signal.aborted) setError('相关资讯暂时无法加载'); });
    return () => controller.abort();
  }, [asset, reload]);
  if (error) return <RetryNotice message={error} onRetry={() => setReload(value => value + 1)}/>;
  if (!rows.length && !code) return null;
  return <Card title="相关资讯" className="asset-news-card"
    action={code && <Button variant="ghost" onClick={()=>setMore(true)}>更多资讯 · {code}</Button>}>
    <ul className="asset-news-list">{rows.map((item,i)=><li key={item.record_id}>
      {!!item.date_known && item.business_date && (!rows[i-1]?.date_known || rows[i-1].business_date!==item.business_date) &&
        <time dateTime={item.business_date}>{item.business_date}</time>}
      <button type="button" onClick={()=>setSelected(item.record_id)}>
        <strong>{item.title || '阅读资料'}</strong><Icon name="chevron" size={15}/>
      </button>
    </li>)}</ul>
    {selected && <DocDetail id={selected} onClose={()=>setSelected('')}/>}
    {more && <Modal wide title={asset+' · 资讯'} onClose={()=>setMore(false)}><Documents initialCode={code}/></Modal>}
  </Card>;
}
