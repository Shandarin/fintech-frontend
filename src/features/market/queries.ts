import { queryOptions, useQueries, useQuery } from '@tanstack/react-query';
import { pages } from '../../services/pagedApi';
import { assetFromApi, normaliseAssets, type AssetRow } from './assets';
import { normaliseQuoteRows, type Quote } from './quotes';

const catalogOptions=queryOptions({
  queryKey:['market','assets'],
  queryFn:({signal})=>pages<AssetRow>('market-api/v1/assets',signal),
  staleTime:5*60_000,
});

export function useCatalog(enabled=true){
  return useQuery({...catalogOptions,enabled,select:normaliseAssets});
}

// Search can skip individual malformed entries. The full catalog validates every row.
function searchCatalog(rows:AssetRow[]){
  return rows.flatMap(row=>{
    try {
      const asset=assetFromApi(row);
      return asset?[asset]:[];
    } catch { return []; }
  });
}
export function useSearchAssets(){
  return useQuery({...catalogOptions,select:searchCatalog});
}

export function historyOptions(id:string,metric:string){
  const path=metric==='yield'?'market':'market/daily-return';
  return queryOptions({
    queryKey:['market','history',id,metric],
    queryFn:async ({signal})=>normaliseQuoteRows(await pages<Quote>('market-api/v1/'+path,signal,
      {dataset:'main',asset_id:id,metric})),
    staleTime:60_000,
    enabled:!!id && !!metric,
  });
}

export function useComparison(ids:string[]){
  return useQueries({
    queries:ids.map(id=>historyOptions(id,'close')),
    combine:results=>({
      loading:results.some(r=>r.isPending),
      errors:results.flatMap((r,i)=>r.isError?[ids[i]]:[]),
      items:results.flatMap((r,i)=>r.data?[{id:ids[i],rows:r.data}]:[]),
      retry:()=>results.forEach(r=>{if(r.isError) void r.refetch();}),
    })
  });
}

export function useNewsCodes(enabled=true){
  return useQuery({
    queryKey:['market','news','securities'],enabled,staleTime:5*60_000,
    queryFn:async({signal})=>{
      const rows=await pages<{code:string}>('market-api/v1/news/securities',signal,{dataset:'main'});
      if(rows.some(row=>typeof row?.code!=='string')) throw new Error('证券目录暂时无法加载');
      return [...new Set(rows.map(row=>row.code).filter(Boolean))];
    }
  });
}
