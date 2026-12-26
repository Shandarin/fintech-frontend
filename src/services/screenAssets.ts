import { protectedRequest } from './identity';
import { normaliseQuoteRows, type Quote } from '../features/market/quotes';

export type NumericRule = {field:string; op:string; limit:string};
export type Criteria = { query: string; group: string; metric: string; rules?: NumericRule[]; groups?: string[]; field?: string; op?: string; limit?: string };

export const operators:Record<string,string>={gt:'>',gte:'≥',lt:'<',lte:'≤',eq:'='};
const messages:Record<string,string>={
  NOT_CONFIGURED:'后端尚未配置千问，请使用手动筛选。',
  MARKET_PROXY_NOT_CONFIGURED:'请先配置本地行情代理令牌。', DISABLED:'行情服务尚未配置访问令牌。',
  AI_QUEUED:'模型正在处理其他请求，请稍后重试。',AI_BUDGET_EXHAUSTED:'今日 AI 调用额度已用完。',
  UNSUPPORTED_CRITERIA:'无法完整解析条件，请指定资产类别、名称、最新收盘价或单日涨跌幅。',
  EMPTY_CATALOG:'资产目录暂无可用记录。', AI_UNAVAILABLE:'千问暂时无法解析，请稍后重试。'
};

export async function screenAssets(text:string, signal:AbortSignal) {
  const response=await protectedRequest('/api/v1/screener/query',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:text.trim()}),signal:AbortSignal.any([signal,AbortSignal.timeout(65000)])});
  const data=await response.json() as {code?:string;criteria:Criteria;items:(Quote & {entity_id:string})[]};
  if(response.status!==200)throw new Error(messages[data?.code??''] || '筛选失败，请检查服务连接和访问权限。');
  const c=data.criteria;
  if(!Array.isArray(data.items)||!Array.isArray(c.groups)||!Array.isArray(c.rules)||typeof c.query!=='string'||
    !['','close','yield'].includes(c.metric)||c.rules.some(r=>!['price','return'].includes(r.field)||!Object.hasOwn(operators,r.op)||typeof r.limit!=='string'||!r.limit.trim()||!Number.isFinite(Number(r.limit))))throw new Error('筛选结果格式异常');
  const matches=new Map<string,Quote|undefined>();
  for(const item of data.items){
    if(typeof item.entity_id!=='string')throw new Error('筛选结果格式异常');
    matches.set(item.entity_id,c.rules.length?normaliseQuoteRows([item])[0]:undefined);
  }
  return {criteria:c,matches};
}
