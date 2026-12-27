import React from 'react';
import { Icon } from '../../components/Icon';
import { DOCUMENT_TYPE_LABELS, type groupHeadlines, newsMeta } from './model';

export type NewsView = 'market' | 'stock';

export function Headlines({ groups, code, open, onStock }: {
  groups: ReturnType<typeof groupHeadlines>; code: string; open: (id: string) => void; onStock: (code:string) => void;
}) {
  if (!groups.length) return null;
  return <div className="headline-feed">{groups.map(([day, rows],index) => {
    const commonType = rows.every(row => row.metric === rows[0].metric) ? rows[0].metric : '';
    return <section key={day}>
      <h2>
        <Icon name="calendar" size={15}/>
        {day ? <time dateTime={day}>{day}</time> : '日期未知'}
        {code && !index && <span>{code}</span>}
        <small>{commonType && !code && (DOCUMENT_TYPE_LABELS[commonType] || commonType) + ' · '}{groups.length===1?'本页 ':''}{rows.length} 条</small>
      </h2>
      <ul>{rows.map(item => {
        const {source, codes} = newsMeta(item);
        const related = !code && codes.length === 1 ? codes[0] : '';
        const timed = day && item.publishedAt.startsWith(day + 'T');
        return <li key={item.record_id}>
          {timed && <time dateTime={item.publishedAt} title={item.publishedAt}>{item.publishedAt.slice(11,16)}</time>}
          {!commonType && item.metric && <small>{DOCUMENT_TYPE_LABELS[item.metric] || item.metric}</small>}
          <button type="button" className="headline-title" onClick={() => open(item.record_id)}>
            <span>{item.title || '阅读资料'}</span>
          </button>
          {related && <button type="button" className="headline-stock" title={'查看 '+related+' 的个股新闻'}
            onClick={() => onStock(related)}>{related}</button>}
          {source && <span className="headline-source" title={source}>{source}</span>}
          <Icon name="chevron" size={15}/>
        </li>;
      })}</ul>
    </section>;
  })}</div>;
}
