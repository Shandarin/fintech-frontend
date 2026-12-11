import React, { useState } from 'react';
import { Button, Card, Badge } from '../../components/ui';
import { NativeSelect } from '../../components/ui/native-select';
import { DOCUMENT_TYPE_LABELS, type Doc } from './model';

export type NewsView = 'market' | 'pulse' | 'stock';
export function NewsModes({ view, select }: { view: NewsView; select: (view: NewsView) => void }) {
  return <div className="comparison-tools" role="group" aria-label="资讯展示方式">
    {([['market', '市场新闻'], ['pulse', '市场动态'], ['stock', '个股新闻']] as const).map(([id,label]) =>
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
    return <Card title={title}><ul className="headline-feed">{rows.map(item => <li key={item.record_id}>
      <button type="button" onClick={() => open(item.record_id)}>
        {!!item.date_known && item.business_date && <time dateTime={item.business_date}>{item.business_date}</time>}
        <span className="headline-title">{item.title || '阅读资料'}</span>
        {code && <Badge>{code}</Badge>}
        {item.metric && <small>{DOCUMENT_TYPE_LABELS[item.metric] || item.metric}</small>}
      </button>
    </li>)}</ul></Card>;
  }
  if (view === 'stock') return code ? feed('个股新闻', items) : <p>输入证券代码，查看关联新闻。</p>;
  if (view === 'pulse') return <>
    <NativeSelect aria-label="本页资料类型" value={kind} onChange={e => setKind(e.target.value)}>
      <option value="">本页全部类型</option>
      {Object.entries(DOCUMENT_TYPE_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
    </NativeSelect>
    {feed('市场动态', items.filter(item => !kind || item.metric === kind))}
  </>;
  const discussion = (doc: Doc) => ['social','wechat_index'].includes(doc.metric);
  return <div className="headline-columns">
    {feed('新闻与研报', items.filter(doc => !discussion(doc)))}
    {feed('讨论与公众号', items.filter(discussion))}
  </div>;
}
