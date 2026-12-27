import { LoginButton } from '../../components/AccountPanel';
import { useApp } from '../../state/AppContext';
import { useCatalog,useNewsCodes } from '../market/queries';
import { filingSecurity,visibleAssets,newsEquity } from '../market/assets';
import { instrumentName,marketRequest,type SearchResponse,issueText } from '../../services/realtimeMarket';
import React, { useCallback, useEffect, useState } from 'react';
import { Button, Card, Info, Field, Notice, Tabs } from '../../components/ui';
import { Input } from '../../components/ui/input';
import { NativeSelect } from '../../components/ui/native-select';
import { Table } from '../../components/ui/table';
import { Icon } from '../../components/Icon';
import { LoadingStatus, RetryNotice } from '../../components/RequestStatus';
import { requestJson } from '../../services/httpClient';
import { isRecord, isText } from '../../lib/validation';
import { downloadFile } from '../../lib/files';
import { FinancialCharts } from './FinancialCharts';
import { FilingOcr } from './FilingOcr';
import { marketNames, parseAnalysis, parseFilings, supplementWithOcr, type Analysis, type Filing, type Market } from './model';

const api = '/market-api/v1';
const markets: Record<Market, { example: string; pattern: string; source: string; url: string }> = {
  CN: { example: '600519', pattern: '[0-9]{6}', source: '巨潮资讯', url: 'https://www.cninfo.com.cn/' },
  HK: { example: '00700', pattern: '[0-9]{1,5}', source: '披露易', url: 'https://www.hkexnews.hk/index_c.htm' },
  US: { example: 'AAPL', pattern: '[A-Za-z0-9.\\-]{1,12}', source: 'SEC EDGAR', url: 'https://www.sec.gov/edgar/search/' },
};
type Query = { market: Market; symbol: string; year: string };
type View = 'archive' | 'analysis';

async function filingRequest(path: string, signal: AbortSignal, fallback: string) {
  const { status, body } = await requestJson(api, path, { signal, timeoutMs: 120000 });
  if (status < 200 || status >= 300) {
    throw new Error(isRecord(body) && isRecord(body.error) && isText(body.error.message) ? body.error.message : fallback);
  }
  return body;
}
function messageFrom(error: unknown, fallback: string) {
  if (error instanceof Error && error.name === 'AbortError') return '请求超时，请重试';
  return error instanceof Error && error.message && error.message !== 'Failed to fetch' ? error.message : fallback;
}

type LinkedReports = {security?: Pick<Query,'market'|'symbol'>; onFilings?: (items: Filing[]) => void};
function CompanySearch({market,symbol,choose}:{market:Market;symbol:string;choose:(code:string)=>void}) {
  const {user,state}=useApp();
  const {data:catalog=[]}=useCatalog();
  const [remote,setRemote]=useState<SearchResponse['items']>([]);
  const [status,setStatus]=useState('');
  const term=symbol.trim().toUpperCase();
  const allowed=user?.permissions.includes('market:read');
  const lookup=market==='CN' && !!term && !/^\d{6}$/.test(term);
  const {data:codes=[],isLoading,isError,refetch}=useNewsCodes(lookup);
  const indexed=React.useMemo(()=>codes.flatMap(code=>{
    const id=newsEquity(code);
    return id?[{id,name:instrumentName(id),metric:'close',group:''}]:[];
  }),[codes]);
  useEffect(()=>{
    setRemote([]);setStatus('');
    if(!term || !allowed || (market==='CN' && /^\d{6}$/.test(term))) return;
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      try {
        const result=await marketRequest<SearchResponse>('search?'+new URLSearchParams({q:term}),controller.signal);
        if(controller.signal.aborted) return;
        setRemote(result.items.filter(item=>item.asset_type==='EQUITY'));
        if(result.status!=='OK') setStatus(issueText(result.status));
      } catch(e){if(!controller.signal.aborted)setStatus(e instanceof Error?e.message:'证券搜索失败');}
    },400);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[market,term,allowed]);
  const companies=new Map<string,string>();
  const assets=[
    ...state.watchlist.map(id=>({id,name:instrumentName(id),metric:'close',group:''})),
    ...visibleAssets(catalog,user),
    ...(lookup?indexed:[]),
    ...remote.map(item=>({id:item.instrument_id,name:item.name,metric:'close',group:''})),
  ];
  for(const asset of assets){
    const security=filingSecurity(asset);
    if(security?.market!==market) continue;
    const name=asset.name || asset.id;
    const watched=state.watchlist.includes(asset.id);
    if(!term && !watched) continue;
    if(term && !name.toUpperCase().includes(term) && !security.symbol.includes(term) &&
        !remote.some(item=>item.instrument_id===asset.id)) continue;
    if(companies.has(security.symbol) && name===asset.id) continue;
    companies.set(security.symbol,(watched?'自选 · ':'')+(name===asset.id ? asset.id.split(':')[1] || name : name));
  }
  if(!companies.size && !status && (!term || new RegExp('^'+markets[market].pattern+'$').test(term))) return null;
  return <div className="comparison-tools" aria-label="匹配的上市公司">
    {Array.from(companies).slice(0,8).map(([code,name])=><Button key={code} onClick={()=>choose(code)}>{name} · {marketNames[market]} {code}</Button>)}
    {status && <small role="status">{status}</small>}
    {lookup && isError && <RetryNotice message="证券目录暂时无法加载" onRetry={()=>void refetch()}/>}
    {lookup && isLoading && <small role="status">正在搜索证券…</small>}
    {!companies.size && !allowed && !isLoading && <>
      <small>未匹配到公司，请输入证券代码</small>
      {!user && <LoginButton beforeOpen={()=>history.replaceState({...history.state,filingSearch:{symbol,market}},'')}>登录搜索更多公司</LoginButton>}
    </>}
  </div>;
}

export function FinancialReports({security, onFilings}: LinkedReports) {
  const pending=history.state?.filingSearch;
  const [market, setMarket] = useState<Market>(security?.market ?? pending?.market ?? 'CN');
  useEffect(()=>{
    if(pending) history.replaceState({...history.state,filingSearch:undefined},'');
  },[]);
  const [symbol, setSymbol] = useState<string>(security?.symbol ?? pending?.symbol ?? '');
  const yearNow = new Date().getFullYear();
  const [year, setYear] = useState(String(yearNow));
  const [query, setQuery] = useState<Query|undefined>(security ? {...security,year} : undefined);
  const [view, setView] = useState<View>('archive');
  return <div className="financials">
    <form className="filings-search" onSubmit={event => {
      event.preventDefault();
      const code = symbol.trim().toUpperCase();
      if (code) {
        setView('archive');
        setQuery({ market, symbol: market === 'HK' ? code.padStart(5, '0') : code, year });
      }
    }}>
      <Field label="证券市场"><NativeSelect disabled={!!security} value={market} onChange={e => {
        setMarket(e.target.value as Market); setSymbol(''); setQuery(undefined);setView('archive');
      }}>{Object.entries(marketNames).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</NativeSelect></Field>
      <Field label={security?"证券代码":"公司名称或代码"}><Input type="text" readOnly={!!security} value={symbol} autoComplete="off" spellCheck={false}
        inputMode="text" onChange={e => setSymbol(e.target.value)}
        required maxLength={64} title="请选择匹配的公司或输入正确的证券代码" pattern={markets[market].pattern} placeholder={'名称或代码，如 ' + markets[market].example}/></Field>
      <Field label="披露年" hint="按原件发布年份查询，例如上年度的完整年报通常于次年披露。">
        <Input type="number" min="1990" max={yearNow} required value={year} onChange={e => setYear(e.target.value)}/>
      </Field>
      <Button type="submit" icon="search" variant="primary">查询财报</Button>
      <a className="filings-provider" href={markets[market].url} target="_blank" rel="noopener noreferrer">
        <Icon name="globe" size={14}/>{markets[market].source}<Icon name="external" size={12}/>
      </a>
    </form>
    {!security && <CompanySearch market={market} symbol={symbol} choose={setSymbol}/>}
    {query && <FilingWorkspace onFilings={onFilings} key={query.market + query.symbol} query={query} view={view} setView={setView}/>}
  </div>;
}

function FilingWorkspace({ query, view, setView, onFilings }: LinkedReports & { query: Query; view: View; setView: (next: View) => void }) {
  const [selected, setSelected] = useState<Filing[]>([]);
  const [analyses, setAnalyses] = useState<Record<string, Analysis>>({});
  const viewTabs = React.useRef<HTMLDivElement>(null);
  const receive = useCallback((id: string, result: Analysis) => setAnalyses(old => ({ ...old, [id]: result })), []);
  function toggle(filing: Filing) {
    if (selected.some(item => item.id === filing.id)) {
      setSelected(rows => rows.filter(row => row.id !== filing.id));
      if (selected.length === 1) {
        setView('archive');
        requestAnimationFrame(() => {
          const button = document.getElementById('filing-action-' + filing.id);
          (button ?? document.querySelector<HTMLElement>('.filings-search button[type="submit"]'))?.focus();
        });
      }
      setAnalyses(old => {
        const next = { ...old }; delete next[filing.id]; return next;
      });
    } else {
      setSelected(rows => [...rows, filing]);
      setView('analysis');
      requestAnimationFrame(() => viewTabs.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus());
    }
  }
  return <>
    {selected.length > 0 && <div ref={viewTabs} className="filings-view-tabs"><Tabs value={view} onChange={next => setView(next as View)}
      items={[{ id: 'archive', label: '披露原件' }, { id: 'analysis', label: '财务分析', count: selected.length }]}/></div>}
    <div hidden={view !== 'archive'}>
      <FilingList onFilings={onFilings} key={query.year} query={query} selected={selected} toggle={toggle}/>
    </div>
    {selected.length > 0 && <div hidden={view !== 'analysis'} className="filings-results">
      <div className="filings-selection">{selected.map(filing =>
        <SelectedFiling key={filing.id} filing={filing} receive={receive} remove={() => toggle(filing)}/>)}</div>
      {view === 'analysis' && <FinancialCharts periods={selected.flatMap(f => analyses[f.id]?.periods ?? [])}/>}
    </div>}
  </>;
}

function FilingList({ query, selected, toggle, onFilings }: LinkedReports & { query: Query; selected: Filing[]; toggle: (f: Filing) => void }) {
  const [items, setItems] = useState<Filing[]>();
  const [cacheNotice, setCacheNotice] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setItems(undefined); setCacheNotice('');
    filingRequest('filings?' + new URLSearchParams(query), controller.signal, '披露原件暂时无法加载')
      .then(body => {
        const result = parseFilings(body);
        if (controller.signal.aborted) return;
        if (isRecord(body) && body.stale === true) {
          const timestamp = isText(body.cached_at) ? Date.parse(body.cached_at) : NaN;
          const asOf = Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString('zh-CN') : '';
          setCacheNotice('披露来源暂时不可用，当前显示缓存目录' + (asOf ? '（' + asOf + '）' : ''));
        }
        if (onFilings && result.some(item=>item.market!==query.market || item.symbol!==query.symbol)) throw Error('披露证券不匹配');
        setItems(result);
        onFilings?.(result);
      })
      .catch(error => { if (!controller.signal.aborted) setError(messageFrom(error, '披露原件暂时无法加载')); });
    return () => controller.abort();
  }, [query, retry]);
  if (error) return <div>
    <RetryNotice message={error} onRetry={() => setRetry(n => n + 1)}/>
    {query.market === 'US' && <a href={/^\d+$/.test(query.symbol)
      ? 'https://www.sec.gov/edgar/browse/?CIK=' + encodeURIComponent(query.symbol)
      : 'https://www.sec.gov/search-filings'} target="_blank" rel="noopener noreferrer">
      在 SEC EDGAR 查询 {query.symbol} 的申报原件</a>}
  </div>;
  if (!items) return <LoadingStatus message="正在检索披露原件"/>;
  if (!items.length) return <div role="status" className="filings-status">{cacheNotice && <p>{cacheNotice}</p>}{query.symbol} 在 {query.year} 年没有检索到财报原件</div>;
  return <Card className="filings-library" title={marketNames[query.market] + ' · ' + query.symbol + ' 披露原件'}
    action={<span className="filings-meta">{query.year} 年 · {items.length} 份</span>}>
    {cacheNotice && <Notice>{cacheNotice}</Notice>}
    <div className="table-scroll"><Table className="data-table filings-table">
      <thead><tr><th>报告</th><th>披露日期</th><th>原始文件</th><th>分析</th></tr></thead>
      <tbody>{items.map(filing => {
        const active = selected.some(item => item.id === filing.id);
        return <tr key={filing.id} className={active ? 'selected-row' : undefined}><td><strong>{filing.title}</strong><small>{filing.form} · {filing.format}</small></td>
          <td><time dateTime={filing.filing_date}>{filing.filing_date}</time></td>
          <td><div className="filings-links"><a href={filing.source_url} target="_blank" rel="noopener noreferrer">官方原件<Icon name="external" size={12}/></a>
            <OriginalDownload filing={filing}/></div></td>
          <td><Button id={'filing-action-' + filing.id} aria-pressed={active} icon={active ? 'minus' : 'plus'} variant={active ? 'ghost' : 'secondary'} onClick={() => toggle(filing)}>{active ? '移出分析' : '加入分析'}</Button></td></tr>;
      })}</tbody>
    </Table></div>
  </Card>;
}

function OriginalDownload({ filing }: { filing: Filing }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const request = React.useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function download() {
    const controller = new AbortController();
    request.current = controller; setLoading(true); setError('');
    try {
      const response = await fetch(api + '/filings/' + encodeURIComponent(filing.id) + '/original', { signal: controller.signal });
      if (!response.ok || !response.headers.get('content-disposition')?.toLowerCase().startsWith('attachment')) {
        throw new Error('原件下载失败');
      }
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      if (!blob.size) throw new Error('原件为空');
      const name = [filing.symbol, filing.filing_date, filing.title].join('_').replace(/[<>:"/\\|?*]/g, '_').slice(0, 155);
      downloadFile(name + '.' + filing.format.toLowerCase(), blob);
    } catch {
      if (!controller.signal.aborted) setError('下载失败，请重试');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  return <><Button busy={loading} icon="download" variant="ghost" onClick={download}>{loading ? '下载中' : '下载'}</Button>
    {error && <span role="alert" className="field-error">{error}</span>}</>;
}

function SelectedFiling({ filing, receive, remove }: { filing: Filing; receive: (id: string, result: Analysis) => void; remove: () => void }) {
  const [result, setResult] = useState<Analysis>();
  const [ocr, setOcr] = useState<Analysis>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setResult(undefined);
    filingRequest('filings/' + encodeURIComponent(filing.id) + '/analysis', controller.signal, '分析暂时无法加载')
      .then(body => parseAnalysis(body, filing)).then(analysis => {
        if (!controller.signal.aborted) setResult(analysis);
      }).catch(error => { if (!controller.signal.aborted) setError(messageFrom(error, '分析暂时无法加载')); });
    return () => controller.abort();
  }, [filing, receive, retry]);
  const combined = React.useMemo(() => ocr ? supplementWithOcr(result, ocr) : result, [result, ocr]);
  useEffect(() => { if (combined) receive(filing.id, combined); }, [combined, filing.id, receive]);
  return <div className="filing-selection-row">
    <div className="filings-selected-title">
      <div className="filing-identity">
        <h2>{filing.title}</h2>
        <div className="filings-meta">{marketNames[filing.market]} · {filing.symbol} · 披露于 <time dateTime={filing.filing_date}>{filing.filing_date}</time>
          <Info label="多份财报说明">可以跨披露年份选择同一公司的原件。重复期间采用所选文件中披露日期较晚的版本。</Info>
        </div>
      </div>
      <a target="_blank" rel="noopener noreferrer" href={filing.source_url}>查看原件 <Icon name="external" size={13}/></a>
      {filing.format === 'PDF' ? <FilingOcr filing={filing} onResult={setOcr} remove={remove}/> :
        <Button variant="ghost" onClick={remove} aria-label={'移除 ' + filing.title}>移除</Button>}
    </div>
    {error && <RetryNotice message={error} onRetry={() => setRetry(n => n + 1)}/>}
    {!combined && !error ? <LoadingStatus message="正在从原件提取数据"/> :
      combined?.warnings.length ? <div className="filings-status" role="status">{combined.warnings.join(' ')}</div> :
      combined && !combined.periods.length ? <Notice>本份原件暂无可核对的财务科目</Notice> : null}
  </div>;
}
