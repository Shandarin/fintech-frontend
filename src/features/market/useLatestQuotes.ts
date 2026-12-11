import { useEffect, useState } from 'react';
import { pages } from '../../services/pagedApi';
import { requestJson } from '../../services/httpClient';
import { isDate } from '../../lib/validation';
import { normaliseQuoteRows, type Quote } from './quotes';
import type { MarketAsset } from './assets';

export function useLatestQuotes(assets: MarketAsset[]) {
  const key = JSON.stringify(assets.map(a => [a.id, a.metric]));
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{key: string; quotes: Map<string,Quote>; failures: string[]}>();
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    const queue: [string,string][] = JSON.parse(key);
    const quotes = new Map<string,Quote>();
    const failures: string[] = [];
    async function worker() {
      while (queue.length && !signal.aborted) {
        const [id,metric] = queue.shift()!;
        try {
          const params = { dataset:'main', asset_id:id, metric };
          const latest = await requestJson('/market-api/v1','market/latest?' + new URLSearchParams(params),{signal});
          if (latest.status === 404) continue;
          const date = (latest.body as {business_date?:string})?.business_date;
          if (latest.status !== 200 || !isDate(date)) throw new Error('无有效报价');
          const rows = metric === 'yield' ? normaliseQuoteRows([latest.body as Quote]) :
            normaliseQuoteRows(await pages<Quote>('market-api/v1/market/daily-return', signal, {...params, from:date, to:date}));
          const row = rows.find(r => r.business_date === date);
          if (row) quotes.set(id,row);
        } catch { if (!signal.aborted) failures.push(id); }
      }
    }
    setResult(undefined);
    Promise.all(Array.from({length:Math.min(4,queue.length)},worker)).then(() => {
      if (!signal.aborted) setResult({key,quotes,failures});
    });
    return () => controller.abort();
  },[key,attempt]);
  return { data: result?.key === key ? result : undefined, retry: () => setAttempt(n=>n+1) };
}
