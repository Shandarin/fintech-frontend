import { metricNames, type Period } from './model';

export type FlowTone = 'revenue' | 'profit' | 'cost' | 'gain';
export type FlowNode = { id: string; label: string; amount: number; tone: FlowTone; keys: string[]; note: string };
export type FlowLink = { source: string; target: string; value: number };
export type IncomeFlow = { nodes: FlowNode[]; links: FlowLink[] };

const product = 'product/us-gaap:ProductMember';
const service = 'product/us-gaap:ServiceMember';
const appleProducts: Record<string, string> = {
  'aapl:IPhoneMember': 'iPhone', 'aapl:MacMember': 'Mac', 'aapl:IPadMember': 'iPad',
  'aapl:WearablesHomeandAccessoriesMember': '可穿戴、家居和配件',
};
const aliases: Record<string, string> = {
  ...appleProducts, 'us-gaap:ProductMember': '产品', 'us-gaap:ServiceMember': '服务',
};
const sum = (nodes: FlowNode[]) => nodes.reduce((total, node) => total + node.amount, 0);
// Ignore only floating-point addition noise, never an unexplained reporting difference.
const tolerance = (scale: number) => Math.max(1, Math.abs(scale)) * Number.EPSILON * 32;

export function incomeFlow(period: Period): IncomeFlow {
  const { facts } = period;
  const nodes = new Map<string, FlowNode>();
  const links: FlowLink[] = [];
  function derived(id: string, label: string, amount: number, tone: FlowTone, parts: FlowNode[], note: string): FlowNode {
    return { id, label, amount, tone, keys: [...new Set(parts.flatMap(node => node.keys))], note };
  }
  function reported(id: string, tone: FlowTone): FlowNode | undefined {
    const fact = facts[id];
    if (!fact || !Number.isFinite(Number(fact.value))) return;
    const member = id.substring(id.indexOf('/') + 1);
    const label = metricNames[id] ?? aliases[member] ?? fact.label;
    return { id, label, amount: Number(fact.value), tone, keys: [id], note: '原件披露 · ' + fact.label };
  }
  function link(source: FlowNode, target: FlowNode, amount: number) {
    if (!(amount > 0) || !Number.isFinite(amount)) return;
    nodes.set(source.id, source); nodes.set(target.id, target);
    links.push({ source: source.id, target: target.id, value: amount });
  }
  function entries(prefix: string, tone: FlowTone) {
    return Object.keys(facts).filter(key => key.startsWith(prefix)).map(key => reported(key, tone)!)
      .filter(Boolean).sort((a, b) => b.amount - a.amount);
  }
  const revenue = reported('revenue', 'revenue');
  if (!revenue) return { nodes: [], links: [] };
  if (revenue.amount < 0) revenue.tone = 'cost';
  const exact = (items: FlowNode[], total: number) => items.length > 0 && items.every(n => n.amount >= 0)
    && Math.abs(sum(items) - total) <= tolerance(total);

  // Product totals and product families can coexist on one XBRL axis. Never add both levels.
  const products = entries('product/', 'revenue');
  const categories = products.filter(n => n.id === product || n.id === service);
  const segments = entries('segment/', 'revenue');
  let sources: FlowNode[] = [];
  if (exact(categories, revenue.amount)) {
    sources = categories;
    const parent = categories.find(n => n.id === product);
    const children = products.filter(n => Object.hasOwn(appleProducts, n.id.slice('product/'.length)));
    if (parent && exact(children, parent.amount)) children.forEach(n => link(n, parent, n.amount));
  } else if (exact(segments, revenue.amount)) sources = segments;
  else if (!categories.length && exact(products, revenue.amount)) sources = products;
  else if (period.filing.market === 'CN' && products.length && products.every(n => n.amount >= 0) && sum(products) < revenue.amount) {
    sources = [...products, derived('unallocated_revenue', '其余收入（差额）', revenue.amount - sum(products),
      'revenue', [revenue, ...products], '营业收入减去已列产品收入。')];
  }
  sources.forEach(n => link(n, revenue, n.amount));

  let cost = reported('cost_of_revenue', 'cost');
  let gross = reported('gross_profit', 'profit');
  if (!gross && cost) gross = derived('gross_profit', '毛利', revenue.amount - cost.amount, 'profit',
    [revenue, cost], '营业收入减去营业成本。');
  if (!cost && gross) cost = derived('cost_of_revenue', '营业成本', revenue.amount - gross.amount, 'cost',
    [revenue, gross], '营业收入减去毛利。');
  const operating = reported('operating_profit', 'profit');
  const net = reported('net_income', 'profit') ?? reported('net_income_parent', 'profit');
  for (const checkpoint of [gross, operating, net]) {
    if (checkpoint && checkpoint.amount < 0) {
      checkpoint.tone = 'cost';
      checkpoint.label = ({ gross_profit: '毛亏损', operating_profit: '营业亏损', net_income: '净亏损（合并）', net_income_parent: '归母净亏损' })[checkpoint.id] ?? checkpoint.label;
      checkpoint.note += '；亏损以缺口流入上一环节，带宽表示绝对值。';
    }
  }

  // Signed reconciliation: losses and gains may fund a stage, while positive profits carry forward.
  // If both sides have several items, use a junction instead of assigning individual costs to sources.
  function stage(from: FlowNode, to: FlowNode, expenses: FlowNode[], other: string) {
    const incoming: FlowNode[] = [], outgoing: FlowNode[] = [];
    if (from.amount !== 0) (from.amount > 0 ? incoming : outgoing).push(from);
    if (to.amount !== 0) (to.amount < 0 ? incoming : outgoing).push(to);
    for (const n of expenses) {
      if (n.amount !== 0) (n.amount < 0 ? incoming : outgoing).push(n);
    }
    const diff = from.amount - to.amount - sum(expenses);
    if (Math.abs(diff) > tolerance(Math.max(Math.abs(from.amount), Math.abs(to.amount), ...expenses.map(n => Math.abs(n.amount))))) {
      const item = derived('residual/' + to.id, other + (diff > 0 ? '净支出' : '净收益') + '（差额）', Math.abs(diff),
        diff > 0 ? 'cost' : 'gain', [from, to, ...expenses], from.label + '减去' + to.label + '及本环节已列支出后的差额。'
        + (to.id === 'net_income_parent' ? '使用归母净利润时，差额也包含归属口径的影响。' : ''));
      (diff > 0 ? outgoing : incoming).push(item);
    }
    if (!incoming.length || !outgoing.length) return;
    if (incoming.length === 1) outgoing.forEach(n => link(incoming[0], n, Math.abs(n.amount)));
    else if (outgoing.length === 1) incoming.forEach(n => link(n, outgoing[0], Math.abs(n.amount)));
    else {
      const total = incoming.reduce((value, n) => value + Math.abs(n.amount), 0);
      const junction = derived('pool/' + to.id, '本环节合计', total, 'revenue', [...incoming, ...outgoing], '流入本环节的金额合计。');
      incoming.forEach(n => link(n, junction, Math.abs(n.amount)));
      outgoing.forEach(n => link(junction, n, Math.abs(n.amount)));
    }
  }

  if (gross && cost) {
    stage(revenue, gross, [cost], '毛利调节');
    const costItems = entries('product_cost/', 'cost');
    const totals = costItems.filter(n => n.id.endsWith('/us-gaap:ProductMember') || n.id.endsWith('/us-gaap:ServiceMember'));
    const items = totals.length ? totals : costItems;
    if (cost.amount > 0 && exact(items, cost.amount)) items.forEach(n => {
      n.label += '成本'; link(cost!, n, n.amount);
    });
  }
  if (operating) {
    const combined = reported('sga_expense', 'cost');
    const fees = (combined ? [combined] : [reported('selling_expense', 'cost'), reported('administrative_expense', 'cost')])
      .concat(reported('research_expense', 'cost')).filter((n): n is FlowNode => !!n && n.amount !== 0);
    let expenses = fees;
    if (fees.length > 1 && fees.every(n => n.amount > 0)) {
      const group = derived('fees', '已列营业费用', sum(fees), 'cost', fees, fees.map(n => n.label).join(' + '));
      fees.forEach(n => link(group, n, n.amount));
      expenses = [group];
    }
    stage(gross ?? revenue, operating, expenses, gross ? '其他营业项目' : '其余营业项目');
  }
  if (net) {
    const tax = reported('income_tax', 'cost');
    if (tax && tax.amount < 0) { tax.label = '所得税费用（抵减）'; tax.tone = 'gain'; }
    const other = !operating ? (gross ? '费用及其他' : '成本费用及其他') : tax ? '其他' : '税项及其他';
    stage(operating ?? gross ?? revenue, net, tax ? [tax] : [], other);
  }
  return { nodes: [...nodes.values()], links };
}
