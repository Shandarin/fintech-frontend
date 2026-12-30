import { account, subscribeIdentity, type Account } from '../services/identity';
import React, { useSyncExternalStore, createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { PersistedState, Route } from '../types';
import { monitoringAlias, researchAlias, ROUTES } from '../config/navigation';
import { preferenceKey, readState, writeState } from '../lib/storage';

type Toast = { id: string; message: string; tone: 'success' | 'error' | 'info' };
interface Store {
  state: PersistedState; user: Account | null; route: Route; navigate: (route: Route) => void;
  update: (fn: (s: PersistedState) => PersistedState, action?: string, permission?: 'write' | 'admin' | 'self') => boolean;
  notify: (message: string, tone?: Toast['tone']) => void; toasts: Toast[]; dismissToast: (id: string) => void;
}
const Context = createContext<Store | null>(null);
const routeFromHash = (): Route => {
  const canonical=monitoringAlias(location.hash)??researchAlias(location.hash);
  if(canonical) history.replaceState(history.state,'',canonical);
  const value = location.hash.replace(/^#\/?/, '').split('?')[0];
  return ROUTES.includes(value as Route) ? value as Route : 'overview';
};
export function AppProvider({ children }: { children: React.ReactNode }) {
  const user = useSyncExternalStore(subscribeIdentity, account);
  return <UserState key={user?'member:'+user.username:'guest'} user={user}>{children}</UserState>;
}
function UserState({user,children}:{user:Account|null;children:React.ReactNode}) {
  const [state, setState] = useState<PersistedState>(()=>readState(user?.username));
  const [route, setRoute] = useState<Route>(routeFromHash);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const current = useRef(state);
  const owner = user?.username;
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const storageWarned = useRef(false);
  const counter = useRef(0);
  const dismissToast = useCallback((id: string) => {
    clearTimeout(timers.current.get(id)); timers.current.delete(id);
    setToasts(current => current.filter(toast => toast.id !== id));
  }, []);
  const notify = useCallback((message: string, tone: Toast['tone'] = 'success') => {
    const id = `notice-${++counter.current}`;
    setToasts(current => [...current.slice(-3), { id, message, tone }]);
    timers.current.set(id, setTimeout(() => dismissToast(id), 4500));
  }, [dismissToast]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== null && event.key !== preferenceKey(owner)) return;
      current.current = readState(owner);
      storageWarned.current = false;
      setState(current.current);
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [owner]);
  useEffect(() => {
    document.body.classList.toggle('red-positive', !state.prefs.positiveGreen);
    document.body.classList.toggle('compact-density', state.prefs.compact);
  }, [state.prefs]);
  useEffect(() => {
    let observer:ResizeObserver|undefined;
    let timeout:ReturnType<typeof setTimeout>;
    function stop(){observer?.disconnect();clearTimeout(timeout);}
    const fn = () => {
      stop();
      setRoute(routeFromHash());
      const top=history.state?.searchReturn;
      if(!top){window.scrollTo(0,0);return;}
      history.replaceState({...history.state,searchReturn:undefined},'');
      observer=new ResizeObserver(()=>{
        window.scrollTo(0,top);
        if(window.scrollY>=top-1)stop();
      });
      observer.observe(document.body);
      timeout=setTimeout(stop,2000);
    };
    window.addEventListener('hashchange', fn); return () => {stop();window.removeEventListener('hashchange', fn);};
  }, []);
  const navigate = useCallback((next: Route) => { location.hash = `/${next}`; setRoute(next); window.scrollTo(0, 0); }, []);
  const update = useCallback((fn: (s: PersistedState) => PersistedState, _action?: string, permission: 'write' | 'admin' | 'self' = 'self') => {
    if (permission !== 'self') { notify('此操作需要服务端授权', 'error'); return false; }
    // Serialize read-modify-write across tabs. Never persist a render or a storage event.
    const apply = () => {
      const next = fn(storageWarned.current ? current.current : readState(owner));
      next.watchGroups = next.watchGroups?.map(g => ({...g, ids:g.ids.filter(id => next.watchlist.includes(id))}));
      current.current = next;
      setState(next);
      const saved = writeState(next, owner);
      if (!saved && !storageWarned.current) notify('显示设置仅在当前会话保留', 'info');
      storageWarned.current = !saved;
    };
    if (navigator.locks) void navigator.locks.request(preferenceKey(owner), apply);
    else apply();
    return true;
  }, [notify, owner]);
  return <Context.Provider value={{ state, user, route, navigate, update, notify, toasts, dismissToast }}>{children}</Context.Provider>;
}
export function useApp() { const context = useContext(Context); if (!context) throw new Error('AppProvider missing'); return context; }
