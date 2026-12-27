import React, { useCallback, useEffect, useRef, useState } from 'react';
import Highcharts from 'highcharts/highstock.js';
import { FinancialBreakdown } from './FinancialBreakdown';
import { incomeFlow } from './incomeFlow';
import { IncomeSankey } from './IncomeSankey';
import { SavedViews } from '../../components/SavedViews';
import { Input } from '../../components/ui/input';
import { downloadCsv } from '../../lib/files';
import { Button, Card, Field, Tabs } from '../../components/ui';
import { NativeSelect } from '../../components/ui/native-select';
import { Table } from '../../components/ui/table';
import { Icon } from '../../components/Icon';
import { CHART_COLORS } from '../../styles/palette';
import { groupedAmount, basisNames, factName, groupPeriods, metricNames, margins, yearChange, priorYear, statementGroups, profitBridge, sourceLink, type Period } from './model';

const revenueSeries = ['revenue', 'gross_profit', 'operating_profit'];
const cashSeries = ['net_income', 'operating_cash_flow'];
const parentCashSeries = ['net_income_parent', 'operating_cash_flow'];
const mixedCashSeries = ['net_income', 'net_income_parent', 'operating_cash_flow'];
const amount = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 });
const units = new Map([[1,'原币'],[1e4,'万'],[1e6,'百万'],[1e8,'亿']]);
const signed = (n:number) => (n>0?'+':'') + n.toFixed(2);
function displayAmount(raw:string,scale:number) {
  if(scale===1)return groupedAmount(raw);
  const value=Number(raw)/scale;
  if(value!==0 && Math.abs(value)<0.0005)return value>0?'<0.001':'>−0.001';
  return amount.format(value);
}

export function FinancialCharts({ periods }: { periods: Period[] }) {
  const groups = groupPeriods(periods.filter(p=>Object.keys(p.facts).length));
  const keyOf = (period: Period) => [period.filing.market,period.filing.symbol,period.basis,period.currency].join('/');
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
  const [editing,setEditing]=useState(false);
  const [query, setQuery] = useState('');
  const [trend, setTrend] = useState('');
  const labels = new Map(periods.flatMap(p => Object.entries(p.facts).map(([key,f]) => [key,factName(key,f)] as const)));
  const statementRefs=useRef(new Map<string,HTMLElement>());
  const [section,setSection]=useState('overview');
  const [scale,setScale]=useState(1e6);
  const rawUnit=selected.currency==='CNY'?'元 · CNY':selected.currency;
  const unit = units.get(scale) + ' ' + selected.currency;
  const previous = priorYear(selected,periods);
  const ratios = margins(selected);
  const priorRatios = previous ? margins(previous) : [];
  const statements = statementGroups.map(group=>({...group,keys:group.keys.filter(k=>labels.has(k))})).filter(group=>group.keys.length);
  const flow=React.useMemo(()=>incomeFlow(selected),[selected]);
  const bridge=profitBridge(periods.filter(p=>p.end_date<=selected.end_date));
  const columns=periods.slice().reverse().map(period=>({period,prior:priorYear(period,periods)}));
  const views = [
    {id:'overview',label:'财务概览'},
    ...(statements.length ? [{id:'statements',label:'三大报表'}] : []),
    ...(flow.links.length || bridge.length ? [{id:'visual',label:'财务可视化'}] : []),
    {id:'compare',label:'历史对比'},
    {id:'sources',label:'科目与出处'}
  ];
  const view = views.some(v=>v.id===section)?section:'overview';
  function exportFacts(){
    const {market,symbol}=selected.filing;
    downloadCsv([market,symbol,basisNames[selected.basis],selected.currency].join('-')+'.csv',
      ['市场','证券代码','报告期末','口径','币种','科目 ID','科目','原文标签','原始金额','披露日期','原件 ID','原件链接','识别方式'],
      periods.flatMap(p=>Object.entries(p.facts).map(([key,f])=>[market,symbol,p.end_date,basisNames[p.basis],p.currency,key,factName(key,f),f.label,f.value,p.filing.filing_date,p.filing.id,sourceLink(p.filing,f),f.ocr?'OCR':'原文'])));
  }

  const hasGroupIncome = periods.some(p => p.facts.net_income);
  const parentOnly = periods.some(p => !p.facts.net_income && p.facts.net_income_parent);
  const cashMetrics = hasGroupIncome ? (parentOnly ? mixedCashSeries : cashSeries) : parentCashSeries;
  const headlineMetrics = ['revenue', 'operating_profit', selected.facts.net_income ? 'net_income' : 'net_income_parent', 'operating_cash_flow']
    .filter(key => selected.facts[key]);
  if(!headlineMetrics.length)headlineMetrics.push(...Object.keys(selected.facts).slice(0,4));
  const ordered = [selected,...periods.filter(p=>p.end_date<selected.end_date).reverse(),...periods.filter(p=>p.end_date>selected.end_date).reverse()];
  const comparisonKeys=keys.filter(key=>labels.has(key));
  return <>
    <header className="financials-analysis-head">
      <div className="financials-period-controls">
      <div className="filing-scope">{basisControl}<Field label="报告期末">
        <NativeSelect value={selected.end_date} onChange={e => pick(e.target.value, '')}>{periods.map(period =>
          <option key={period.end_date}>{period.end_date}</option>)}</NativeSelect>
      </Field>
      <Field label="金额单位"><NativeSelect className="filing-unit" disabled={view==='sources'} value={view==='sources'?'raw':scale} onChange={e=>setScale(Number(e.target.value))}>
        {view==='sources' && <option value="raw">原值</option>}
        {Array.from(units,([value,label])=><option key={value} value={value}>{label}</option>)}
      </NativeSelect></Field>
      </div>
      <span className="filings-meta">{periods.length} 个报告期 · 单位 {view==='sources'?rawUnit:unit}</span>
      <Button icon="download" onClick={exportFacts}>导出原值</Button>
      </div>
    </header>
    <Tabs local items={views} value={view} onChange={setSection}/>
    {view==='overview' && <>
      {(headlineMetrics.length>0 || ratios.length>0) && <div className="filings-metrics" aria-label="所选报告期关键指标">{headlineMetrics.map(key=>{
        const fact=selected.facts[key];
        const change=yearChange(fact,previous?.facts[key]);
        return <a key={key} href={sourceLink(selected.filing,fact)} target="_blank" rel="noopener noreferrer"
          title={fact.label+' · '+fact.value+' '+selected.currency+' · 查看原件'}>
          <span>{factName(key,fact)}<Icon name="external" size={12}/></span>
          <strong>{displayAmount(fact.value,scale)}</strong>
          {fact.ocr && <small>OCR</small>}
          {change!==undefined && <small className={change>0?'positive':change<0?'negative':''}>同比 {signed(change)}%</small>}
        </a>;
      })}
      {ratios.map(r=>{
        const prior=priorRatios.find(p=>p.key===r.key);
        return <div key={r.key}><span>{r.label}</span><strong>{r.value.toFixed(2)}%</strong>
          {prior && <small>同比 {signed(r.value-prior.value)} 个百分点</small>}</div>;
      })}</div>}
      <div className="financials-chart-grid">
        <MetricChart periods={periods} metrics={revenueSeries} title="经营趋势" type="line" unit={unit} scale={scale} pick={pick}
          selected={selected} metric={picked.metric}/>
        <MetricChart periods={periods} metrics={cashMetrics} title="净利润与经营现金流" type="column" unit={unit} scale={scale} pick={pick}
          selected={selected} metric={picked.metric}/>
      </div>
      <FinancialBreakdown selected={selected} periods={periods} scale={scale} unit={unit}/>
    </>}
    {view==='visual' && <>
      <IncomeSankey key={selected.filing.id + selected.end_date} period={selected} periods={periods} graph={flow} unit={unit} scale={scale}/>
      <ProfitBridge steps={bridge} unit={unit} scale={scale}/>
    </>}
    {view==='statements' && <>
      <nav className="comparison-tools" aria-label="报表定位"><small>跳至</small>{statements.map(group=>
        <Button key={group.title} onClick={()=>{const section=statementRefs.current.get(group.title);section?.focus({preventScroll:true});section?.scrollIntoView({block:'start'});}}>{group.title}</Button>)}</nav>
      <div className="filings-meta">本次仅展示已提取的科目，空缺以 — 表示。同比仅在上年同期基数为正时显示。</div>
      {statements.map(group=><section className="statement-section" key={group.title} tabIndex={-1}
        ref={node=>{if(node)statementRefs.current.set(group.title,node);else statementRefs.current.delete(group.title);}}>
      <Card title={group.title} action={<span className="filings-meta">{unit}</span>}>
        {group.keys.includes(trend) && <MetricChart periods={periods} metrics={[trend]} title={labels.get(trend)!} type="line" unit={unit} scale={scale} pick={pick} selected={selected} metric={trend}/>}
        <div className="table-scroll"><Table className="data-table fundamental-table">
          <thead><tr><th scope="col">科目</th>{columns.map(({period:p})=><th key={p.end_date} scope="col" className="numeric">
            <button type="button" aria-pressed={p===selected} onClick={()=>pick(p.end_date,trend)}>{p.end_date}</button>
          </th>)}</tr></thead>
          <tbody>{group.keys.map(key=><tr key={key}>
            <th scope="row"><button type="button" aria-pressed={trend===key} title="查看科目趋势" onClick={()=>{
              setTrend(trend===key?'':key);
              if(trend!==key) requestAnimationFrame(()=>statementRefs.current.get(group.title)?.scrollIntoView({block:'start'}));
            }}>
              <Icon name="chart" size={13} className="statement-action"/>
              {labels.get(key)}<TrendBars periods={periods} metric={key}/>
            </button></th>
            {columns.map(({period:p,prior})=>{
              const fact=p.facts[key];
              const change=yearChange(fact,prior?.facts[key]);
              return <td key={p.end_date} className={'numeric'+(selected===p?' selected-period':'')}>
                {fact?<><a href={sourceLink(p.filing,fact)} target="_blank" rel="noopener noreferrer"
                  title={fact.label+' · '+fact.value+' '+p.currency+' · 披露于 '+p.filing.filing_date}>
                  {displayAmount(fact.value,scale)}{fact.ocr?' *':''} <Icon name="external" size={12}/></a>
                  {change!==undefined && <small>同比 {signed(change)}%</small>}</>:'—'}
              </td>;
            })}
          </tr>)}</tbody>
        </Table></div>
      </Card></section>)}
      {periods.some(p=>Object.values(p.facts).some(f=>f.ocr)) && <small>* OCR 补充科目，请核对原件。</small>}
    </>}

    {view==='compare' && <Card title="我的重点指标" action={<Button aria-expanded={editing} onClick={()=>setEditing(!editing)}>{editing?'完成':'编辑指标'}</Button>}>
      <SavedViews title="财报模板" storageKey="fintech.filing.views" value={keys} load={setKeys}
        valid={v => Array.isArray(v) && v.every(k => typeof k === 'string')}/>
      {(editing || !comparisonKeys.length) && <>
      <Input aria-label="搜索财报指标" placeholder="搜索财报指标" value={query} onChange={e => setQuery(e.target.value)}/>
      <NativeSelect aria-label="添加指标" value="" onChange={e => { if(e.target.value) setKeys([...keys,e.target.value]); }}>
        <option value="">添加指标</option>{Array.from(labels).filter(([k,v]) => !keys.includes(k) && (k+v).toLowerCase().includes(query.toLowerCase())).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>
      </>}
      {comparisonKeys.length>0 && <div className="table-scroll"><Table className="data-table highlight-table fundamental-table"><thead><tr><th>科目（{unit}）</th>{ordered.map((p,i) => <th key={p.end_date}>{i===0?'本期 ':i===1 && p.end_date<selected.end_date?'上期 ':''}{p.end_date}</th>)}</tr></thead>
      <tbody>{comparisonKeys.map(k => <tr key={k}><th><Button variant="ghost" onClick={() => setTrend(k)}><TrendBars periods={periods} metric={k}/>{labels.get(k) || metricNames[k] || k}</Button>
        {editing && <><Button disabled={k===comparisonKeys[0]} aria-label={'上移 '+k} onClick={() => { const next=[...keys], i=next.indexOf(k), j=next.indexOf(comparisonKeys[comparisonKeys.indexOf(k)-1]); [next[j],next[i]]=[next[i],next[j]]; setKeys(next); }}>↑</Button>
        <Button aria-label={'移除 '+k} onClick={() => setKeys(keys.filter(key=>key!==k))}>×</Button></>}</th>
        {ordered.map(p => {
          const fact=p.facts[k];
          const change=fact && yearChange(fact,priorYear(p,periods)?.facts[k]);
          return <td key={p.end_date}>{fact?displayAmount(fact.value,scale):'—'}
            {change!==undefined && <small>同比 {signed(change)}%</small>}</td>;
        })}</tr>)}</tbody></Table></div>}
      {trend && comparisonKeys.includes(trend) && <MetricChart periods={periods} metrics={[trend]} title={labels.get(trend) || trend} type="line" unit={unit} scale={scale} pick={pick} selected={selected} metric={trend}/>}
    </Card>}
    {view==='sources' && <Card title="科目与出处" action={<span className="filings-meta">{selected.end_date} · {Object.keys(selected.facts).length} 项</span>}>
      <div className="filings-source"><Icon name="file" size={15}/><a href={selected.filing.source_url} target="_blank" rel="noopener noreferrer">{selected.filing.title}</a>
        <span>披露于 <time dateTime={selected.filing.filing_date}>{selected.filing.filing_date}</time></span></div>
      <div className="table-scroll"><Table className="data-table filings-facts-table"><thead><tr>
        <th>科目</th><th>原文标签</th><th className="numeric">原始金额（{rawUnit}）</th><th>原件位置</th>
      </tr></thead><tbody>{Object.entries(selected.facts).map(([key, fact]) =>
        <tr key={key} className={key === picked.metric ? 'selected-row' : undefined}><td>{factName(key, fact)}<small className="fact-original">{fact.label}</small></td><td>{fact.label}</td>
          <td className="numeric" title={fact.value}>{groupedAmount(fact.value)}</td><td><a href={sourceLink(selected.filing, fact)} target="_blank"
            rel="noopener noreferrer">{fact.ocr ? 'OCR · ' : ''}{fact.page ? 'PDF 第 ' + fact.page + ' 页' : fact.anchor ? '查看标签' : '打开原件'}</a></td></tr>
      )}</tbody></Table></div>
    </Card>}
  </>;
}

function MetricChart({ periods, metrics, title, type, unit, scale, pick, selected, metric }: {
  periods: Period[]; metrics: string[]; title: string; type: 'line' | 'column'; unit: string; scale:number;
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
        id: key, type, name: metricNames[key] ?? title, color: CHART_COLORS[index],
        data: periods.map(p => p.facts[key] ? Number(p.facts[key].value) / scale : null),
      })),
    });
    return () => chart.destroy();
  }, [periods, metrics, type, unit, scale, pick]);
  if (!keys.length) return null;
  if (metrics.length>1) title=keys.map(k=>metricNames[k]??k).join('与');
  const fact = metrics.includes(metric) && selected.facts[metric];
  return <Card title={title} className="financials-chart" action={<span className="filings-meta">{unit}</span>}
    subtitle="点击图中数据点，可以切换报告期并查看该科目的原件。">
    <div ref={host} role="img" aria-label={title + '，单位' + unit + '。各期原值见科目与出处。'}/>
    {fact && <div className="filings-chart-point" role="status"><span>{selected.end_date} · {factName(metric,fact)}</span>
      <a href={sourceLink(selected.filing, fact)} target="_blank" rel="noopener noreferrer">查看原件<Icon name="external" size={12}/></a>
    </div>}
  </Card>;
}

function ProfitBridge({ steps, unit, scale }: { steps: ReturnType<typeof profitBridge>; unit: string; scale:number }) {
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
        </div><strong>{!step.total && value > 0 ? '+' : ''}{amount.format(value / scale)}</strong>
      </div>;
    })}</div>
  </Card>;
}
