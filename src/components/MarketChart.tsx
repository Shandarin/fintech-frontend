import { regimeName } from '../features/replay/model';
import { NativeSelect } from './ui/native-select';
import { Table } from './ui/table';
import RecordSource from './RecordSource';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Highcharts from 'highcharts/highstock.js';
import { Info } from './ui';
import { chartQuoteFrom, chartStateFrom, type Quote, type PredictionState } from '../features/market/quotes';
import { ACCENT_COLOR, PRIMARY_SERIES_COLOR, STATE_COLORS } from '../styles/palette';
export type { Quote } from '../features/market/quotes';

const timestamp = (date: string) => Date.parse(date + 'T00:00:00Z');

export default function MarketChart({ rows, states, label, asset }: { asset?: string; rows: Quote[]; states: PredictionState[]; label: string }): React.ReactElement {
  const [picked, setPicked] = useState('');
  const quotes = useMemo(() => [...new Map(rows.flatMap(row => chartQuoteFrom(row) || []).map(row => [row.business_date, row])).values()]
    .sort((left, right) => left.business_date.localeCompare(right.business_date)), [rows]);
  const pricesByDay = useMemo(() => new Map(quotes.filter(row => row.value !== null).map(row => [row.business_date, Number(row.value)])), [quotes]);
  const availableStates = useMemo(() => [...new Map(states.flatMap(row => chartStateFrom(row) || [])
    .filter(row => pricesByDay.has(row.business_date)).map(row => [row.business_date, row])).values()], [states, pricesByDay]);
  const pricedRows = quotes.filter(row => row.value !== null);
  const selected = pricedRows.find(row => row.business_date === picked) || pricedRows.at(-1);
  const hasPrices = pricesByDay.size > 0;
  const hasReturns = quotes.some(row => typeof row.daily_return === 'number');
  const host = useRef<HTMLDivElement>(null);
  const ref = useRef<Highcharts.Chart | null>(null);
  useEffect(() => {
    if (!host.current || !hasPrices) return;
    const style = getComputedStyle(host.current);
    const positive = style.getPropertyValue('--positive').trim() || '#15804a';
    const negative = style.getPropertyValue('--negative').trim() || '#cb3837';
    const prices = quotes.map((row): [number, number | null] => [timestamp(row.business_date), row.value === null ? null : Number(row.value)]);
    const returns = quotes.filter(row => typeof row.daily_return === 'number').map(row => [timestamp(row.business_date), Number(row.daily_return) * 100]);
    const chart = Highcharts.stockChart(host.current, {
      chart: { height: 416, animation: false, backgroundColor: 'transparent', spacing: [8, 8, 8, 6], style: { fontFamily: 'Inter, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif' } },
      credits: { enabled: false },
      accessibility: { enabled: false },
      lang: { locale: 'zh-CN', rangeSelectorZoom: '', rangeSelectorFrom: '起始', rangeSelectorTo: '结束' },
      time: { timezone: 'UTC' },
      rangeSelector: {
        selected: 2, inputDateFormat: '%Y-%m-%d', inputEditDateFormat: '%Y-%m-%d',
        buttonSpacing: 4, buttonTheme: { fill: '#eef1f5', stroke: '#d5dce5', 'stroke-width': 1, r: 3, style: { color: '#475467', fontWeight: '600', fontSize: '11px' }, states: { hover: { fill: '#e3e8ef', style: { color: '#141b24' } }, select: { fill: '#fff1e9', stroke: ACCENT_COLOR, style: { color: ACCENT_COLOR, fontWeight: '700' } } } },
        labelStyle: { color: '#5b6878', fontSize: '11px' }, inputStyle: { color: '#1e293b', fontSize: '11px' },
        inputBoxBorderColor: '#d5dce5', inputBoxHeight: 22,
        buttons: [{ type: 'month', count: 1, text: '1月' }, { type: 'month', count: 6, text: '6月' }, { type: 'year', count: 1, text: '1年' }, { type: 'all', text: '全部' }],
      },
      navigator: { enabled: true, height: 30, maskFill: 'rgba(240,82,15,0.09)', outlineColor: '#d7dde5',
        handles: { backgroundColor: '#fff', borderColor: '#94a3b8' },
        series: { type: 'areaspline', color: '#e08955', fillOpacity: 0.06, lineWidth: 1 } },
      scrollbar: { enabled: false },
      xAxis: { lineColor: '#cfd6e0', tickColor: '#cfd6e0', gridLineWidth: 1, gridLineColor: '#f1f4f8', labels: { style: { color: '#5b6878', fontSize: '11px' } } },
      yAxis: [{ title: { text: label, margin: 8, style: { color: '#5b6878', fontSize: '11px' } }, height: returns.length ? '67%' : '100%', opposite: true, lineWidth: 1, lineColor: '#cfd6e0', gridLineDashStyle: 'ShortDot', gridLineColor: '#e3e8ef', labels: { align: 'left', x: 6, y: 3, style: { color: '#5b6878', fontSize: '11px' } } },
        { title: { text: '日收益率 (%)', margin: 8, style: { color: '#5b6878', fontSize: '11px' } }, top: '73%', height: '27%', visible: !!returns.length, offset: 0, opposite: true, lineWidth: 1, lineColor: '#cfd6e0', gridLineDashStyle: 'ShortDot', gridLineColor: '#e3e8ef', labels: { align: 'left', x: 6, y: 3, style: { color: '#5b6878', fontSize: '11px' } } }],
      tooltip: { shared: true, split: false, xDateFormat: '%Y-%m-%d', borderColor: '#cbd3de', borderRadius: 3, backgroundColor: '#ffffff', shadow: false },
      plotOptions: { series: { animation: false, dataGrouping: { enabled: false } } },
      series: [
        { type: 'line', name: label, data: prices, cursor: 'pointer', point: { events: { click() { setPicked(new Date(this.x).toISOString().slice(0, 10)); } } }, color: PRIMARY_SERIES_COLOR, lineWidth: 1.75,
          tooltip: { valueDecimals: 4, valueSuffix: label === '债券收益率' ? '%' : '' } },
        ...(returns.length ? [{ type: 'column' as const, name: '日收益率', yAxis: 1, data: returns, showInNavigator: false, borderWidth: 0,
          color: positive, negativeColor: negative, tooltip: { valueDecimals: 2, valueSuffix: '%' } }] : []),
        { type: 'scatter', id: 'regimes', name: '回放状态', data: [], showInNavigator: false, marker: { radius: 3.5 }, tooltip: { pointFormat: '{point.name}' } },
      ],
    });
    ref.current = chart;
    return () => { ref.current = null; chart.destroy(); };
  }, [quotes, label, hasPrices]);
  useEffect(() => {
    const series = ref.current?.series.find(item => item.options.id === 'regimes');
    series?.setData(availableStates.map(state => ({
      x: timestamp(state.business_date), y: pricesByDay.get(state.business_date), name: regimeName(state.state_name), color: STATE_COLORS[state.state_id % STATE_COLORS.length],
    })));
  }, [availableStates, pricesByDay, label]);
  return <div className="market-chart-view">
    {hasPrices && <>
      <div ref={host} role="img" aria-label={`${label}历史走势，${quotes[0].business_date}至${quotes.at(-1)?.business_date}。完整数值见图表数据。`}/>
      {selected && <div className="market-chart-source"><div>
        <label>交易日 <NativeSelect aria-label="查看交易日来源" value={selected.business_date} onChange={event => setPicked(event.target.value)}>{pricedRows.map(row => <option key={row.business_date} value={row.business_date}>{row.business_date}</option>)}</NativeSelect></label>
        <Info label="选择交易日">可选择日期或点击曲线，查看对应记录来源。</Info>
      </div>{(selected.record_id || asset) && <RecordSource key={selected.record_id || selected.business_date} domain={asset ? 'market' : 'indicator'} recordId={selected.record_id} asset={asset} day={selected.business_date}/>}</div>}
      {availableStates.length > 0 && <div className="market-chart-legend" aria-label="回放状态图例">{Array.from(new Map(availableStates.map(state => [state.state_id, state])).values()).map(state => <span key={state.state_id}><i style={{ background: STATE_COLORS[state.state_id % STATE_COLORS.length] }}/>{regimeName(state.state_name)}</span>)}</div>}
      <details className="chart-data-details"><summary>图表数据</summary><div><Table className="data-table"><thead><tr><th>日期</th><th className="numeric">{label}</th>{hasReturns && <th className="numeric">日收益率</th>}</tr></thead><tbody>{quotes.map(row => <tr key={row.business_date}><td>{row.business_date}</td><td className="numeric">{row.value}</td>{hasReturns && <td className="numeric">{typeof row.daily_return === 'number' ? (row.daily_return * 100).toFixed(2) + '%' : null}</td>}</tr>)}</tbody></Table></div></details>
    </>}
  </div>;
}
