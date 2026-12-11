import React, { useState } from 'react';
import { Button } from './ui';
import { Input } from './ui/input';
import { NativeSelect } from './ui/native-select';

export function SavedViews<T>({ storageKey, title, value, load, valid }: {
  storageKey: string; title: string; value: T; load: (value: T) => void; valid: (value: unknown) => boolean;
}) {
  const [views, setViews] = useState<{ name: string; value: T }[]>(() => {
    try {
      const data = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(data) ? data.filter(row => row && typeof row.name === 'string' && valid(row.value)) : [];
    } catch { return []; }
  });
  const [active, setActive] = useState('');
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  function commit(remove: boolean) {
    const nextName = name.trim();
    if (!remove && nextName !== active && views.some(row => row.name === nextName)) { setStatus('名称已使用'); return; }
    const next = views.filter(row => row.name !== active);
    if (!remove) next.push({ name: nextName, value });
    try {
      localStorage.setItem(storageKey, JSON.stringify(next)); setViews(next);
      setActive(remove ? '' : nextName); setName(remove ? '' : nextName); setStatus(remove ? '已删除' : '已保存');
    } catch { setStatus('当前浏览器无法保存'); }
  }
  return <details><summary>{title}</summary><div className="comparison-tools">
    <NativeSelect aria-label={title} value={active} onChange={e => {
      const id = e.target.value; setActive(id); setName(id); setStatus('');
      const row = views.find(item => item.name === id); if (row) load(row.value);
    }}><option value="">新建</option>{views.map(row => <option key={row.name}>{row.name}</option>)}</NativeSelect>
    <Input aria-label={title + '名称'} placeholder="名称" value={name} onChange={e => setName(e.target.value)}/>
    <Button disabled={!name.trim()} onClick={() => commit(false)}>保存</Button>
    <Button disabled={!active} onClick={() => commit(true)}>删除</Button><span role="status">{status}</span>
  </div></details>;
}
