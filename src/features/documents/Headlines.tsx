import React, { useState } from 'react';
import { Button, Card, Badge } from '../../components/ui';
import { NativeSelect } from '../../components/ui/native-select';
import { DOCUMENT_TYPE_LABELS, type Doc } from './model';

export type NewsView = 'market' | 'stock';
export function NewsModes({ view, select }: { view: NewsView; select: (view: NewsView) => void }) {
  return <div className="comparison-tools" role="group" aria-label="资讯展示方式">
    {([['market', '市场资讯'], ['stock', '个股新闻']] as const).map(([id,label]) =>
      <Button key={id} aria-pressed={view === id} variant={view === id ? 'primary' : 'ghost'}
        onClick={() => select(id)}>{label}</Button>)}
  </div>;
}

export function Headlines({ view, items, code, open }: {
  view: NewsView; items: Doc[]; code: string; open: (id: string) => void;
}) {
  const [kind, setKind] = useState('');
  function feed(title: string, rows: Doc[]) {
    if (!rows.length) return null;
    return <Card title={title}><ul className="headline-feed">{rows.map((item,index) => {
      const date=item.date_known && item.business_date;
      const prev=rows[index-1];
      return <li key={item.record_id}>
        {date && (!prev?.date_known || date!==prev.business_date) && <time dateTime={date}>{date}</time>}
        <button type="button" onClick={() => open(item.record_id)}>
          {item.metric && <small>{DOCUMENT_TYPE_LABELS[item.metric] || item.metric}</small>}
          <span className="headline-title">{item.title || '阅读资料'}</span>
          {code && <Badge>{code}</Badge>}
        </button>
      </li>;
    })}</ul></Card>;
  }
  if (view === 'stock') return code ? feed('个股新闻', items) : <p>输入证券代码，查看关联新闻。</p>;
  const filtered=items.filter(item => !kind || item.metric === kind);
  return <>
    <NativeSelect aria-label="本页资料类型" value={kind} onChange={e => setKind(e.target.value)}>
      <option value="">本页全部类型</option>
      {Object.entries(DOCUMENT_TYPE_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
    </NativeSelect>
    {feed('市场资讯', filtered)}
    {kind && items.length>0 && !filtered.length && <Button onClick={()=>setKind('')}>本页无此类型，显示全部</Button>}
  </>;
}
