import { createPortal } from 'react-dom';
import { Menu } from '@base-ui/react/menu';
import { downloadCsv } from '../lib/files';
import { regimeName, predictionFrom, regimeProbability } from '../features/replay/model';
import { NativeSelect } from './ui/native-select';
import { Table } from './ui/table';
import RecordSource from './RecordSource';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Highcharts from 'highcharts/highstock.js';
import { Button, Info } from './ui';
import { chartQuoteFrom, chartStateFrom, type Quote, type PredictionState } from '../features/market/quotes';
import { ACCENT_COLOR, CHART_COLORS, PRIMARY_SERIES_COLOR, STATE_COLORS } from '../styles/palette';
export type { Quote } from '../features/market/quotes';

const timestamp = (date: string) => Date.parse(date + 'T00:00:00Z');

export type ChartWindow = { picked?:string; preset: number; bounds?: [number, number] };
export type Peer = { name: string; rows: Quote[] };
export type ChartEvent = { date: string; title: string; kind: string };
const noPeers: Peer[] = [];
const noEvents: ChartEvent[] = [];

export default function MarketChart({ toolbar, controls, replay, rows, states, label, asset, windowRef, peers = noPeers, events = noEvents, dataOnly = false, exportRange }: {
  toolbar?: HTMLDivElement|null;
  controls?: React.ReactNode;
  replay?:{model_id:string;session_id:string};
  exportRange?:(visible:Quote[])=>void; asset?: string; rows: Quote[]; states: PredictionState[]; label: string;
  windowRef?: React.MutableRefObject<ChartWindow>; peers?: Peer[]; events?: ChartEvent[]; dataOnly?: boolean;
}): React.ReactElement {
  const [showReturns,setShowReturns] = useState(true);
  const [expanded,setExpanded] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const change = () => setExpanded(!!document.fullscreenElement && document.fullscreenElement === panel.current);
    document.addEventListener('fullscreenchange',change);
    return ()=>document.removeEventListener('fullscreenchange',change);
  },[]);
  const [historyOpen,setHistoryOpen] = useState(false);
  const [picked, setPicked] = useState(windowRef?.current.picked||'');
  const [display,setDisplay]=useState('');
  useEffect(()=>{if(windowRef)windowRef.current.picked=picked;},[picked,windowRef]);
  const quotes = useMemo(() => [...new Map(rows.flatMap(row => chartQuoteFrom(row) || []).map(row => [row.business_date, row])).values()]
    .sort((left, right) => left.business_date.localeCompare(right.business_date)), [rows]);
  const pricesByDay = useMemo(() => new Map(quotes.filter(row => row.value !== null).map(row => [row.business_date, Number(row.value)])), [quotes]);
  const availableStates = useMemo(() => [...new Map(states.flatMap(row => chartStateFrom(row) || [])
    .filter(row => pricesByDay.has(row.business_date)).map(row => [row.business_date, row])).values()], [states, pricesByDay]);
  const pricedRows = quotes.filter(row => row.value !== null);
  const selected = pricedRows.find(row => row.business_date === picked) || pricedRows.at(-1);
  const day = selected?.business_date;
  const state = states.find(s=>s.business_date===day);
  const prediction = predictionFrom(state);
  const probability = prediction?.probabilities[prediction.state_id];
  const hasPrices = pricesByDay.size > 0;
  const hasReturns = quotes.some(row => typeof row.daily_return === 'number');
  const host = useRef<HTMLDivElement>(null);
  const ref = useRef<Highcharts.Chart | null>(null);
  useEffect(() => {
    if (dataOnly || !host.current || !hasPrices) return;
    const style = getComputedStyle(host.current);
    const positive = style.getPropertyValue('--positive').trim() || '#15804a';
    const negative = style.getPropertyValue('--negative').trim() || '#cb3837';
    const prices = quotes.map((row): [number, number | null] => [timestamp(row.business_date), row.value === null ? null : Number(row.value)]);
    const returns = !showReturns ? [] : quotes.filter(row => typeof row.daily_return === 'number').map(row => [timestamp(row.business_date), Number(row.daily_return) * 100]);
    const saved = windowRef?.current;
    const bounds = saved?.bounds;
    const restore = bounds && bounds[0] < prices.at(-1)![0] && bounds[1] > prices[0][0] ? bounds : undefined;
    const compare = peers.length > 0;
    const strip = availableStates.length > 0;
    const buttons: Highcharts.RangeSelectorButtonsOptions[] = [
      {type:'month',count:1,text:'1月'}, {type:'month',count:3,text:'3月'}, {type:'month',count:6,text:'6月'},
      {type:'year',count:1,text:'1年'}, {type:'year',count:3,text:'3年'}, {type:'all',text:'全部'}
    ];
    buttons.forEach((button,preset)=>{button.events={click(){if(windowRef)windowRef.current={picked:windowRef.current.picked,preset};return undefined;}};});
    const chart = Highcharts.stockChart(host.current, {
      chart: { height: expanded ? Math.max(320,window.innerHeight-110) : 430, zooming:{type:'x'},  animation: false, backgroundColor: 'transparent', spacing: [8, 8, 8, 6], style: { fontFamily: 'Inter, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif' } },
      credits: { enabled: false },
      accessibility: { enabled: false },
      lang: { locale: 'zh-CN', rangeSelectorZoom: '区间', rangeSelectorFrom: '起始', rangeSelectorTo: '结束' },
      time: { timezone: 'UTC' },
      rangeSelector: {
        selected: restore ? undefined : saved?.preset ?? 3,  inputDateFormat: '%Y-%m-%d', inputEditDateFormat: '%Y-%m-%d',
        buttonSpacing: 4, buttonTheme: { fill: '#eef1f5', stroke: '#d5dce5', 'stroke-width': 1, r: 3, style: { color: '#475467', fontWeight: '600', fontSize: '11px' }, states: { hover: { fill: '#e3e8ef', style: { color: '#141b24' } }, select: { fill: '#fff1e9', stroke: ACCENT_COLOR, style: { color: ACCENT_COLOR, fontWeight: '700' } } } },
        labelStyle: { color: '#5b6878', fontSize: '11px' }, inputStyle: { color: '#1e293b', fontSize: '11px' },
        inputBoxBorderColor: '#d5dce5', inputBoxHeight: 22,
        buttons,
      },
      navigator: { enabled: true, height: 30, maskFill: 'rgba(240,82,15,0.09)', outlineColor: '#d7dde5',
        handles: { backgroundColor: '#fff', borderColor: '#94a3b8' },
        series: { type: 'areaspline', color: '#e08955', fillOpacity: 0.06, lineWidth: 1 } },
      scrollbar: { enabled: false },
      legend: {enabled:compare},
      xAxis: { crosshair: {width:1,color:'#778699'}, min:restore?.[0], max:restore?.[1],
        events:{afterSetExtremes(e){
          if(exportRange && Number.isFinite(e.min) && Number.isFinite(e.max))setDisplay([e.min,e.max].map(t=>new Date(t).toISOString().slice(0,10)).join(' 至 '));
          if (windowRef && e.trigger && e.trigger !== 'rangeSelectorButton' && Number.isFinite(e.min) && Number.isFinite(e.max))
            windowRef.current = {...windowRef.current,bounds:[e.min,e.max]};
        }}, lineColor: '#cfd6e0', tickColor: '#cfd6e0', gridLineWidth: 1, gridLineColor: '#f1f4f8', labels: { style: { color: '#5b6878', fontSize: '11px' } } },
      yAxis: [{ title: { text: compare ? '区间涨跌 (%)' : label, margin: 8, style: { color: '#5b6878', fontSize: '11px' } }, height: returns.length ? (strip?'58%':'67%') : strip?'88%':'100%', opposite: true, lineWidth: 1, lineColor: '#cfd6e0', gridLineDashStyle: 'ShortDot', gridLineColor: '#e3e8ef', labels: { align: 'left', x: 6, y: 3, style: { color: '#5b6878', fontSize: '11px' } } },
        { title: { text: '日收益率 (%)', margin: 8, style: { color: '#5b6878', fontSize: '11px' } }, top: strip?'65%':'73%', height: strip?'23%':'27%', visible: !!returns.length, offset: 0, opposite: true, lineWidth: 1, lineColor: '#cfd6e0', gridLineDashStyle: 'ShortDot', gridLineColor: '#e3e8ef', labels: { align: 'left', x: 6, y: 3, style: { color: '#5b6878', fontSize: '11px' } } },
        {top:'93%',height:'7%',visible:false,min:0,max:1,offset:0}],
      tooltip: { shared: true, split: false, xDateFormat: '%Y-%m-%d', borderColor: '#cbd3de', borderRadius: 3, backgroundColor: '#ffffff', shadow: false },
      plotOptions: { series: { animation: false, dataGrouping: { enabled: false } } },
      series: [
        { type: 'line', id:'primary', name: asset || label, compare:compare?'percent':undefined,compareStart:true, data: prices, cursor: 'pointer', point: { events: { click() { setPicked(new Date(this.x).toISOString().slice(0, 10)); } } }, color: PRIMARY_SERIES_COLOR, lineWidth: 1.75,
          tooltip: { ...(compare && {pointFormat:'{series.name} {point.change}%<br/>'}), valueDecimals: 4, valueSuffix: label === '债券收益率' ? '%' : '' } },
        ...peers.map((peer,i):Highcharts.SeriesLineOptions=>({
          type:'line',name:peer.name,compare:'percent',compareStart:true,showInNavigator:false,color:CHART_COLORS[i+1],
          data:peer.rows.map(row=>[timestamp(row.business_date),row.value===null?null:Number(row.value)] as [number,number|null]),
          tooltip:{pointFormat:'{series.name} {point.change}%<br/>'}
        })),
        ...(returns.length ? [{ type: 'column' as const, name: '日收益率', showInLegend:false, yAxis: 1, data: returns, showInNavigator: false, borderWidth: 0,
          color: positive, negativeColor: negative, tooltip: { valueDecimals: 2, valueSuffix: '%' } }] : []),
        {type:'column',name:'市场状态',yAxis:2,showInLegend:false,showInNavigator:false,borderWidth:0,groupPadding:0,pointPadding:0,
          data:availableStates.map(s=>({x:timestamp(s.business_date),y:1,name:regimeName(s.state_name),color:STATE_COLORS[s.state_id%STATE_COLORS.length]})),
          tooltip:{pointFormat:'市场状态 {point.name}<br/>'}},
        {type:'flags',name:'事件',id:'events',showInLegend:false,showInNavigator:false,onSeries:'primary',data:[]},
      ],
    });
    ref.current = chart;
    if(exportRange){
      const {min,max}=chart.xAxis[0].getExtremes();
      if(Number.isFinite(min)&&Number.isFinite(max))setDisplay([min,max].map(t=>new Date(t).toISOString().slice(0,10)).join(' 至 '));
    }
    return () => { ref.current = null; chart.destroy(); };
  }, [quotes,label,hasPrices,asset,windowRef,peers,availableStates,showReturns,expanded,dataOnly]);
  useEffect(()=>{
    const series = ref.current?.series.find(item=>item.options.id==='events');
    series?.setData(events.filter(e=>e.date>=quotes[0].business_date && e.date<=quotes.at(-1)!.business_date)
      .map(e=>({x:timestamp(e.date),title:e.kind,text:e.title})).sort((a,b)=>a.x-b.x));
  },[events,quotes,label,hasPrices,asset,windowRef,peers,availableStates,showReturns,expanded,dataOnly]);
  useEffect(()=>{
    const axis = ref.current?.xAxis[0];
    if (!axis || !day) return;
    const x = timestamp(day);
    if (picked && (x<axis.min! || x>axis.max!)) {
      const span = axis.max! - axis.min!;
      axis.setExtremes(x-span/2,x+span/2,true,false);
    }
    axis.update({plotLines:[{id:'picked-day',value:x,color:'#777',dashStyle:'ShortDash',width:1,zIndex:4}]});
  },[day,picked,quotes,label,hasPrices,asset,windowRef,peers,availableStates,showReturns,expanded,dataOnly]);
  function exportVisible(){
    const axis=ref.current?.xAxis[0];
    if(!axis) return;
    const {min,max}=axis.getExtremes();
    const visible=rows.filter(r=>timestamp(r.business_date)>=min && timestamp(r.business_date)<=max);
    if(exportRange) return exportRange(visible);
    downloadCsv((asset||label)+'-图中区间.csv',['日期',label,'日收益率','资产 ID','记录 ID'],
      visible.map(row=>[row.business_date,row.value,row.daily_return,asset??'',row.record_id??'']));
  }
  const actions=<div className="asset-chart-actions">
        {controls}
        <div className="chart-buttons">
        {hasReturns && <Button aria-pressed={showReturns} onClick={()=>setShowReturns(!showReturns)}>日收益率</Button>}
        {!asset && <Button onClick={()=>{if(windowRef)windowRef.current={picked,preset:5};ref.current?.xAxis[0].setExtremes(undefined,undefined);}}>复位</Button>}
        {display && <small>当前显示 {display}</small>}
        {asset ? <Menu.Root><Menu.Trigger className="btn" aria-label="更多图表操作">更多 ▾</Menu.Trigger>
          <Menu.Portal container={expanded?panel.current:undefined}><Menu.Positioner className="workbench-menu-positioner"><Menu.Popup className="filing-actions">
            <Menu.Item onClick={()=>{if(windowRef)windowRef.current={picked,preset:5};ref.current?.xAxis[0].setExtremes(undefined,undefined);}}>复位</Menu.Item>
            <Menu.Item onClick={exportVisible}>导出图中区间</Menu.Item>
            <Menu.Item onClick={()=>downloadCsv(asset+'-历史行情.csv',['日期',label,'日收益率','资产 ID','记录 ID'],rows.map(row=>[row.business_date,row.value,row.daily_return,asset,row.record_id??'']))}>导出全部</Menu.Item>
          </Menu.Popup></Menu.Positioner></Menu.Portal></Menu.Root>:exportRange && <Button onClick={exportVisible}>导出图中区间</Button>}
        {document.fullscreenEnabled && <Button onClick={()=>expanded?document.exitFullscreen():panel.current?.requestFullscreen()}>{expanded?'退出全屏':'全屏'}</Button>}
        </div>
      </div>;
  return <div className="market-chart-view">
    {hasPrices && <>
      {!dataOnly && <div ref={panel} className="asset-chart-panel">
      {toolbar && !expanded ? createPortal(actions,toolbar) : actions}
      {peers.length>0 && <small>各标的以可视区间首个有效非零报价为基准，显示涨跌幅。日收益率仅对应主标的。</small>}
      <div ref={host} role="img" aria-label={`${label}历史走势，${quotes[0].business_date}至${quotes.at(-1)?.business_date}。完整数值见历史记录。`}/>
      </div>}
      {selected && <div className="market-chart-source"><div>
        <label>交易日 <NativeSelect aria-label="查看交易日来源" value={selected.business_date} onChange={event => setPicked(event.target.value)}>{pricedRows.slice().reverse().map(row => <option key={row.business_date} value={row.business_date}>{row.business_date}</option>)}</NativeSelect></label>
        {state && replay && <a className="text-link" href={'#/regimes?'+new URLSearchParams({model:replay.model_id,session:replay.session_id,date:selected.business_date})}>当日回放</a>}
        {state && <strong>{regimeName(state.state_name)} {probability!=null && regimeProbability(probability)}</strong>}
        {picked && day!==pricedRows.at(-1)?.business_date && <Button onClick={()=>setPicked(pricedRows.at(-1)!.business_date)}>回到最新</Button>}
        <Info label="选择交易日">可选择日期或点击曲线，查看对应记录来源。</Info>
      </div>{(selected.record_id || asset) && <RecordSource key={selected.record_id || selected.business_date} domain={asset ? 'market' : 'indicator'} recordId={selected.record_id} asset={asset} metric={label==='债券收益率'?'yield':'close'} day={selected.business_date}/>}</div>}
      {!dataOnly && availableStates.length > 0 && <div className="market-chart-legend" aria-label="回放状态图例">{Array.from(new Map(availableStates.map(state => [state.state_id, state])).values()).map(state => <span key={state.state_id}><i style={{ background: STATE_COLORS[state.state_id % STATE_COLORS.length] }}/>{regimeName(state.state_name)}</span>)}</div>}
      <details key={dataOnly?'data':'chart'} open={dataOnly || historyOpen} onToggle={e=>{if(!dataOnly)setHistoryOpen(e.currentTarget.open);}} className="chart-data-details"><summary>历史记录 · 选中日置顶，其余由新到旧</summary>{(historyOpen || dataOnly) && <div><Table className="data-table"><thead><tr><th>日期</th><th className="numeric">{label}</th>{hasReturns && <th className="numeric">日收益率</th>}</tr></thead><tbody>{[...quotes.filter(row=>row.business_date===day),...quotes.filter(row=>row.business_date!==day).reverse()].map(row => <tr key={row.business_date} aria-current={row.business_date===day?"date":undefined}><td>{row.business_date}</td><td className="numeric">{row.value??"—"}</td>{hasReturns && <td className="numeric">{typeof row.daily_return === 'number' ? (row.daily_return * 100).toFixed(2) + '%' : null}</td>}</tr>)}</tbody></Table></div>}</details>
    </>}
  </div>;
}
