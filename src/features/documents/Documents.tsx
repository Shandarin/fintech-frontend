import { useApp } from '../../state/AppContext';
import { useNewsCodes } from '../market/queries';
import { newsCode,newsEquity } from '../market/assets';
import { Headlines, NewsModes, type NewsView } from './Headlines';
import { Input } from '../../components/ui/input';
import { Table } from '../../components/ui/table';
import React, { useEffect, useRef, useState } from 'react';
import { RetryNotice, LoadingStatus } from '../../components/RequestStatus';
import { SavedViews } from '../../components/SavedViews';
import RecordSource from '../../components/RecordSource';
import { Badge, Button, Card, Field, Modal } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { pages } from '../../services/pagedApi';
import { requestJson } from '../../services/httpClient';
import { DOCUMENT_TYPE_LABELS, SOCIAL_COUNTER_LABELS, present, parsePayload, normaliseDocument, normaliseDocumentPage, type Doc, type DocPage, type Payload } from './model';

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

export function DocDetail({ id, onClose }: { id: string; onClose: () => void }): React.ReactElement | null {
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
  return <Modal title={selectedDoc?.title || '资料详情'} drawer onClose={onClose}>
    {error && <RetryNotice message={error} onRetry={() => setReload(value => value + 1)}/>}
    {loading && <LoadingStatus message="正在加载"/>}
    {selectedDoc && <article className="document-reader">
      <div className="story-meta">{selectedDoc.metric && <Badge>{DOCUMENT_TYPE_LABELS[selectedDoc.metric] || selectedDoc.metric}</Badge>}{!!selectedDoc.date_known && selectedDoc.business_date && <time dateTime={selectedDoc.business_date}>{selectedDoc.business_date}</time>}{present(fields.author_display_name) && <span>{fields.author_display_name}</span>}</div>
      {present(fields.text) && <div className="document-body">{fields.text}</div>}
      <div className="document-origin"><RecordSource domain="document" recordId={selectedDoc.record_id} /></div>
      {selectedDoc.metric === 'social' && selectedDoc.entity_id && <SocialSnapshots key={selectedDoc.entity_id} postId={selectedDoc.entity_id} />}
    </article>}
  </Modal>;
}

export function Documents({initialCode=""}:{initialCode?:string}={}): React.ReactElement {
  const {state}=useApp();
  const [recent,setRecent]=useState<string[]>([]);
  const [view, setView] = useState<NewsView>(initialCode?'stock':'market');
  const [topics,setTopics] = useState('');
  const [terms,setTerms] = useState('');
  const [allTerms,setAllTerms] = useState(false);
  const [draft, setDraft] = useState(initialCode);
  const [code, setCode] = useState(initialCode);
  const {data:codes=[],isLoading:loadingCodes,isError:catalogError,refetch:reloadCodes}=useNewsCodes(view==='stock');
  const [cursors, setCursors] = useState(['']);
  const saved = useRef<Partial<Record<NewsView,{draft:string;code:string;terms:string;topics:string;allTerms:boolean;cursors:string[]}>>>({});
  function switchMode(next:NewsView) {
    if(next===view) return;
    saved.current[view]={draft,code,topics,terms,allTerms,cursors};
    const last=saved.current[next];
    setDraft(last?.draft??''); setCode(last?.code??''); setTerms(last?.terms??''); setTopics(last?.topics??'');
    setAllTerms(last?.allTerms??false); setCursors(last?.cursors??['']); setView(next); setSelected(''); setPage(undefined);
  }
  const [page, setPage] = useState<DocPage>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setPage(undefined);
    setLoading(true);
    setError('');
    if(view==='stock' && !code){setLoading(false);return;}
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
        const items=data.items.filter(item=>{
          const title=item.title.toLocaleLowerCase();
          return !words.length || (allTerms ? words.every(w=>title.includes(w)) : words.some(w=>title.includes(w)));
        });
        if (items.length || !data.next_cursor) return {...data,items};
        query.set('cursor',data.next_cursor);
      }
    }
    loadPage().then(data=>{
      if (!controller.signal.aborted) setPage(data);
    }).catch(() => { if (!controller.signal.aborted) setError('资讯暂时无法加载'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [cursors, code, reload, terms, allTerms, view]);
  const term = draft.trim().toUpperCase();
  const suggestions = codes.filter(value => value.includes(term)).slice(0, 40);
  const equities=codes.filter(value=>value.slice(2)===term && newsEquity(value));
  const selectedCode=equities.length===1 && !codes.includes(term)?equities[0]:term;
  function search(value: string) {
    if(value) setRecent(old=>[value,...old.filter(v=>v!==value)].slice(0,5));
    setCode(value);
    setCursors(['']);
    setPage(undefined);
    setSelected('');
  }
  return <>
    <NewsModes view={view} select={switchMode}/>
    {view==='stock' && <div className="comparison-tools">
      {loadingCodes && <small role="status">正在加载证券目录…</small>}
      {Array.from(new Set([...recent,...state.watchlist.flatMap(id=>{
        const key=newsCode(id);
        return key && codes.includes(key)?[key]:[];
      })])).map(value=><Button key={value} onClick={()=>{setDraft(value);search(value);}}>{recent.includes(value)?'最近':'自选'} · {value}</Button>)}
    </div>}
    <SavedViews title="资讯视图" storageKey="fintech.news.views" value={{view,code,terms,allTerms}} valid={v => {const r=v as {code:string;terms:string;allTerms:boolean};return !!r && typeof r.code==='string' && typeof r.terms==='string' && typeof r.allTerms==='boolean';}}
      load={value => { switchMode(value.code || value.view==="stock"?"stock":"market"); setDraft(value.code); setTerms(value.terms); setTopics(value.terms); setAllTerms(value.allTerms); search(value.code); }}/>
    <div className="market-controls">
      <form className="news-search-form" onSubmit={event => { event.preventDefault(); setTerms(topics); setDraft(selectedCode);search(selectedCode); }}>
        {view==='stock' && <Field label="证券代码"><Input required type="search" placeholder="如 SH600519" list="news-security-codes" value={draft} onChange={event => setDraft(event.target.value)} /></Field>}
        <datalist id="news-security-codes">{suggestions.map(value => <option key={value} value={value} />)}</datalist>
        <Field label="标题关键词"><Input value={topics} placeholder="多个词用逗号分隔" onChange={e=>setTopics(e.target.value)}/></Field>
        {topics.split(/[，,]/).filter(word=>word.trim()).length>1 && <label><input type="checkbox" checked={allTerms} onChange={e=>{setAllTerms(e.target.checked);setCursors(['']);}}/>匹配全部关键词</label>}
        <Button type="submit" disabled={view==='stock' && loadingCodes && /^\d{6}$/.test(term)} icon="search" variant="primary">搜索</Button>
        {(code || draft || terms || topics) && <Button variant="ghost" onClick={() => { setDraft(''); setTerms(''); setTopics(''); setAllTerms(false); search(''); }}>清空筛选</Button>}
      </form>
      <Button icon="refresh" busy={loading} onClick={() => setReload(value => value + 1)}>刷新</Button>
    </div>
    {(error || (view==="stock" && catalogError)) && <RetryNotice message={error || '证券目录暂时无法加载'} onRetry={() => {if(catalogError)void reloadCodes();setReload(value => value + 1);}}/>}
    {loading && <LoadingStatus message="正在加载资讯"/>}
    {!loading && page && !page.items.length && <p role="status">没有匹配的资讯</p>}
    <Headlines key={view+':'+code+':'+terms} view={view} items={page?.items || []} code={code} open={setSelected}/>
    {(view !== 'stock' || code) && (cursors.length > 1 || page?.next_cursor) && <div className="news-pagination"><span aria-label={`当前第 ${cursors.length} 页`}>{cursors.length}</span><div><Button disabled={cursors.length === 1} onClick={() => setCursors(value => value.slice(0, -1))}>上一页</Button><Button disabled={loading || !page?.next_cursor} onClick={() => page?.next_cursor && setCursors(value => [...value, page.next_cursor])}>下一页</Button></div></div>}
    {selected && <DocDetail key={selected} id={selected} onClose={() => setSelected('')} />}
  </>;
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
