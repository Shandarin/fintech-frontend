import { isRecord, isText } from '../lib/validation';

export type Account = { username: string; role: string; permissions: string[] };
type Session = { token: string; expires: number; user: Account };
const listeners = new Set<() => void>();
let session: Session | undefined;
let timeout: ReturnType<typeof setTimeout> | undefined;

export function subscribeIdentity(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const account = () => session?.user ?? null;
export function logout() {
  clearTimeout(timeout);
  session = undefined;
  listeners.forEach(listener => listener());
}

export function sessionFromLogin(value: unknown): Session {
  if (!isRecord(value) || !isText(value.access_token) || !isText(value.expires_at) ||
      !isRecord(value.user) || !isText(value.user.username) || !isText(value.user.role) ||
      !Array.isArray(value.user.permissions) || !value.user.permissions.every(isText) ||
      !(Date.parse(value.expires_at) > Date.now())) throw new Error('登录凭证无效或已过期');
  return {
    token: value.access_token, expires: Date.parse(value.expires_at),
    user: { username: value.user.username, role: value.user.role, permissions: value.user.permissions },
  };
}

// Session credentials and user data are deliberately never persisted.
export async function login(username: string, password: string, signal: AbortSignal, register=false) {
  if (!window.isSecureContext) throw new Error('请使用 HTTPS 或本机地址登录');
  const response = await fetch(register?'/api/v1/auth/register':'/api/v1/auth/login', {
    method: 'POST', signal, redirect: 'error', cache: 'no-store', credentials: 'omit',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: username.trim(), password }),
  });
  if (register && response.status === 409) throw new Error('用户名已被使用，请换一个');
  if (register && response.status === 400) throw new Error('请检查用户名和密码格式');
  if (response.status === 401) throw new Error('用户名或密码有误');
  if (response.status === 429) throw new Error('请求过多，请稍后再试');
  if (response.status === 503) throw new Error('当前服务未启用账号登录');
  if (!response.ok) throw new Error(register?'注册暂不可用，请稍后重试':'登录暂不可用，请稍后重试');
  const next = sessionFromLogin(await response.json());
  if (signal.aborted) return;
  clearTimeout(timeout);
  session = next;
  timeout = setTimeout(logout, next.expires - Date.now());
  listeners.forEach(listener => listener());
}

// Only the local gateway can supply its own server credential. Never forward a personal JWT
// through that proxy, to an external URL, or to the general-purpose API console.
export async function protectedRequest(path: string, options: RequestInit) {
  if (!/^\/(?:api\/v1\/(?:market\/realtime|monitoring|screener|assistant)\/|graphql$)/.test(path)) throw new Error('服务路径无效');
  const owner = session;
  if (owner && owner.expires <= Date.now()) {
    logout();
    throw new Error('登录已过期');
  }
  const headers = new Headers(options.headers);
  if (owner) headers.set('Authorization', 'Bearer ' + owner.token);
  const endpoint = owner || path.startsWith('/api/v1/market/realtime/') ? path : path.replace(/^\/api\//, '/market-api/');
  const response = await fetch(endpoint, { ...options, headers, redirect: 'error', cache: 'no-store', credentials: 'omit' });
  if (owner && response.status === 401 && session === owner) logout();
  return response;
}
