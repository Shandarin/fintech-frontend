import React, { useCallback, useEffect, useRef, useState } from 'react';
import Highcharts from 'highcharts/highstock.js';
import { FinancialBreakdown } from './FinancialBreakdown';
import { IncomeSankey } from './IncomeSankey';
import { SavedViews } from '../../components/SavedViews';
import { Input } from '../../components/ui/input';
import { Button, Card, Field } from '../../components/ui';
import { NativeSelect } from '../../components/ui/native-select';
import { Table } from '../../components/ui/table';
import { Icon } from '../../components/Icon';
import { CHART_COLORS } from '../../styles/palette';
import { basisNames, factName, groupPeriods, metricNames, profitBridge, sourceLink, type Period } from './model';

const revenueSeries = ['revenue', 'gross_profit', 'operating_profit'];
const cashSeries = ['net_income', 'operating_cash_flow'];
const parentCashSeries = ['net_income_parent', 'operating_cash_flow'];
const mixedCashSeries = ['net_income', 'net_income_parent', 'operating_cash_flow'];
const amount = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 });
const millions = 1_000_000;

export function FinancialCharts({ periods }: { periods: Period[] }) {
  const groups = groupPeriods(periods);
  const keyOf = (period: Period) => period.basis + '/' + period.currency;
  const [choice, setChoice] = useState('');
  const active = groups.find(group => keyOf(group[0]) === choice) ?? groups[0];
  if (!active) return null;
  return <div className="financials-analysis">
    <ComparablePeriods key={keyOf(active[0])} periods={active} basisControl={<Field label="报告口径">
      <NativeSelect value={keyOf(active[0])} onChange={e => setChoice(e.target.value)}>{groups.map(group => <option key={keyOf(group[0])}
        value={keyOf(group[0])}>{basisNames[group[0].basis]} · {group[0].currency}</option>)}</NativeSelect>
    </Field>}/>
  </div>;
}

function TrendBars({ periods, metric }: { periods:Period[]; metric:string }) {
  const values=periods.map(p=>p.facts[metric]?Number(p.facts[metric].value):null);
  const scale=Math.max(1,...values.map(n=>Math.abs(n??0)));
  return <svg width="65" height="24" viewBox={`0 0 ${values.length*6} 24`} role="img" aria-label="报告期趋势">
    {values.map((v,i)=>v==null?null:<rect key={periods[i].end_date} x={i*6} y={v>0?12-11*v/scale:12} width="4"
      height={Math.max(1,11*Math.abs(v)/scale)} fill="currentColor"><title>{periods[i].end_date+' · '+periods[i].facts[metric].value}</title></rect>)}</svg>;
}

function ComparablePeriods({ periods, basisControl }: { periods: Period[]; basisControl: React.ReactNode }) {
  const [picked, setPicked] = useState({ day: '', metric: '' });
  const pick = useCallback((day: string, metric: string) => setPicked({ day, metric }), []);
  const selected = periods.find(p => p.end_date === picked.day) ?? periods[periods.length - 1];
  const [keys, setKeys] = useState<string[]>(['revenue', 'operating_profit', 'operating_cash_flow']);
  const [query, setQuery] = useState('');
  const [trend, setTrend] = useState('');
  const labels = new Map(periods.flatMap(p => Object.entries(p.facts).map(([key,f]) => [key,factName(key,f)] as const)));
  const unit = '百万 ' + selected.currency;
  const hasGroupIncome = periods.some(p => p.facts.net_income);
  const parentOnly = periods.some(p => !p.facts.net_income && p.facts.net_income_parent);
  const cashMetrics = hasGroupIncome ? (parentOnly ? mixedCashSeries : cashSeries) : parentCashSeries;
  const headlineMetrics = ['revenue', 'operating_profit', selected.facts.net_income ? 'net_income' : 'net_income_parent', 'operating_cash_flow']
    .filter(key => selected.facts[key]);
  return <>
    <header className="financials-analysis-head">
      <div><h2>财务表现</h2><span className="filings-meta">{selected.filing.symbol} · {periods.length} 个报告期</span></div>
      <div className="financials-period-controls">{basisControl}<Field label="报告期末">
        <NativeSelect value={selected.end_date} onChange={e => pick(e.target.value, '')}>{periods.map(period =>
          <option key={period.end_date}>{period.end_date}</option>)}</NativeSelect>
      </Field></div>
    </header>
    {headlineMetrics.length > 0 && <div className="filings-metrics" aria-label="所选报告期关键指标">{headlineMetrics.map(key => {
      const fact = selected.facts[key];
      return <a key={key} href={sourceLink(selected.filing, fact)} target="_blank" rel="noopener noreferrer"
        title={metricNames[key] + ' · ' + fact.value + ' ' + selected.currency + ' · 查看原件'}>
        <span>{metricNames[key]}<Icon name="external" size={12}/></span>
        <strong>{amount.format(Number(fact.value) / millions)}</strong><small>{unit}</small>
      </a>;
    })}</div>}
    <Card title="我的重点指标">
      <SavedViews title="财报模板" storageKey="fintech.filing.views" value={keys} load={setKeys}
        valid={v => Array.isArray(v) && v.every(k => typeof k === 'string')}/>
      <Input aria-label="搜索财报指标" placeholder="搜索财报指标" value={query} onChange={e => setQuery(e.target.value)}/>
      <NativeSelect aria-label="添加指标" value="" onChange={e => { if(e.target.value) setKeys([...keys,e.target.value]); }}>
        <option value="">添加指标</option>{Array.from(labels).filter(([k,v]) => !keys.includes(k) && (k+v).toLowerCase().includes(query.toLowerCase())).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>
      <div className="table-scroll"><Table className="data-table highlight-table"><thead><tr><th>科目（{selected.currency}）</th>{periods.map(p => <th key={p.end_date}>{p.end_date}</th>)}</tr></thead>
      <tbody>{keys.map((k,i) => <tr key={k}><th><Button variant="ghost" onClick={() => setTrend(k)}><TrendBars periods={periods} metric={k}/>{labels.get(k) || metricNames[k] || k}</Button>
        <Button disabled={!i} aria-label={'上移 '+k} onClick={() => { const next=[...keys]; [next[i-1],next[i]]=[next[i],next[i-1]]; setKeys(next); }}>↑</Button>
        <Button aria-label={'移除 '+k} onClick={() => setKeys(keys.filter(key=>key!==k))}>×</Button></th>
        {periods.map(p => <td key={p.end_date}>{p.facts[k]?.value ?? '—'}</td>)}</tr>)}</tbody></Table></div>
      {trend && keys.includes(trend) && <MetricChart periods={periods} metrics={[trend]} title={labels.get(trend) || trend} type="line" unit={unit} pick={pick} selected={selected} metric={trend}/>}
    </Card>
    <IncomeSankey key={selected.filing.id + selected.end_date} period={selected} periods={periods}/>
    <div className="financials-chart-grid">
      <MetricChart periods={periods} metrics={revenueSeries} title="经营趋势" type="line" unit={unit} pick={pick}
        selected={selected} metric={picked.metric}/>
      <MetricChart periods={periods} metrics={cashMetrics} title="净利润与经营现金流" type="column" unit={unit} pick={pick}
        selected={selected} metric={picked.metric}/>
    </div>
    <ProfitBridge periods={periods.filter(p => p.end_date <= selected.end_date)} unit={unit}/>
    <FinancialBreakdown selected={selected} periods={periods}/>
    <Card title="科目与出处" action={<span className="filings-meta">{selected.end_date} · {Object.keys(selected.facts).length} 项</span>}>
      <div className="filings-source"><Icon name="file" size={15}/><a href={selected.filing.source_url} target="_blank" rel="noopener noreferrer">{selected.filing.title}</a>
        <span>披露于 <time dateTime={selected.filing.filing_date}>{selected.filing.filing_date}</time></span></div>
      <div className="table-scroll"><Table className="data-table filings-facts-table"><thead><tr>
        <th>科目</th><th>原文标签</th><th className="numeric">金额（{selected.currency}）</th><th>原件位置</th>
      </tr></thead><tbody>{Object.entries(selected.facts).map(([key, fact]) =>
        <tr key={key} className={key === picked.metric ? 'selected-row' : undefined}><td>{factName(key, fact)}</td><td>{fact.label}</td>
          <td className="numeric">{fact.value}</td><td><a href={sourceLink(selected.filing, fact)} target="_blank"
            rel="noopener noreferrer">{fact.ocr ? 'OCR · ' : ''}{fact.page ? 'PDF 第 ' + fact.page + ' 页' : fact.anchor ? '查看标签' : '打开原件'}</a></td></tr>
      )}</tbody></Table></div>
    </Card>
  </>;
}

function MetricChart({ periods, metrics, title, type, unit, pick, selected, metric }: {
  periods: Period[]; metrics: string[]; title: string; type: 'line' | 'column'; unit: string;
  pick: (day: string, metric: string) => void; selected: Period; metric: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const keys = metrics.filter(key => periods.some(p => p.facts[key]));
  useEffect(() => {
    if (!host.current) return;
    const available = metrics.filter(key => periods.some(p => p.facts[key]));
    const chart = Highcharts.chart(host.current, {
      chart: { height: 243, spacing: [8, 15, 10, 8], backgroundColor: 'transparent', animation: false,
        style: { fontFamily: 'inherit' } },
      credits: { enabled: false }, accessibility: { enabled: false }, title: { text: undefined },
      xAxis: { categories: periods.map(p => p.end_date), tickLength: 0, crosshair: true, labels: { style: { fontSize: '10px' } } },
      yAxis: { title: { text: undefined }, gridLineColor: 'var(--border)', gridLineDashStyle: 'ShortDot',
        labels: { formatter() { return amount.format(Number(this.value)); } } },
      legend: { enabled: true, align: 'left', verticalAlign: 'top', itemStyle: { fontSize: '11px', fontWeight: 'normal' } },
      tooltip: { shared: true, valueSuffix: ' ' + unit },
      plotOptions: { series: { animation: false, cursor: 'pointer', point: { events: {
        click() { pick(periods[this.x].end_date, this.series.options.id!); },
      } } }, column: { borderWidth: 0, maxPointWidth: 39 }, line: { lineWidth: 2, marker: { enabled: true, radius: 3 } } },
      series: available.map((key, index) => ({
        id: key, type, name: metricNames[key], color: CHART_COLORS[index],
        data: periods.map(p => p.facts[key] ? Number(p.facts[key].value) / millions : null),
      })),
    });
    return () => chart.destroy();
  }, [periods, metrics, type, unit, pick]);
  if (!keys.length) return null;
  const fact = metrics.includes(metric) && selected.facts[metric];
  return <Card title={title} className="financials-chart" action={<span className="filings-meta">{unit}</span>}
    subtitle="点击图中数据点，可以切换报告期并查看该科目的原件。">
    <div ref={host} role="img" aria-label={title + '，单位' + unit + '。各期原值见科目与出处。'}/>
    {fact && <div className="filings-chart-point" role="status"><span>{selected.end_date} · {metricNames[metric]}</span>
      <a href={sourceLink(selected.filing, fact)} target="_blank" rel="noopener noreferrer">查看原件<Icon name="external" size={12}/></a>
    </div>}
  </Card>;
}

function ProfitBridge({ periods, unit }: { periods: Period[]; unit: string }) {
  const steps = profitBridge(periods);
  if (!steps.length) return null;
  const min = Math.min(0, ...steps.flatMap(step => [step.from, step.to]));
  const max = Math.max(0, ...steps.flatMap(step => [step.from, step.to]));
  const span = max - min || 1;
  const position = (n: number) => ((n - min) / span * 100) + '%';
  return <Card title="营业利润同比变动" action={<span className="filings-meta">{unit}</span>}
    subtitle="从上年同期营业利润开始逐项累加，费用增加会减少利润。其他营业项目为期末利润与已列项目之间的差额。">
    <div className="filings-bridge">{steps.map(step => {
      const value = step.to - step.from;
      return <div className="filings-bridge-row" key={step.label}>
        <span>{step.label}</span><div className="filings-bridge-track" aria-hidden="true">
          <i className="filings-bridge-zero" style={{ left: position(0) }}/>
          <i className={'filings-bridge-bar ' + (step.total ? 'total' : value >= 0 ? 'gain' : 'loss')}
            style={{ left: position(Math.min(step.from, step.to)), width: Math.abs(value) / span * 100 + '%' }}/>
        </div><strong>{!step.total && value > 0 ? '+' : ''}{amount.format(value / millions)}</strong>
      </div>;
    })}</div>
  </Card>;
}
