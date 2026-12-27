import type { Account } from '../../services/identity';
import type { User } from '../../types';
export type AssetRow = { asset_id: string; metadata: string };
export type MarketAsset = { id: string; group: string; metric: string; code?: string; name?: string };

export function assetLabel({id,name,code,group}:MarketAsset) {
  return [...new Set([name||id,code||id,group].filter(Boolean))].join(' · ');
}

export function searchAssets(assets: MarketAsset[], query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return assets;
  const exact: MarketAsset[] = [], partial: MarketAsset[] = [];
  for (const asset of assets) {
    const fields = [asset.id, asset.name, asset.code].map(value => value?.toLowerCase());
    if (fields.includes(term) || asset.code?.split('.')[0].toLowerCase() === term) exact.push(asset);
    else if (fields.some(value => value?.includes(term))) partial.push(asset);
  }
  return exact.concat(partial);
}

export function filingSecurity(asset: MarketAsset) {
  if (asset.metric !== 'close') return;
  const code = asset.code || '';
  // Only unambiguous A-share prefixes. A Wind suffix alone can also identify an index.
  if (/^(?:60[0135]\d{3}|68[89]\d{3})\.SH$|^(?:00[0123]\d{3}|30[01]\d{3})\.SZ$/.test(code))
    return {market:'CN' as const, symbol:code.slice(0,6)};
  const match = /^EQUITY:(XSHG|XSHE|XHKG|US):([A-Z0-9.-]+)$/.exec(asset.id);
  if (!match) return;
  const [,venue,symbol] = match;
  if (venue === 'US' && /^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol)) return {market:'US' as const,symbol};
  if (venue === 'XHKG' && /^\d{1,5}$/.test(symbol)) return {market:'HK' as const,symbol:symbol.padStart(5,'0')};
  if (['XSHG','XSHE'].includes(venue) && /^\d{6}$/.test(symbol)) return {market:'CN' as const,symbol};
}

// News uses exchange-prefixed codes. A bare symbol can match both an index and a stock.
export function newsCode(id:string,windCode?:string) {
  const wind=/^(\d{6})\.(SH|SZ)$/.exec(windCode??'');
  if(wind) return wind[2]+wind[1];
  const match=/^(?:EQUITY|INDEX):(XSHG|XSHE):(\d{6})$/.exec(id);
  if(match) return (match[1]==='XSHG'?'SH':'SZ')+match[2];
}

export function newsEquity(code:string) {
  const match=/^(SH|SZ)(\d{6})$/.exec(code);
  if(!match) return;
  const id='EQUITY:'+(match[1]==='SH'?'XSHG':'XSHE')+':'+match[2];
  if(filingSecurity({id:code,group:'',metric:'close',code:match[2]+'.'+match[1]})) return id;
}

/** Parse one raw catalog record. Invalid metadata fails closed. */
export function assetFromApi(item: AssetRow): MarketAsset | null {
  if (!item || typeof item.asset_id !== 'string' || !item.asset_id.trim() || typeof item.metadata !== 'string') throw new Error('Invalid asset metadata');
  const meta = JSON.parse(item.metadata) as Record<string, unknown>;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new Error('Invalid asset metadata');
  if (!['close', 'yield'].includes(String(meta.字段)) || meta.大类 === '示例') return null;
  const code = typeof meta.Wind代码 === 'string' ? meta.Wind代码.trim().toUpperCase() : '';
  const name = typeof meta.名称 === 'string' ? meta.名称.trim() : '';
  return { ...(code && {code}), ...(name && {name}), id: item.asset_id, group: typeof meta.大类 === 'string' ? meta.大类 : '', metric: String(meta.字段) };
}
export function normaliseAssets(rows: AssetRow[]): MarketAsset[] {
  return rows.flatMap(row => assetFromApi(row) || []);
}

const classes: Record<string, string> = { 中国权益: 'equity', 全球权益: 'equity', 全球债券: 'bond', 外汇: 'fx', 大宗商品: 'commodity' };
export function visibleAssets(catalog: MarketAsset[], user: User | Account | null) {
  return catalog.filter(item => !user || 'permissions' in user ||
    user.allowedClasses.some(kind => kind === classes[item.group]) ||
    (item.group === '另类' && user.role !== 'viewer'));
}
