import React, { useEffect, useRef, useState } from 'react';
import { Button, Field, Modal } from './ui';
import { Input } from './ui/input';
import { useApp } from '../state/AppContext';
import { Brand } from './Icon';
import { login, logout } from '../services/identity';

const roleNames = new Map([['MEMBER','普通用户'],['OPERATOR','操作员'], ['ANALYST','分析员'], ['VIEWER','访客']]);
const rights = new Map([['market:read','实时行情'], ['monitoring:read','查看监控'], ['monitoring:write','管理监控'], ['datasets:restricted','受限数据集']]);

export default function AccountPanel({ onClose }: { onClose: () => void }) {
  const { user, notify } = useApp();
  const [register,setRegister] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); }, []);
  if (user) return <Modal title="当前账号" onClose={onClose}
    footer={<Button onClick={() => { onClose(); logout(); notify('已退出登录', 'info'); }}>退出登录</Button>}>
    <dl className="key-values">
      <div><dt>用户名</dt><dd>{user.username}</dd></div>
      <div><dt>角色</dt><dd>{roleNames.get(user.role) ?? user.role}</dd></div>
      <div><dt>访问范围</dt><dd>{['公开数据', ...user.permissions.map(key => rights.get(key) ?? key)].join(' · ')}</dd></div>
    </dl>
  </Modal>;
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    if (register && new TextEncoder().encode(String(fields.get('password'))).length > 72) { setError('密码不能超过 72 字节'); return; }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError('');
    try {
      await login(String(fields.get('username')), String(fields.get('password')), controller.signal, register);
      if (!controller.signal.aborted) { onClose(); notify(register?'注册成功，已登录':'已登录'); }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof TypeError || !(cause instanceof Error) ? '服务暂不可用，请稍后重试' : cause.message);
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <Modal title={register?'注册账号':'账号登录'} onClose={onClose}>
    <form className="account-login" onSubmit={submit} onInput={()=>setError("")}>
      <Brand large/>
      <Field label="用户名"><Input required name="username" autoComplete="username" pattern={register?'[a-zA-Z0-9_][a-zA-Z0-9._\\-]{2,63}':undefined} maxLength={64} disabled={busy}/></Field>
      {register && <small>用户名 3–64 位，可用英文字母、数字和下划线，中间或末尾也可用点和短横线。</small>}
      {error.includes("用户名") && <p role="alert" className="monitor-error">{error}</p>}
      <Field label="密码"><Input required name="password" type="password" key={String(register)} autoComplete={register?'new-password':'current-password'} minLength={register?8:undefined} disabled={busy}/></Field>
      <small>{register?'密码至少 8 个字符，最多 72 字节。':'刷新页面后需重新登录。'}</small>
      {error && !error.includes("用户名") && <p role="alert" className="monitor-error">{error}</p>}
      <Button type="submit" variant="primary" busy={busy}>{register?'注册并登录':'登录'}</Button>
      <Button variant="ghost" disabled={busy} onClick={()=>{setRegister(!register);setError('');}}>{register?'已有账号？去登录':'没有账号？立即注册'}</Button>
    </form>
  </Modal>;
}

export function LoginButton({children,beforeOpen}:{children:React.ReactNode;beforeOpen?:()=>void}) {
  const [open,setOpen]=useState(false);
  return <>
    <Button aria-haspopup="dialog" onClick={()=>{beforeOpen?.();setOpen(true);}}>{children}</Button>
    {open && <AccountPanel onClose={()=>setOpen(false)}/>}
  </>;
}
