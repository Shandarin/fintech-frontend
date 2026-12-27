export type Doc = { record_id: string; entity_id: string; title: string; business_date: string; date_known: number; metric: string; payload: string; publishedAt: string };
export type DocPage = { items: Doc[]; next_cursor: string };
export type Payload = Record<string, string | number | null>;
export const DOCUMENT_TYPE_LABELS: Record<string, string> = { news: '新闻', social: '社交', markdown: '资金摘要', wechat_index: '公众号', pdf: '研报' };
/** The home feed traditionally calls social entries 讨论, not 社交. */
export const OVERVIEW_DOCUMENT_TYPE_LABELS: Record<string, string> = { ...DOCUMENT_TYPE_LABELS, social: '讨论' };
export const SOCIAL_COUNTER_LABELS: Record<string, string> = { view_count: '浏览', like_count: '点赞', reply_count: '回复', retweet_count: '转发', quote_count: '引用', bookmark_count: '收藏' };
export const present = (value: unknown) => value != null && String(value).trim() !== '';
export const parsePayload = (payload: string | null | undefined): Payload => {
  if (payload == null || payload.trim() === '') return {};
  const value = JSON.parse(payload);
  if (value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid document payload');
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field == null || typeof field === 'string' || typeof field === 'number')) as Payload;
};

export function normaliseDocument(raw: unknown): Doc | null {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid document record');
  const item = raw as Record<string, unknown>;
  if (!Object.keys(item).length) return null;
  const text = (key: string) => {
    if (item[key] == null) return '';
    if (typeof item[key] !== 'string') throw new Error('Invalid document field');
    return item[key] as string;
  };
  const recordId = text('record_id');
  if (!recordId.trim()) throw new Error('Missing document identifier');
  const publishedAt = item.time_status === 'publish_epoch_confirmed' && typeof item.event_time_raw === 'string' ? item.event_time_raw : '';
  return { publishedAt, record_id: recordId, title: text('title'), entity_id: text('entity_id'), business_date: text('business_date'),
    metric: text('metric'), payload: text('payload'), date_known: item.date_known === 1 || item.date_known === true ? 1 : 0 };
}

export function normaliseDocumentPage(raw: unknown): DocPage {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid documents response');
  const value = raw as { items?: unknown[]; next_cursor?: unknown };
  if (!Array.isArray(value.items) || (value.next_cursor != null && typeof value.next_cursor !== 'string')) throw new Error('Invalid documents response');
  return { items: value.items.map(normaliseDocument).filter((item): item is Doc => item !== null), next_cursor: typeof value.next_cursor === 'string' ? value.next_cursor : '' };
}


/** Confirmed news mappings in config/sources.json use one-based payload keys. */
export function newsMeta(doc: Doc) {
  const codes = new Set<string>();
  let source = '';
  if (doc.metric === 'news' && doc.payload) {
    try {
      const data = parsePayload(doc.payload);
      if (data.mapping_status === 'confirmed') {
        if (typeof data.col_04 === 'string') source = data.col_04.trim();
        const related = typeof data.col_07 === 'string' ? JSON.parse(data.col_07) : [];
        if (Array.isArray(related)) for (const item of related) {
          const code = item?.stocks_code;
          if (typeof code === 'string' && /^(SH|SZ|BJ)\d{6}$/i.test(code)) codes.add(code.toUpperCase());
        }
      }
    } catch { /* A missing or malformed relation must not hide the headline. */ }
  }
  return { source, codes: [...codes] };
}

export function groupHeadlines(items: Doc[]) {
  const days = new Map<string, Doc[]>();
  for (const item of items) {
    const day = item.date_known ? item.business_date : '';
    if (!days.has(day)) days.set(day, []);
    days.get(day)!.push(item);
  }
  // Cursors use the server's order. Sort only within a complete, timed day on this page.
  for (const [day, rows] of days) {
    if (day && rows.every(row => row.publishedAt.startsWith(day + 'T'))) {
      rows.sort((a,b) => b.publishedAt.localeCompare(a.publishedAt));
    }
  }
  return [...days];
}
