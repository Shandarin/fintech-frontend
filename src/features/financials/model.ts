import { isDate, isRecord, isText, numericText } from '../../lib/validation';

export const marketNames = { CN: 'A 股', HK: '港股', US: '美股' };
export type Market = keyof typeof marketNames;
export const basisNames = { annual: '年度', half: '半年度', quarter: '单季', nine_months: '九个月累计' };
export const metricNames: Record<string, string> = {
  revenue: '营业收入', gross_profit: '毛利', operating_profit: '营业利润', net_income: '净利润（合并）',
  net_income_parent: '归母净利润', operating_cash_flow: '经营活动现金流量净额', cost_of_revenue: '营业成本',
  selling_expense: '销售费用', administrative_expense: '管理费用', sga_expense: '销售及管理费用', research_expense: '研发费用',
  income_tax: '所得税费用', assets: '资产总计', equity: '所有者权益合计', equity_parent: '归母权益',
};

export type Filing = {
  id: string; market: Market; symbol: string; title: string; filing_date: string;
  form: string; source_url: string; format: 'PDF' | 'HTML' | 'TXT';
};
export type Fact = { value: string; label: string; page?: number; anchor?: string; ocr?: boolean };
export function factName(key: string, fact: Fact): string {
  return metricNames[key] ?? (key.startsWith('product_cost/') ? fact.label + '成本' : fact.label);
}
export type Period = {
  end_date: string; basis: keyof typeof basisNames; currency: string;
  facts: Record<string, Fact>; filing: Filing;
};
export type Analysis = { periods: Period[]; warnings: string[] };

export function parseFilings(raw: unknown): Filing[] {
  if (!isRecord(raw) || !Array.isArray(raw.items)) throw new Error('原件目录格式异常');
  return raw.items.map((row: unknown) => {
    if (!isRecord(row) || !isText(row.id) || !isText(row.market) || !Object.hasOwn(marketNames, row.market)
      || !isText(row.title) || !isText(row.symbol) || !isText(row.form) || !isDate(row.filing_date)
      || (row.format !== 'HTML' && row.format !== 'PDF' && row.format !== 'TXT') || !isText(row.source_url))
      throw new Error('原件信息不完整');
    const url = new URL(row.source_url);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('原件链接无效');
    return row as Filing;
  });
}

export function parseAnalysis(raw: unknown, filing: Filing, ocr = false): Analysis {
  if (!isRecord(raw) || raw.filing_id !== filing.id || !Array.isArray(raw.periods)
    || !Array.isArray(raw.warnings) || !raw.warnings.every(isText)) throw new Error('财报分析响应异常');
  const periods = raw.periods.map((row: unknown): Period => {
    if (!isRecord(row) || !isDate(row.end_date) || !isText(row.basis) || !Object.hasOwn(basisNames, row.basis)
      || !isText(row.currency) || !isRecord(row.facts)) throw new Error('报告期信息不完整');
    const facts: Record<string, Fact> = {};
    for (const [key, data] of Object.entries(row.facts)) {
      if (!isRecord(data) || !isText(data.label)) throw new Error('财报科目无效');
      const value = numericText(data.value);
      if (value === undefined) throw new Error('财报金额无效');
      const page = data.page == null ? undefined : Number(data.page);
      if (page !== undefined && (!Number.isSafeInteger(page) || page < 1)) throw new Error('原件页码无效');
      facts[key] = { value, label: data.label, page, anchor: isText(data.anchor) ? data.anchor : undefined, ...(ocr ? { ocr: true } : {}) };
    }
    return { filing, end_date: row.end_date, currency: row.currency, basis: row.basis as Period['basis'], facts };
  });
  return { periods, warnings: raw.warnings as string[] };
}

/** Supplement each native column using only OCR of the same filing, period and currency. */
export function supplementWithOcr(native: Analysis | undefined, ocr: Analysis): Analysis {
  const periods = [...(native?.periods ?? [])];
  let added = 0;
  for (const extra of ocr.periods) {
    const i = periods.findIndex(p => p.filing.id === extra.filing.id && p.end_date === extra.end_date && p.basis === extra.basis && p.currency === extra.currency);
    if (i < 0) { periods.push(extra); added += Object.keys(extra.facts).length; }
    else {
      const original = periods[i];
      added += Object.keys(extra.facts).filter(key => !original.facts[key]).length;
      periods[i] = { ...original, facts: { ...extra.facts, ...original.facts } };
    }
  }
  const warnings = [...(native?.warnings ?? []), ...ocr.warnings].filter(w =>
    !periods.length || w !== '此原件未识别到可核验的报表指标，请查阅原件。');
  if (added) warnings.push('OCR 补充了 ' + added + ' 个科目值，请按原件页码核对。');
  return { periods, warnings: [...new Set(warnings)] };
}

export function sourceLink(filing: Filing, fact?: Fact): string {
  const url = new URL(filing.source_url);
  if (filing.format === 'PDF' && fact?.page) url.hash = 'page=' + fact.page;
  else if (fact?.anchor) url.hash = encodeURIComponent(fact.anchor);
  return url.href;
}

export function groupPeriods(periods: Period[]): Period[][] {
  const groups = new Map<string, Map<string, Period>>();
  for (const period of periods) {
    const key = [period.filing.market, period.filing.symbol, period.basis, period.currency].join('/');
    const dates = groups.get(key) ?? new Map<string, Period>();
    // Keep a complete column from the latest selected disclosure, including restatements.
    const existing = dates.get(period.end_date);
    if (!existing || existing.filing.filing_date < period.filing.filing_date) dates.set(period.end_date, period);
    groups.set(key, dates);
  }
  return [...groups.values()].map(dates => [...dates.values()].sort((a, b) => a.end_date.localeCompare(b.end_date)));
}

export const statementGroups = [
  {title:'利润表', keys:['revenue','cost_of_revenue','gross_profit','selling_expense','administrative_expense','sga_expense','research_expense','operating_profit','income_tax','net_income','net_income_parent']},
  {title:'资产负债表', keys:['assets','equity','equity_parent']},
  {title:'现金流量表', keys:['operating_cash_flow']},
];

export function priorYear(current: Period, periods: Period[]) {
  const matches = periods.filter(p => {
    const gap = (Date.parse(current.end_date) - Date.parse(p.end_date)) / 86400000;
    return p.basis === current.basis && p.currency === current.currency && p.filing.symbol === current.filing.symbol
      && p.filing.market === current.filing.market && gap >= 350 && gap <= 380;
  });
  return matches.length === 1 ? matches[0] : undefined;
}

export function yearChange(current?: Fact, previous?: Fact) {
  if (!current || !previous || Number(previous.value) <= 0) return;
  const value = (Number(current.value) / Number(previous.value) - 1) * 100;
  return Number.isFinite(value) ? value : undefined;
}

export function margins(period: Period) {
  const revenue = Number(period.facts.revenue?.value);
  if (!(revenue > 0)) return [];
  return [['gross_profit','毛利率'],['operating_profit','营业利润率'],['net_income','净利率'],['operating_cash_flow','经营现金流 / 营收']]
    .flatMap(([key,label]) => {
      const value = Number(period.facts[key]?.value) / revenue * 100;
      return Number.isFinite(value) ? [{key,label,value}] : [];
    });
}

export type BridgeStep = { label: string; from: number; to: number; total?: boolean };
export function profitBridge(periods: Period[]): BridgeStep[] {
  const current = periods.at(-1);
  if (!current?.facts.operating_profit) return [];
  const previous = priorYear(current, periods);
  if (!previous?.facts.operating_profit) return [];
  const currentFacts = current.facts;
  const start = Number(previous.facts.operating_profit.value);
  const end = Number(current.facts.operating_profit.value);
  const steps: BridgeStep[] = [{ label: previous.end_date + ' 营业利润', from: 0, to: start, total: true }];
  let running = start;
  const delta = (key: string) => {
    const left = previous.facts[key], right = currentFacts[key];
    return left && right ? Number(right.value) - Number(left.value) : undefined;
  };
  function step(label: string, change: number) {
    steps.push({ label, from: running, to: running + change });
    running += change;
  }
  const gross = delta('gross_profit');
  if (gross !== undefined) step('毛利变动影响', gross);
  else {
    const revenue = delta('revenue'), cost = delta('cost_of_revenue');
    if (revenue !== undefined && cost !== undefined) step('毛利变动（按收入减营业成本计算）', revenue - cost);
  }
  const selling = delta('selling_expense'), admin = delta('administrative_expense'), combined = delta('sga_expense');
  // The combined SG&A line includes both expenses. Use a single comparable presentation.
  if (combined !== undefined && (selling === undefined || admin === undefined)) step('销售及管理费用变动影响', -combined);
  else {
    if (selling !== undefined) step('销售费用变动影响', -selling);
    if (admin !== undefined) step('管理费用变动影响', -admin);
  }
  const research = delta('research_expense');
  if (research !== undefined) step('研发费用变动影响', -research);
  if (steps.length === 1) return [];
  const rounding = Number.EPSILON * Math.max(1, Math.abs(start), Math.abs(end), Math.abs(running)) * 8;
  if (Math.abs(end - running) > rounding) steps.push({ label: '其他营业项目净影响（差额）', from: running, to: end });
  steps.push({ label: current.end_date + ' 营业利润', from: 0, to: end, total: true });
  return steps;
}

export function dupont(current: Period, periods: Period[]) {
  if (current.basis !== 'annual') return;
  const previous = priorYear(current, periods);
  if (!previous) return;
  const prior = previous.facts, facts = current.facts;
  const parent = !!(facts.net_income_parent && facts.equity_parent && prior.equity_parent);
  const income = Number(facts[parent ? 'net_income_parent' : 'net_income']?.value);
  const equityKey = parent ? 'equity_parent' : 'equity';
  const equity = (Number(prior[equityKey]?.value) + Number(facts[equityKey]?.value)) / 2;
  const assets = (Number(prior.assets?.value) + Number(facts.assets?.value)) / 2;
  const revenue = Number(facts.revenue?.value);
  if (![assets, equity, income, revenue].every(Number.isFinite) || assets <= 0 || equity <= 0 || revenue <= 0) return;
  return { parent, roe: 100 * income / equity, margin: 100 * income / revenue, turnover: revenue / assets, leverage: assets / equity };
}

// Group the integer part only. Converting a source decimal to Number can discard digits.
export function groupedAmount(value:string) {
  return value.replace(/^([+-]?)(\d+)(?=\.|$)/,(_,sign,whole:string)=>
    sign+whole.replace(/\B(?=(\d{3})+(?!\d))/g,','));
}

export function disclosureYears(start:number,end:number) {
  return Array.from({length:end-start+1},(_,i)=>String(end-i));
}
