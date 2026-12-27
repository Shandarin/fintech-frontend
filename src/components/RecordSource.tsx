import { RetryNotice } from './RequestStatus';
import React, { useEffect, useId, useState } from 'react';
import { Button, CopyButton } from './ui';
import { isRecord } from '../lib/validation';
import { requestJson } from '../services/httpClient';

type Origin = { source_locator?: unknown; batch_id?: unknown; object_key?: unknown };
const textValue = (value:unknown) => typeof value === 'string' ? value : '';
export default function RecordSource({ domain, recordId, asset, day, metric = 'close', initialOpen = false }: {
  domain:'market'|'indicator'|'document'|'social'; recordId?:string; asset?:string; day?:string; metric?:string; initialOpen?:boolean;
}): React.ReactElement {
  const [open, setOpen] = useState(initialOpen);
  const [source, setSource] = useState<{id:string;file:string; location:string; batch:string}>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const contentId = useId();
  useEffect(() => {
    setSource(undefined); setError('');
    if (!open) return;
    const c = new AbortController();
    setBusy(true);
    async function read(path:string) {
      const response = await requestJson('/market-api/v1', path, {signal:c.signal});
      if (response.status !== 200) throw new Error('来源读取失败（HTTP ' + response.status + '）');
      return response.body;
    }
    async function load() {
      let id = recordId;
      if (!id && domain === 'market' && asset && day) {
        const query = new URLSearchParams({dataset:'main',asset_id:asset,metric,from:day,to:day,limit:'2'});
        const page = await read('market?' + query) as {items?:unknown} | null;
        const items = Array.isArray(page?.items) ? page.items.filter((row:unknown):row is {record_id:string} => isRecord(row) && textValue(row.record_id).trim() !== '') : [];
        if (!items.length) return;
        if (items.length !== 1) throw new Error('当天存在多条行情记录，无法确定来源');
        id = items[0].record_id;
      }
      if (!id) return;
      const body = await read('lineage/record/' + encodeURIComponent(id) + '?dataset=main&domain=' + domain) as {record?:Origin} | null;
      const record = body?.record;
      if (!isRecord(record)) return;
      const location = textValue(record.source_locator);
      const batch = textValue(record.batch_id) || (typeof record.batch_id === 'number' && Number.isFinite(record.batch_id) ? String(record.batch_id) : '');
      // Keep the canonical record source even when the optional batch metadata
      // cannot be read. A metadata error remains visible instead of replacing it.
      let file = textValue(record.object_key);
      if (batch) {
        try {
          const runs = await read('runs/' + encodeURIComponent(batch));
          if (!Array.isArray(runs)) throw new Error('Invalid batch metadata');
          const run = runs.find(isRecord);
          if (runs.length && !run) throw new Error('Invalid batch metadata');
          if (run?.metadata != null && run.metadata !== '') {
            if (typeof run.metadata !== 'string') throw new Error('Invalid batch metadata');
            const metadata:unknown = JSON.parse(run.metadata);
            if (!isRecord(metadata)) throw new Error('Invalid batch metadata');
            if (textValue(metadata.path)) file = textValue(metadata.path);
          }
        } catch {
          if (!c.signal.aborted) setError('导入批次信息读取失败');
        }
      }
      if (!c.signal.aborted) setSource({id,file, location, batch});
    }
    load().catch(e => { if (!c.signal.aborted) setError(e instanceof Error ? e.message : '来源读取失败'); })
      .finally(() => { if (!c.signal.aborted) setBusy(false); });
    return () => c.abort();
  }, [open, domain, recordId, asset, day, metric, retry]);
  const id=source?.id || recordId;
  const row=source?.location.match(/^row:(\d+)$/)?.[1];
  return <div className="record-source">
    {!initialOpen && <Button icon="branch" variant="ghost" aria-expanded={open} aria-controls={contentId} onClick={() => setOpen(v => !v)}>{open ? '收起来源' : '查看来源'}</Button>}
    {open && <div id={contentId} className="record-source-details">
      {busy && <span className="tools-loading" role="status">读取中…</span>}
      {error && <RetryNotice message={error} onRetry={() => setRetry(n => n + 1)}/>}
      {!busy && !error && !source && <small role="status">未找到对应的来源记录</small>}
      {source && <dl className="key-values">
        {source.file && <div><dt>原始文件</dt><dd>{source.file}</dd></div>}
        {source.location && <div><dt>{row?'文件行号':'文件内位置'}</dt><dd>{row||source.location}</dd></div>}
        {source.batch && <div><dt>导入批次</dt><dd>{source.batch}</dd></div>}
        <div><dt>记录编号</dt><dd>{source.id} <CopyButton value={source.id} label="复制编号"/></dd></div>
      </dl>}
      {!initialOpen && id && <a className="text-link" href={'#/lineage?'+new URLSearchParams({domain,id})}
        onClick={()=>history.replaceState({...history.state,searchReturn:window.scrollY},'')}>打开数据溯源</a>}
    </div>}
  </div>;
}
