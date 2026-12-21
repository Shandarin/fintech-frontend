import React, { useEffect, useRef, useState } from 'react';
import { Button, Field, Modal } from './ui';
import { Input } from './ui/input';
import { useApp } from '../state/AppContext';
import { login, logout } from '../services/identity';

const roleNames = new Map([['OPERATOR','操作员'], ['ANALYST','分析员'], ['VIEWER','访客']]);
const rights = new Map([['market:read','实时行情'], ['monitoring:read','查看监控'], ['monitoring:write','管理监控'], ['datasets:restricted','受限数据集']]);

export default function AccountPanel({ onClose }: { onClose: () => void }) {
  const { user, notify } = useApp();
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
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError('');
    try {
      await login(String(fields.get('username')), String(fields.get('password')), controller.signal);
      if (!controller.signal.aborted) { onClose(); notify('已登录'); }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof TypeError || !(cause instanceof Error) ? '登录暂不可用，请稍后重试' : cause.message);
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <Modal title="账号登录" onClose={onClose}>
    <form className="account-login" onSubmit={submit}>
      <Field label="用户名"><Input required name="username" autoComplete="username" maxLength={64} disabled={busy}/></Field>
      <Field label="密码"><Input required name="password" type="password" autoComplete="current-password" disabled={busy}/></Field>
      <small>登录仅在当前页面有效，刷新后需重新登录。</small>
      {error && <p role="alert" className="monitor-error">{error}</p>}
      <Button type="submit" variant="primary" busy={busy}>登录</Button>
    </form>
  </Modal>;
}
