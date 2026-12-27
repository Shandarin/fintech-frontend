import React, { useMemo, useState } from 'react';
import { sankey, sankeyLinkHorizontal, type SankeyNode } from 'd3-sankey';
import { Card } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { basisNames, priorYear, factName, metricNames, sourceLink, type Period } from './model';
import { incomeFlow, type FlowNode } from './incomeFlow';

type LinkValue = { value: number };
type Node = SankeyNode<FlowNode, LinkValue>;
const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const pct = (n: number) => format.format(n * 100) + '%';
function rank(n: FlowNode) {
  if (n.tone !== 'cost') return n.tone === 'gain' ? 1 : 0;
  if (n.id === 'cost_of_revenue' || n.id.startsWith('product_cost/')) return 4;
  return n.id === 'income_tax' || n.id.startsWith('residual/net_income') ? 2 : 3;
}
const margins: Record<string, string> = { gross_profit: '毛利率', operating_profit: '营业利润率', net_income: '净利率', net_income_parent: '归母净利率' };

export function IncomeSankey({ period, periods, graph, scale, unit }: { graph:ReturnType<typeof incomeFlow>; period: Period; periods: Period[]; scale:number; unit:string }) {
  const previous = useMemo(() => {
    const prior = priorYear(period,periods);
    return prior ? incomeFlow(prior).nodes : [];
  }, [period, periods]);
  const layout = useMemo(() => {
    if (!graph.links.length) return;
    const engine = sankey<FlowNode, LinkValue>().nodeId(n => n.id)
      .nodeAlign(n => !n.depth && n.sourceLinks?.length
        ? Math.min(...n.sourceLinks.map(l => (l.target as Node).depth!)) - 1 : n.depth!)
      .nodeSort((a,b) => rank(a) - rank(b) || Math.abs(b.amount) - Math.abs(a.amount))
      .nodeWidth(13).nodePadding(59);
    // Size the canvas by the busiest column so a thin ribbon can still have a readable label.
    const graphData = () => ({ nodes: graph.nodes.map(n => ({ ...n })), links: graph.links.map(l => ({ ...l })) });
    const probe = engine.size([1200, 600]).iterations(0)(graphData());
    const columns = new Map<number, number>();
    for (const n of probe.nodes) columns.set(n.x0!, (columns.get(n.x0!) ?? 0) + 1);
    const width = Math.max(920, (columns.size - 1) * 190 + 156);
    const height = Math.max(320, Math.max(...columns.values()) * 68 + 100);
    const positioned = engine.iterations(10).extent([[48, 62], [width - 74, height - 18]])(graphData());
    return { ...positioned, width, height };
  }, [graph]);
  const [table,setTable]=useState(false);
  const [pinned, setPinned] = useState('');
  const [hover, setHover] = useState('');
  if (!layout) return null;
  const revenue = Number(period.facts.revenue.value);
  const display = (n: number) => n !== 0 && Math.abs(n / scale) < 0.005
    ? n > 0 ? '<0.01' : '>−0.01' : format.format(n / scale);
  const compact=layout.nodes.every(node=>node.depth!<=1) && revenue>0;
  const maxRatio=revenue>0?Math.max(1,...layout.nodes.map(item=>Math.abs(item.amount)/revenue)):1;
  const focus = hover || pinned;
  const selectedLink = layout.links.find(l => 'link/' + l.index === focus);
  const source = selectedLink?.source as Node | undefined;
  const target = selectedLink?.target as Node | undefined;
  const detail = layout.nodes.find(n => n.id === focus) ??
    (source && target ? (source.sourceLinks!.length === 1 ? source : target) : undefined) ??
    layout.nodes.find(n => n.id === 'revenue') ?? layout.nodes[0];
  const prior = previous.find(n => n.id === detail.id && n.tone === detail.tone);
  const change = prior && prior.amount > 0 ? (detail.amount - prior.amount) / prior.amount : undefined;
  const val = selectedLink ? selectedLink.value : detail.amount;
  const nodeLabel = (n: Node) => n.label + ' ' + display(n.amount) + ' ' + unit;
  const select = (id: string) => setPinned(current => current === id ? '' : id);
  const path = sankeyLinkHorizontal<FlowNode, LinkValue>();
  const activeNodes = selectedLink ? [source!.id, target!.id] : [focus];
  return <Card className="income-sankey" title={compact?"收入构成":"利润表桑基图"} subtitle={compact?"选择科目核对金额和原件。":"带宽按同一报告期、同一币种的金额等比绘制。点击节点或流带可查看出处；标为差额的项目由相邻科目对账得出。"}
    action={<span className="sankey-period">{period.filing.symbol} · {basisNames[period.basis]} · {period.end_date}</span>}>
    <div className="sankey-caption"><span>单位 · {unit}
      {['revenue', ...Object.keys(margins)].filter(key => period.facts[key] && Number(period.facts[key].value) === 0).map(key =>
        <span key={key}> · {metricNames[key]} 0</span>)}</span>{!compact && <div className="sankey-legend">
      <span className="flow-revenue">收入</span><span className="flow-profit">利润与收益</span><span className="flow-cost">支出与亏损</span>
    </div>}</div>
    {!compact && <div className="research-view-switch" role="group" aria-label="利润表展示方式">
      <button aria-pressed={!table} className={!table?'selected':''} onClick={()=>setTable(false)}>图表</button>
      <button aria-pressed={table} className={table?'selected':''} onClick={()=>setTable(true)}>表格</button>
    </div>}
    {!compact && table && <table className="data-table"><thead><tr><th>科目</th><th className="numeric">金额 · {unit}</th></tr></thead>
      <tbody>{layout.nodes.map(n=><tr key={n.id}><td><button className="text-link" onClick={()=>select(n.id)}>{n.label}</button></td><td className="numeric">{display(n.amount)}</td></tr>)}</tbody></table>}
    {!compact && !table && <div className="sankey-scroll" tabIndex={0} role="region" aria-label="利润表桑基图，可横向滚动" onKeyDown={e => {
      if (e.key === 'Escape') { setPinned(''); setHover(''); }
    }}>
      <svg viewBox={`0 0 ${layout.width} ${layout.height}`} style={{ minWidth: layout.width * 0.86 }}
        role="group" aria-label={period.filing.symbol + ' 利润表金额流向'} onPointerLeave={() => setHover('')}>
        {layout.links.map(l => {
          const s = l.source as Node, t = l.target as Node, id = 'link/' + l.index;
          const tone = t.tone === 'revenue' ? s.tone : t.tone;
          const dim = focus && !(selectedLink ? focus === id : [s.id,t.id].includes(focus));
          const d = path(l)!;
          const title = s.label + ' → ' + t.label + ' · ' + display(l.value) + ' ' + unit;
          return <g key={id} className={'sankey-link flow-' + tone + (dim ? ' is-dim' : '')}
            onPointerEnter={() => setHover(id)} onClick={() => select(id)}>
            <path d={d} fill="none" stroke="currentColor" strokeWidth={l.width}/>
            <path d={d} fill="none" stroke="transparent" strokeWidth={Math.max(8, l.width!)}><title>{title}</title></path>
          </g>;
        })}
        {layout.nodes.map(n => {
          const first = n.x0! < 50, last = n.x1! > layout.width - 76;
          const x = first ? n.x0! : last ? n.x1! : (n.x0! + n.x1!) / 2;
          const active = activeNodes.includes(n.id);
          const baseline = previous.find(p => p.id === n.id && p.tone === n.tone);
          const yoy = baseline && baseline.amount > 0 ? (n.amount - baseline.amount) / baseline.amount : undefined;
          const context = margins[n.id] && revenue > 0 ? margins[n.id] + ' ' + pct(n.amount / revenue)
            : n.tone === 'revenue' && !n.id.startsWith('pool/') && yoy !== undefined ? '同比 ' + (yoy > 0 ? '+' : '') + pct(yoy) : '';
          return <g key={n.id} className={'sankey-node flow-' + n.tone + (active ? ' is-active' : '')}
            role="button" aria-label={nodeLabel(n)} aria-pressed={pinned === n.id} tabIndex={0}
            onFocus={() => setHover(n.id)} onBlur={() => setHover('')} onPointerEnter={() => setHover(n.id)}
            onClick={() => select(n.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(n.id); } }}>
            <title>{nodeLabel(n)}</title>
            <rect x={n.x0! - 5} y={n.y0! - 37} width={23} height={Math.max(44, n.y1! - n.y0! + 39)} fill="transparent"/>
            <rect x={n.x0} y={n.y0} width={13} height={Math.max(0.8, n.y1! - n.y0!)} fill="currentColor" rx={1}/>
            <text x={x} y={n.y0! - (context ? 40 : 25)} textAnchor={first ? 'start' : last ? 'end' : 'middle'}>
              <tspan className="sankey-label">{n.label.length > 15 ? n.label.slice(0, 14) + '…' : n.label}</tspan>
              <tspan className="sankey-value" x={x} dy={17}>{display(n.amount)}</tspan>
              {context && <tspan className="sankey-ratio" x={x} dy={15}>{context}</tspan>}
            </text>
          </g>;
        })}
      </svg>
    </div>}
    <div hidden={!compact && table} className="flow-values" aria-label="利润表金额与营收占比">
      {layout.nodes.map(n=><button key={n.id} type="button" onClick={()=>select(n.id)}
        aria-pressed={detail.id===n.id && !selectedLink} title={n.note}>
        <span>{n.label}</span>
        {revenue<=0 && <span/>}
        {revenue>0 && <meter aria-label={n.label+'占营收绝对比例'} min={0} max={maxRatio} value={Math.abs(n.amount)/revenue}/>}
        <b>{display(n.amount)}</b><span>{revenue>0 ? pct(n.amount/revenue):'—'}</span>
      </button>)}
    </div>
    <div className="sankey-detail" aria-live="polite" aria-atomic="true">
      <div><strong>{source && target ? source.label + ' → ' + target.label : detail.label}</strong>
        <b>{display(val)} {unit}</b>{revenue > 0 && <span>占营收 {pct(val / revenue)}</span>}
        {!selectedLink && change !== undefined && <span>同比 {change > 0 ? '+' : ''}{pct(change)}</span>}</div>
      <p>{detail.note} {detail.keys.map(key => <a key={key} href={sourceLink(period.filing, period.facts[key])} target="_blank" rel="noopener noreferrer">
        {factName(key, period.facts[key])}<Icon name="external" size={11}/></a>)}</p>
    </div>
  </Card>;
}
