import { requestLimit } from '../../lib/limit';
import { monthsBefore } from './comparison';
import { useQueries, type QueryFunctionContext } from '@tanstack/react-query';
import { pages } from '../../services/pagedApi';
import { requestJson } from '../../services/httpClient';
import { isDate } from '../../lib/validation';
import { normaliseQuoteRows, type Quote } from './quotes';
import type { MarketAsset } from './assets';

const run = requestLimit(4);
type Asset = Pick<MarketAsset,'id'|'metric'>;
type Window = 'latest' | 'quarter' | {from:string;to:string};

export function useQuoteSeries(assets: Asset[], windowFor: (id:string)=>Window, enabled=true) {
  const results=useQueries({queries:assets.map(({id,metric})=>{
    const window=windowFor(id);
    const refetchInterval:number|false=typeof window==='string' && assets.length<=40 ? 60_000 : false;
    return {
      queryKey:['market','series',id,metric,window], enabled,
      staleTime:30_000,
      refetchInterval,
      queryFn:({signal,client}:QueryFunctionContext)=>run(signal,async()=>{
        const params={dataset:'main',asset_id:id,metric};
        let range;
        if(typeof window==='string'){
          const latest=await client.fetchQuery({
            queryKey:['market','latest',id,metric],staleTime:30_000,
            queryFn:async({signal})=>{
              const response=await requestJson('/market-api/v1','market/latest?'+new URLSearchParams(params),{signal});
              if(response.status===404)return null;
              const row=response.body as Quote;
              if(response.status!==200 || !isDate(row?.business_date))throw new Error('无有效报价');
              return row;
            }
          });
          if(!latest)return [];
          if(metric==='yield')return normaliseQuoteRows([latest]);
          const to=latest.business_date;
          range={from:window==='quarter'?monthsBefore(to,3):to,to};
        }else range=window;
        signal.throwIfAborted();
        const rows=await pages<Quote>('market-api/v1/market/daily-return',signal,{...params,...range});
        return normaliseQuoteRows(rows).filter(r=>r.business_date>=range.from && r.business_date<=range.to);
      })
    };
  })});
  return {
    rows:Object.fromEntries(results.map((r,i)=>[assets[i].id,r.data??[]])) as Record<string,Quote[]>,
    loading:results.some(r=>r.isPending),
    failures:results.flatMap((r,i)=>r.isError?[assets[i].id]:[]),
    retry:()=>results.forEach(r=>{if(r.isError)void r.refetch();})
  };
}

export function useLatestQuotes(assets: MarketAsset[], enabled=true, expanded: string[]=[]) {
  const {rows,loading,failures,retry}=useQuoteSeries(assets,id=>expanded.includes(id)?'quarter':'latest',enabled);
  const quotes = new Map<string,Quote>();
  for (const [id,series] of Object.entries(rows)) {
    const last=series.at(-1);
    if(last)quotes.set(id,last);
  }
  return {data:loading?undefined:{quotes,failures},retry};
}
