import { useQuery } from '@tanstack/react-query';
import { account, protectedRequest } from '../services/identity';
import React,{createContext,useContext,useEffect,useState,useRef} from 'react';
import {Icon} from '../components/Icon';
export type Definition={name:string;type:'PRICE'|'DATA'|'ANNOUNCEMENT'|'AI';instrument_id?:string;combination?:string;conditions?:{field:string;operator:string;threshold:string}[];domain?:string;dataset?:string;entity_id?:string;metric?:string;changes?:string;category?:string;question?:string;trigger?:string;domains?:string[];schedule?:{kind:string;timezone:string;time?:string;weekday?:number;hours?:number;at?:string};once?:boolean;cooldown_minutes?:number;browser_notify?:boolean};
export const defaultMonitorRules = [
  {id:'moutai', rule:{name:'贵州茅台单日涨幅超过 3%',type:'PRICE',instrument_id:'EQUITY:XSHG:600519',conditions:[{field:'change_percent',operator:'GT',threshold:'3'}]}},
  {id:'catl', rule:{name:'宁德时代单日跌幅超过 3%',type:'PRICE',instrument_id:'EQUITY:XSHE:300750',conditions:[{field:'change_percent',operator:'LT',threshold:'-3'}]}},
  {id:'byd', rule:{name:'比亚迪单日涨幅超过 5%',type:'PRICE',instrument_id:'EQUITY:XSHE:002594',conditions:[{field:'change_percent',operator:'GT',threshold:'5'}]}},
  {id:'cmb', rule:{name:'招商银行发布财报',type:'ANNOUNCEMENT',instrument_id:'EQUITY:XSHG:600036',category:'REPORT'}},
  {id:'pingan', rule:{name:'中国平安发布财报',type:'ANNOUNCEMENT',instrument_id:'EQUITY:XSHG:601318',category:'REPORT'}}
] satisfies {id:string;rule:Partial<Definition> & Pick<Definition,'name'|'type'>}[];

export type MonitorRule={id:string;version:number;name:string;kind:string;enabled:boolean;status:string;next_at:string|null;definition:Definition};
export type MonitorEvent={id:string;rule_id:string;kind:string;title:string;body:Record<string,unknown>;created_at:string;read_at:string|null;browser_notify:boolean};
export type EventPage={items:MonitorEvent[];unread:number;latest_id:string;next_cursor:string};
export const monitorLabels:Record<string,string>={PRICE:'资产价格',DATA:'数据发布',ANNOUNCEMENT:'公司公告',AI:'AI 搜索',SYSTEM:'运行提醒',READY:'等待检查',PAUSED:'已暂停',MATCH:'条件满足',CONDITION_MET:'条件仍满足（已提醒）',NO_MATCH:'未满足',NO_NEW_FACTS:'暂无新事实',BASELINE_ESTABLISHED:'基准已建立',INSUFFICIENT_EVIDENCE:'证据不足',RUNNING:'执行中',PENDING:'等待行情',QUOTE_UNVERIFIED:'行情未通过有效性检查',FIELD_UNAVAILABLE:'来源不提供此字段',PREVIOUS_CLOSE_UNAVAILABLE:'缺少可靠昨收',AI_BUDGET_EXHAUSTED:'AI 今日额度已用完',NOT_CONFIGURED:'尚未配置',UNVERIFIED:'尚未验证',VERIFIED:'验证通过',FAILED:'检查失败',SOURCE_UNAVAILABLE:'来源暂不可用',SOURCE_TIMEOUT:'来源超时',SOURCE_QUEUED:'等待来源预算',AI_QUEUED:'等待 AI 执行',VERSION_CONFLICT:'规则已更新，请刷新后再试',RULE_RUNNING:'规则正在运行，请稍后再试',AI_NOT_VERIFIED:'请先在运行状态中验证 AI 服务',SOURCE_NOT_VERIFIED:'请先验证公告来源',DATA_TARGET_NOT_FOUND:'未找到此数据集',CAPACITY_EXCEEDED:'启用规则数量已达上限',MONITORING_UNAVAILABLE:'监控服务暂不可用',UNSUPPORTED_INSTRUMENT:'请先搜索并选择资产',SCHEDULE_IN_PAST:'执行时间必须在未来',CANCELLED:'已取消',INTERRUPTED:'执行中断',UNSUPPORTED_DATASET:'仅支持已接入的正式数据集'};
export const monitorText=(s:string)=>monitorLabels[s]||s;
export async function monitorApi<T>(path:string,method='GET',body?:unknown,signal?:AbortSignal):Promise<T>{
 const response=await protectedRequest('/api/v1/monitoring/'+path,{method,signal,cache:'no-store',redirect:'error',headers:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const value=await response.json().catch(()=>({code:'MONITORING_UNAVAILABLE'}));if(!response.ok)throw Object.assign(new Error(response.status === 401 ? '请登录后查看监控' : response.status === 403 ? '当前账号无此监控权限' : response.status === 429 ? '请求过多，请稍后重试' : monitorText(value.code||'MONITORING_UNAVAILABLE')), {status: response.status});return value;
}
function validEvents(value: unknown): MonitorEvent[] {
  if (!Array.isArray(value) || value.some(e => !e || typeof e.id !== 'string' || !/^\d+$/.test(e.id) ||
      typeof e.kind !== 'string' || typeof e.title !== 'string' || !e.body || typeof e.body !== 'object' ||
      Array.isArray(e.body) || !Number.isFinite(Date.parse(e.created_at)))) throw new Error('监控事件格式异常');
  return value;
}
export function validEventPage(value: unknown): EventPage {
  const page = value as EventPage;
  if (!page || !Number.isSafeInteger(page.unread) || page.unread < 0 ||
      typeof page.latest_id !== 'string' || !/^\d+$/.test(page.latest_id)) throw new Error('监控事件格式异常');
  validEvents(page.items);
  return page;
}
export function freshEvents(value: unknown, after: string): MonitorEvent[] {
  // The sequence is shared across accounts, so IDs may skip numbers.
  return [...new Map(validEvents(value).map(event => [event.id, event])).values()]
    .filter(event => BigInt(event.id) > BigInt(after))
    .sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1);
}
// Preserve the boundary of a loaded page when live messages push rows off the first page.
export function mergeHistory(newer: MonitorEvent[], older: MonitorEvent[]) {
  const seen = new Set(newer.map(item => item.id));
  return [...newer, ...older.filter(item => !seen.has(item.id))];
}
type EventFeed = EventPage & { expanded?: boolean };
export function mergeEvents(page: EventFeed, additions: MonitorEvent[]): EventFeed {
  const fresh = freshEvents(additions, page.latest_id);
  if (!fresh.length) return page;
  const merged = [...fresh.reverse(), ...page.items];
  const items = page.expanded ? merged : merged.slice(0,50);
  return {
    ...page, items, latest_id: items[0].id, unread: page.unread + fresh.filter(event => !event.read_at).length,
    next_cursor: !page.expanded && items.length === 50 ? items[items.length - 1].id : page.next_cursor,
  };
}
export function refreshEvents(previous: EventFeed|null, next: EventPage): EventFeed {
  if(!previous)return next;
  if(BigInt(previous.latest_id)>BigInt(next.latest_id))return previous;
  return previous.expanded ? {...next,expanded:true,items:mergeHistory(next.items,previous.items),next_cursor:previous.next_cursor} : next;
}
export function collapseEvents(page: EventFeed|null) {
  if(!page?.expanded)return page;
  const items=page.items.slice(0,50);
  return {...page,expanded:false,items,next_cursor:page.items.length>50 ? items[49].id : page.next_cursor};
}
export function safeSource(url:unknown):string|null{if(typeof url!=='string')return null;try{const u=new URL(url);return ['https:','http:'].includes(u.protocol)?u.href:null;}catch{return null;}}

async function browserNotify(event: MonitorEvent, scope: string, signal: AbortSignal) {
  if (!event.browser_notify || !('Notification' in window) || Notification.permission !== 'granted' || !navigator.locks) return;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope));
  const key = 'fintech-monitor-last-notification:' + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  await navigator.locks.request(key, () => {
    try {
      const last = localStorage.getItem(key) || '0';
      if (signal.aborted || BigInt(event.id) <= BigInt(last)) return;
      localStorage.setItem(key, event.id);
      const notification = new Notification(event.title, { body: monitorText(event.kind), tag: 'monitor-' + event.id });
      const dismiss = () => notification.close();
      signal.addEventListener('abort', dismiss, { once: true });
      notification.onclose = () => signal.removeEventListener('abort', dismiss);
      notification.onclick = () => {
        if (!signal.aborted) {
          window.focus();
          location.hash = '/monitoring?tab=events&event=' + event.id;
        }
        notification.close();
      };
    } catch { /* Notification and storage failures must not affect in-app delivery. */ }
  });
}

type MonitorState = { page: EventFeed | null; setPage: React.Dispatch<React.SetStateAction<EventFeed|null>>; error: string; connection: string; write: boolean; refresh: () => void };
const Context = createContext<MonitorState>({ page:null, setPage:()=>{}, error:'', connection:'', write:false, refresh: () => {} });
export function MonitorProvider({ children }: { children: React.ReactNode }) {
  const user = account();
  const [page, setPage] = useState<EventFeed | null>(null);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState('');
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    if (!user) { setError('请登录后查看个人监控'); return; }
    if (!user.permissions.includes('monitoring:read')) {
      setError('当前账号无监控权限');
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    let socket: WebSocket | undefined;
    let reconnect: ReturnType<typeof setTimeout>, silence: ReturnType<typeof setTimeout>;
    let attempts = 0, busy = false, queued = false;
    let cursor: string | null = null;
    function receive(items: unknown) {
      if (cursor === null || signal.aborted) return;
      const fresh = freshEvents(items, cursor);
      if (!fresh.length) return;
      cursor = fresh[fresh.length - 1].id;
      setPage(previous => previous && mergeEvents(previous, fresh));
      for (const event of fresh) void browserNotify(event, user ? 'user:' + user.username : 'gateway', signal).catch(() => {});
    }
    function retry() {
      if (signal.aborted) return;
      clearTimeout(reconnect);
      setConnection('推送中断，正在补查');
      reconnect = setTimeout(sync, Math.min(15000, 1000 * 2 ** attempts++));
    }
    async function connect() {
      if (socket || signal.aborted || cursor === null) return;
      const ticket = await monitorApi<{ticket: string}>('ws-ticket?after=' + cursor, 'POST', undefined, signal);
      if (signal.aborted) return;
      if (!/^[A-Za-z0-9_-]{20,200}$/.test(ticket.ticket)) throw new Error('监控票据无效');
      const url = new URL('/ws/v1/monitoring', location.href);
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      url.searchParams.set('ticket', ticket.ticket);
      const ws = new WebSocket(url);
      socket = ws;
      const watch = () => { clearTimeout(silence); silence = setTimeout(() => ws.close(), 45000); };
      watch();
      ws.onmessage = event => {
        if (signal.aborted || socket !== ws) return;
        try {
          const message = JSON.parse(event.data);
          if (message.type === 'events') receive(message.items);
          else if (!['hello','heartbeat'].includes(message.type)) throw new Error('推送格式异常');
          attempts = 0;
          setConnection('实时推送已连接');
          watch();
        } catch { ws.close(); }
      };
      ws.onerror = () => ws.close();
      ws.onclose = () => {
        if (signal.aborted || socket !== ws) return;
        socket = undefined;
        clearTimeout(silence);
        retry();
      };
    }
    async function sync() {
      if (signal.aborted) return;
      if (busy) { queued = true; return; }
      busy = true;
      clearTimeout(reconnect);
      try {
        const next = validEventPage(await monitorApi('events', 'GET', undefined, signal));
        if (signal.aborted) return;
        if (cursor === null) cursor = next.items[0]?.id ?? '0';
        // REST fallback when reconnecting, including gaps larger than one server page.
        while (!signal.aborted && BigInt(cursor) < BigInt(next.latest_id)) {
          const before: string = cursor;
          const batch = await monitorApi<{items: MonitorEvent[]}>('events/new?after=' + cursor, 'GET', undefined, signal);
          receive(batch.items);
          if (cursor === before) break;
        }
        if (signal.aborted) return;
        setPage(previous => refreshEvents(previous,next));
        setError('');
        if (!socket) {
          try { await connect(); } catch { retry(); }
        }
      } catch (cause) {
        if (!signal.aborted) {
          setError(cause instanceof Error && !(cause instanceof TypeError) ? cause.message : '监控服务暂不可用');
          if (!(cause && typeof cause === 'object' && 'status' in cause && [401,403,503].includes(Number(cause.status)))) retry();
        }
      } finally {
        busy = false;
        if (queued && !signal.aborted) { queued = false; void sync(); }
      }
    }
    const visible = () => { if (!document.hidden) void sync(); };
    document.addEventListener('visibilitychange', visible);
    refresh.current = sync;
    void sync();
    return () => {
      controller.abort(); clearTimeout(reconnect); clearTimeout(silence); socket?.close();
      document.removeEventListener('visibilitychange', visible);
    };
  }, [user]);
  const write = Boolean(page && (!user || user.permissions.includes('monitoring:write')));
  return <Context.Provider value={{ page, setPage, error, connection, write, refresh: () => refresh.current() }}>{children}</Context.Provider>;
}
export const useMonitoring = () => useContext(Context);
export function MonitorWidgetActions() {
  const user = account();
  const { page } = useMonitoring();
  const canAdd = !user || (user.permissions.includes('monitoring:read') && user.permissions.includes('monitoring:write'));
  return <div className="monitor-widget-actions">
    {!!page?.unread && <a className="dashboard-inline-link" href="#/monitoring?tab=events">{page.unread} 条未读</a>}
    {user?.permissions.includes('monitoring:read') &&
      <a className="dashboard-inline-link" href="#/monitoring?tab=rules">全部<Icon name="arrow" size={14}/></a>}
    {canAdd && <a className="monitor-add" href="#/monitoring?new=1" aria-label="新增监控" title="新增监控"><Icon name="plus" size={16}/></a>}
  </div>;
}

export function MonitorWidget() {
  const user = account();
  const canRead = !!user?.permissions.includes('monitoring:read');
  const rules = useQuery({
    queryKey:['monitoring','rules'],
    enabled:canRead,
    queryFn:({signal})=>monitorApi<{items:MonitorRule[]}>('rules','GET',undefined,signal),
    refetchInterval:30_000,
    staleTime:10_000
  });
  if(!user)return <div className="monitor-widget" aria-label="默认监控">
    {defaultMonitorRules.map(({id,rule})=><a className="monitor-event-row" key={id} href={'#/monitoring?new=1&preset='+id}>
      <span>{rule.name}</span>
      <small>{monitorText(rule.type)} · 待启用</small>
    </a>)}
  </div>;
  if(!canRead)return <p className="monitor-empty">当前账号没有查看监控的权限。</p>;
  if(rules.isError)return <p className="monitor-empty" role="status">{rules.error.message} <button onClick={()=>void rules.refetch()}>重试</button></p>;
  if(rules.isPending)return <p className="monitor-empty" role="status">正在加载监控规则…</p>;
  if(!rules.data.items.length)return <p className="monitor-empty">暂无监控规则。</p>;
  return <div className="monitor-widget">
    {rules.data.items.slice(0,5).map(rule=><a className="monitor-event-row" key={rule.id} href="#/monitoring?tab=rules">
      <span>{rule.name}</span>
      <small>{monitorText(rule.kind)} · {rule.enabled ? monitorText(rule.status) : '已暂停'}</small>
    </a>)}
  </div>;
}
