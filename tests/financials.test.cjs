const test = require('node:test');
const assert = require('node:assert/strict');
const { disclosureYears, parseFilings, parseAnalysis, groupPeriods, profitBridge, sourceLink, dupont } = require('../.test-build/src/features/financials/model.js');
const { incomeFlow } = require('../.test-build/src/features/financials/incomeFlow.js');
const { supplementWithOcr } = require('../.test-build/src/features/financials/model.js');

const filing = {
  id: 'annual', market: 'HK', symbol: '00700', form: '年报', format: 'PDF', filing_date: '2026-04-09',
  title: '2025 年報', source_url: 'https://www1.hkexnews.hk/listedco/listconews/sehk/2026/0409/2026040901232_c.pdf',
};
const fact = value => ({ value, label: 'reported line', page: 8 });
test('supplements only missing values from OCR of matching statements and retains original page numbers', () => {
  const nativePeriod = period('2025','8','10');
  const ocrPeriod = { ...nativePeriod, facts: { operating_profit: fact('99'), revenue: fact('24') } };
  const raw = { filing_id: filing.id, periods: [ocrPeriod, { ...ocrPeriod, currency: 'HKD' }], warnings: [] };
  const ocr = parseAnalysis(raw, filing, true);
  const combined = supplementWithOcr({ periods: [nativePeriod], warnings: [] }, ocr);
  assert.equal(combined.periods.length, 2);
  assert.equal(combined.periods[0].facts.operating_profit.value,'8');
  assert.equal(combined.periods[0].facts.operating_profit.ocr,undefined);
  assert.equal(combined.periods[0].facts.revenue.ocr,true);
  assert.equal(combined.periods[0].facts.revenue.page,8);
  assert.equal(combined.periods[1].facts.operating_profit.value,'99');
});
function flowFor(values, market = 'US') {
  const row = { filing: { ...filing, market }, facts: Object.fromEntries(Object.entries(values).map(([key, n]) => [key, fact(String(n))])) };
  const graph = incomeFlow(row);
  for (const node of graph.nodes) {
    assert.ok(node.keys.length && node.keys.every(k => row.facts[k]), node.label);
    const incoming = graph.links.filter(l => l.target === node.id);
    const outgoing = graph.links.filter(l => l.source === node.id);
    for (const edges of [incoming, outgoing].filter(edges => edges.length)) {
      assert.ok(edges.every(l => l.value > 0 && Number.isFinite(l.value)));
      assert.ok(Math.abs(edges.reduce((sum, l) => sum + l.value, 0) - Math.abs(node.amount)) < 1e-6, node.id);
    }
  }
  return graph;
}

test('income Sankey reconciles Apple product families, product costs and SG&A exactly once', () => {
  const g = flowFor({ revenue: 100, gross_profit: 60, operating_profit: 35, net_income_parent: 30, income_tax: 7,
    cost_of_revenue: 40, sga_expense: 15, selling_expense: 9, administrative_expense: 6, research_expense: 10,
    'product/us-gaap:ProductMember': 80, 'product/us-gaap:ServiceMember': 20,
    'product/aapl:IPhoneMember': 50, 'product/aapl:MacMember': 30,
    'product_cost/us-gaap:ProductMember': 35, 'product_cost/us-gaap:ServiceMember': 5 });
  assert.deepEqual(g.links.filter(l => l.target === 'revenue').map(l => l.value), [80, 20]);
  assert.deepEqual(g.links.filter(l => l.target === 'product/us-gaap:ProductMember').map(l => l.value), [50, 30]);
  assert.deepEqual(g.links.filter(l => l.source === 'cost_of_revenue').map(l => l.value), [35, 5]);
  assert.equal(g.nodes.find(n => n.id === 'residual/net_income_parent').tone, 'gain');
  assert.ok(!g.nodes.some(n => n.id === 'selling_expense'));
});

test('mainland product gap, derived gross and Hong Kong segment partitions stay traceable', () => {
  const cn = flowFor({ revenue: 100, cost_of_revenue: 15, 'product/茅台酒': 85, 'product/系列酒': 10,
    operating_profit: 60, net_income: 45 }, 'CN');
  assert.equal(cn.nodes.find(n => n.id === 'unallocated_revenue').amount, 5);
  assert.deepEqual(cn.nodes.find(n => n.id === 'gross_profit').keys, ['revenue','cost_of_revenue']);
  const hk = flowFor({ revenue: 100, gross_profit: 50, operating_profit: 20, net_income: 15,
    'segment/增值服務': 70, 'segment/金融科技': 30, 'product/a': 70, 'product/b': 50 }, 'HK');
  assert.equal(hk.links.filter(l => l.target === 'revenue').length, 2);
  assert.ok(hk.links.every(l => !l.source.startsWith('product/')));
});

test('loss years, tax benefits, zero profit and incomplete filings produce only positive, balanced ribbons', () => {
  for (const [gross, operating, net] of [[-5,-15,-20],[10,-2,3],[-5,3,0],[0,0,-4]]) {
    const g = flowFor({ revenue: 100, gross_profit: gross, operating_profit: operating, net_income: net,
      selling_expense: 4, research_expense: 6, income_tax: -3 });
    if (net < 0) assert.ok(g.nodes.some(n => n.id === 'net_income' && n.amount < 0 && n.tone === 'cost'));
    assert.ok(g.nodes.some(n => n.id === 'income_tax' && n.tone === 'gain'));
  }
  assert.deepEqual(flowFor({ revenue: 100, operating_cash_flow: 200 }).links, []);
  assert.deepEqual(flowFor({ operating_profit: 35 }).links, []);
  assert.ok(flowFor({ revenue: 0, cost_of_revenue: 4, operating_profit: -7, net_income: -9 }).links.length > 0);
  assert.ok(!flowFor({ revenue: 100, operating_profit: 35 }).nodes.some(n => n.id === 'gross_profit'));
});
const period = (year, profit, gross) => ({
  filing, currency: 'CNY', basis: 'annual', end_date: year + '-12-31',
  facts: { operating_profit: fact(profit), gross_profit: fact(gross) },
});

test('only accepts reported financial values with matching filing provenance', () => {
  assert.equal(parseFilings({ items: [filing] })[0].id, filing.id);
  assert.throws(() => parseFilings({ items: [{ ...filing, source_url: 'javascript:alert(1)' }] }));
  const item = period('2025','241562000000','422593000000');
  const source = { filing_id: filing.id, warnings: [], periods: [item] };
  assert.equal(parseAnalysis(source, filing).periods[0].facts.gross_profit.value, '422593000000');
  assert.equal(sourceLink(filing, item.facts.gross_profit), filing.source_url + '#page=8');
  assert.throws(() => parseAnalysis({ ...source, filing_id: 'other' }, filing));
  assert.throws(() => parseAnalysis({ ...source, periods: [{ ...item, facts: { revenue: fact(null) } }] }, filing));
});

test('groups restated columns by period basis and currency; missing values stay absent', () => {
  const current = period('2025', '241562000000','422593000000');
  const older = { ...current, filing: { ...filing, filing_date: '2026-03-18' } };
  const groups = groupPeriods([older, { ...current, basis: 'quarter' }, { ...older, currency: 'USD' }, current]);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups[0], [current]);
  assert.equal(groups[0][0].facts.operating_cash_flow, undefined);
});

test('waterfall uses signed changes plus disclosed residual and comparable prior year', () => {
  // Tencent FY2025 annual report, management discussion, consolidated operating profits (RMB).
  const left = period('2024','208099000000','349246000000');
  const right = period('2025','241562000000','422593000000');
  left.facts.selling_expense = fact('36388000000');
  right.facts.selling_expense = fact('41727000000');
  const bridge = profitBridge([left, right]);
  assert.equal(bridge[1].to - bridge[1].from, 73347000000);
  assert.equal(bridge[2].to - bridge[2].from, -5339000000);
  assert.match(bridge[3].label, /差额/);
  assert.equal(bridge[3].to, Number(right.facts.operating_profit.value));
  assert.deepEqual(profitBridge([{ ...left, basis: 'half' }, right]), []);
  assert.deepEqual(profitBridge([{ ...left, currency: 'USD' }, right]), []);
  assert.deepEqual(profitBridge([{ ...left, end_date: '2023-12-31' }, right]), []);
  assert.deepEqual(profitBridge([right]), []);
});

test('DuPont uses matching average balance and income attributions with positive bases', () => {
  const prior = period('2024', '5', '10'), current = period('2025', '6', '12');
  prior.facts.assets = fact('110'); current.facts.assets = fact('130');
  current.facts.revenue = fact('100'); current.facts.net_income_parent = fact('10');
  current.facts.equity_parent = fact('30');
  assert.equal(dupont(current, [prior, current]), undefined);
  prior.facts.equity_parent = fact('20');
  const result = dupont(current, [prior, current]);
  assert.equal(result.parent, true);
  assert.equal(result.roe, 40);
  assert.ok(Math.abs(result.margin * result.turnover * result.leverage - result.roe) < 1e-10);
  prior.facts.equity_parent = fact('-32');
  assert.equal(dupont(current, [prior, current]), undefined);
  assert.equal(dupont({ ...current, basis: 'quarter' }, [prior, current]), undefined);
});

test('bridge can reconcile gross change from sales and cost, with no SG&A duplication', () => {
  const prior = period('2024', '50', '60'), current = period('2025', '52', '65');
  delete prior.facts.gross_profit;
  for (const [key, oldValue, value] of [
    ['revenue',100,110], ['cost_of_revenue',40,45], ['selling_expense',5,6], ['sga_expense',7,10],
  ]) {
    prior.facts[key] = fact(String(oldValue)); current.facts[key] = fact(String(value));
  }
  let steps = profitBridge([prior, current]);
  assert.deepEqual(steps.slice(1, -1).map(s => [s.label, s.to - s.from]), [
    ['毛利变动（按收入减营业成本计算）', 5], ['销售及管理费用变动影响', -3],
  ]);
  prior.facts.administrative_expense = fact('2'); current.facts.administrative_expense = fact('4');
  steps = profitBridge([prior, current]);
  assert.deepEqual(steps.slice(1, -1).map(s => s.to - s.from), [5,-1,-2]);
  delete current.facts.cost_of_revenue;
  assert.ok(!profitBridge([prior, current]).some(s => s.label.startsWith('毛利')));
});

test('fundamental comparisons require one prior fiscal period for the same issuer and basis',()=>{
  const {priorYear,yearChange,margins}=require('../.test-build/src/features/financials/model.js');
  const prior=period('2024','10','30'), current=period('2025','12','35');
  const other={...prior,filing:{...filing,symbol:'00999'}};
  assert.equal(groupPeriods([prior,other]).length,2);
  assert.equal(priorYear(current,[prior,other]),prior);
  assert.equal(priorYear(current,[prior,{...prior,end_date:'2024-12-28'}]),undefined);
  assert.equal(priorYear(current,[{...prior,basis:'half'},{...prior,currency:'USD'}]),undefined);
  assert.equal(Math.round(yearChange(current.facts.operating_profit,prior.facts.operating_profit)),20);
  for(const base of [undefined,fact('0'),fact('-1')])assert.equal(yearChange(fact('1'),base),undefined);
  assert.equal(yearChange(fact('0'),fact('10')),-100);
  assert.deepEqual(margins(current),[]);
  current.facts.revenue=fact('100');
  assert.deepEqual(margins(current).map(r=>r.value),[35,12]);
});

test('source amount formatting preserves decimal places and integers above Number precision',()=>{
  const {groupedAmount}=require('../.test-build/src/features/financials/model.js');
  assert.equal(groupedAmount('-9007199254740993.00400'),'-9,007,199,254,740,993.00400');
  assert.equal(groupedAmount('0.00'),'0.00');
  assert.equal(groupedAmount('1e-7'),'1e-7');
});

test('disclosure range includes both endpoints newest first',()=>{
  assert.deepEqual(disclosureYears(2023,2025),['2025','2024','2023']);
  assert.deepEqual(disclosureYears(2025,2025),['2025']);
});
