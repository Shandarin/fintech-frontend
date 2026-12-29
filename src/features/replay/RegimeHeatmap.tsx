import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, IconButton, Info } from '../../components/ui';
import { Table } from '../../components/ui/table';
import { RetryNotice, LoadingStatus } from '../../components/RequestStatus';
import { evidenceLink } from './evidence';
import RecordSource from '../../components/RecordSource';
import { isFiniteNumber } from '../../lib/validation';
import { featureTitle, regimeName, regimeProbability, type Prediction, type ReplayHistory } from './model';
import { calendarEvents, cellFor, datesFor, loadReplays, REGIME_WIDGET_ASSETS, workspace, type DayEvent } from './heatmap';

const assets = Object.values(REGIME_WIDGET_ASSETS);
const windowSize = 20;
const legend = [
  ['bull','牛市'], ['neutral','震荡'], ['bear','熊市'], ['missing','无记录'], ['weekend','周末休市'], ['outside','未覆盖'],
];

function moveFocus(event: React.KeyboardEvent<HTMLTableElement>) {
  if (!(event.target instanceof HTMLButtonElement)) return;
  const cell = event.target.closest('td');
  const row = cell?.parentElement as HTMLTableRowElement | undefined;
  if (!row || !cell) return;
  const left = event.key === 'ArrowLeft', right = event.key === 'ArrowRight';
  const up = event.key === 'ArrowUp', down = event.key === 'ArrowDown';
  if (!left && !right && !up && !down) return;
  const next = event.currentTarget.rows[row.rowIndex + Number(down) - Number(up)]
    ?.cells[cell.cellIndex + Number(right) - Number(left)]?.querySelector('button');
  if (next) { event.preventDefault(); next.focus(); }
}

function Events({ date }: { date: string }) {
  const [items, setItems] = useState<DayEvent[]>();
  const [failed, setFailed] = useState(false);
  const [retry, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    calendarEvents(date, controller.signal)
      .then(data => { if (!controller.signal.aborted) setItems(data); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [date, retry]);
  if (failed) return <RetryNotice message="当日经济事件加载失败" onRetry={() => reload(n => n + 1)}/>;
  if (!items) return <LoadingStatus message="正在读取经济日历"/>;
  if (!items.length) return null;
  return <Card title="同日经济事件" action={<Info label="事件说明">来自当日经济日历，展示已公布记录，不代表模型使用了该事件或事件导致市场变化。</Info>}>
    <dl className="key-values heat-events">{items.map(item => <div key={item.id} title={item.id}>
      <dt>{item.title}</dt>{item.fact !== undefined && <dd>{item.fact}</dd>}
    </div>)}</dl>
  </Card>;
}

function Details({ history, row }: { history: ReplayHistory; row: Prediction }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof workspace>>>();
  const [failed, setFailed] = useState(false);
  const [retry, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    workspace(history, row, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [history, row, retry]);
  const model = history.model;
  const source = data?.source;
  const inputs = new Set(model.feature_names);
  const complete = data && [...inputs].every(key => data.features.some(feature => feature.name === key));
  const previous=history.rows[history.rows.findIndex(r=>r.business_date===row.business_date)-1];
  const probabilities = (data?.prediction ?? row).probabilities;
  const href = '#/regimes?' + new URLSearchParams({ asset: model.asset_id, model: model.model_id, session: history.session.session_id, date: row.business_date });
  return <div className="heat-details">
    <div className="heat-column">
      <Card title={model.asset_id + ' · ' + row.business_date} action={<div className="ev-switch"><a className="text-link" href={evidenceLink(history.session,"trace",row.business_date,data?.eventId)}>当日溯源</a><a href={href} className="text-link">查看回放</a></div>}>
        <div className="heat-reading">
          <strong>{regimeName(row.state_name)}</strong>
          {previous && <span>{previous.state_id===row.state_id?'状态延续':'上次为'+regimeName(previous.state_name)}</span>}
          <span>当日观测值 <b>{row.close}</b></span>
          {data?.unread !== undefined && <a href="#/monitoring?tab=events" className="text-link">账户未读预警 {data.unread}</a>}
        </div>
        {probabilities.some(isFiniteNumber) && <div className="replay-probabilities">
          {probabilities.map((value, index) => isFiniteNumber(value) && <span key={index}>
            {regimeName(model.state_names?.[index] || history.rows.find(r => r.state_id === index)?.state_name) || '状态 ' + index}
            <b title={String(value)}>{regimeProbability(value, 2)}</b></span>)}
        </div>}
        <details><summary>来源详情</summary><dl className="key-values heat-origin">
          <div><dt>回放模型</dt><dd>{model.model_id}</dd></div>
          <div><dt>回放会话</dt><dd>{history.session.session_id}</dd></div>
          {data?.eventId && <div><dt>事件编号</dt><dd>{data.eventId}</dd></div>}
          {data?.processedAt && <div><dt>处理时间</dt><dd>{data.processedAt}</dd></div>}
          {source?.value && <div><dt>{source.metric === 'yield' ? '收益率' : source.metric === 'close' ? '收盘' : '来源数值'}</dt><dd>{source.value}</dd></div>}
          {source?.sourceId && <div><dt>行情来源</dt><dd>{source.sourceId}</dd></div>}
          {source?.locator && <div><dt>原件位置</dt><dd>{source.locator}</dd></div>}
        </dl></details>
        {data && data.failures.length > 0 && <RetryNotice message={data.failures.join('、') + '读取失败'} onRetry={() => reload(n => n + 1)}/>}
        {source && <div className="heat-source"><RecordSource domain="market" recordId={source.recordId}/></div>}
      </Card>
      <Events key={row.business_date} date={row.business_date}/>
    </div>
    {failed ? <RetryNotice message="特征与来源读取失败" onRetry={() => reload(n => n + 1)}/> : !data ? <LoadingStatus message="正在查询特征与来源"/> :
      data.features.length > 0 && <Card title={'当日特征 · ' + data.features.length} action={data.featureVersion && <Info label="特征版本">{data.featureVersion}</Info>}>
        {!complete && <p className="monitor-muted">这次回放只保存了部分特征。模型目录列有 {inputs.size} 个不同的输入字段。</p>}
        <dl className="key-values heat-features">{data.features.map(feature => <div key={feature.name}>
          <dt title={feature.name}>{featureTitle(feature.name)}</dt><dd title={String(feature.value)}>{feature.value.toLocaleString('zh-CN',{ maximumSignificantDigits: 8 })}</dd>
        </div>)}</dl>
      </Card>}
  </div>;
}

export default function RegimeHeatmap() {
  const [histories, setHistories] = useState<ReplayHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [retry, reload] = useState(0);
  const [calendar, setCalendar] = useState(false);
  const [offset, setOffset] = useState(0);
  const [choice, choose] = useState<{ asset: string; date: string } | undefined>(()=>{
    const query=new URLSearchParams(location.hash.split('?')[1]);
    return {asset:query.get('asset')||'',date:query.get('date')||'',};
  });
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setHistories([]); setErrors([]); setLoading(true);
    void loadReplays(assets, signal, history => setHistories(prev => [...prev, history]
      .sort((a, b) => assets.indexOf(a.model.asset_id) - assets.indexOf(b.model.asset_id))),
      message => setErrors(prev => [...prev, message]))
      .catch(() => { if (!signal.aborted) setErrors(['回放目录']); })
      .finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry]);
  const dates = useMemo(() => datesFor(histories, calendar), [histories, calendar]);
  const target=choice?dates.indexOf(choice.date):-1;
  const end = Math.max(1, dates.length - (target<0?offset:Math.floor((dates.length-1-target)/windowSize)*windowSize));
  const visible = dates.slice(Math.max(0, end - windowSize), end);
  const last = visible.at(-1);
  const selected = choice && visible.includes(choice.date) && histories.some(h => h.model.asset_id === choice.asset)
    ? choice : undefined;
  const date = selected?.date ?? last;
  const history = histories.find(h => selected ? h.model.asset_id === selected.asset : h.rows.some(row => row.business_date === date)) ?? histories[0];
  const cell = date && history ? cellFor(history, date) : undefined;
  useEffect(() => {
    const box=scroll.current;
    const active=box?.querySelector<HTMLElement>('[aria-pressed=true]');
    if(!box || !active)return;
    box.scrollLeft+=active.getBoundingClientRect().left-box.getBoundingClientRect().left-box.clientWidth/2;
  }, [date, last, calendar, loading]);
  function switchMode(value: boolean) { setCalendar(value); setOffset(0); }
  return <div className="research-page heat-page">
    <RetryNotice message={errors.length ? errors.join('、') + '读取失败' : ''} onRetry={() => { setOffset(0); reload(n => n + 1); }}/>
    {loading && <LoadingStatus message="正在对齐交易日"/>}
    {!loading && last && <Card title="历史回放" action={<div className="heat-toolbar">
      <div className="regime-mode-options" role="group" aria-label="日期轴">
        <Button variant="ghost" aria-pressed={!calendar} onClick={() => switchMode(false)}>交易日</Button>
        <Button variant="ghost" aria-pressed={calendar} onClick={() => switchMode(true)}>自然日</Button>
      </div>
      <IconButton label="上一段" icon="chevron" className="heat-previous" disabled={end <= windowSize} onClick={() => {choose(undefined);setOffset(dates.length-end+windowSize);}}/>
      <span>{visible[0]} — {last}</span>
      <IconButton label="下一段" icon="chevron" disabled={end===dates.length} onClick={() => {choose(undefined);setOffset(Math.max(0,dates.length-end-windowSize));}}/>
      <Button variant="ghost" disabled={end===dates.length && date===last} onClick={() => {choose(undefined);setOffset(0);}}>最新</Button>
    </div>}>
      <div className="heat-scroll" ref={scroll}>
        <Table onKeyDown={moveFocus} className="regime-heatmap" aria-label="跨资产市场状态热力图">
          <thead><tr><th scope="col">资产</th>{visible.map(day => <th key={day} scope="col" title={day}>{day.slice(5).replace('-', '/')}</th>)}</tr></thead>
          <tbody>{histories.map(item => <tr key={item.model.asset_id}>
            <th scope="row">{item.model.asset_id}</th>
            {visible.map(day => {
              const point = cellFor(item, day);
              const label = item.model.asset_id + ' · ' + day + ' · ' + point.label;
              return <td key={day} data-tone={point.tone}>
                <button type="button" tabIndex={item === history && day === date ? 0 : -1} title={label} aria-label={label} aria-pressed={item === history && day === date}
                  onClick={() => {
                    choose({asset:item.model.asset_id,date:day});
                    const q=new URLSearchParams({tab:'states',asset:item.model.asset_id,model:item.model.model_id,session:item.session.session_id,date:day});
                    window.history.replaceState(window.history.state,'','#/regimes?'+q);
                  }}>
                  {point.row ? point.label : point.tone === 'weekend' ? '休' : point.tone === 'missing' ? '·' : '—'}
                </button>
              </td>;
            })}
          </tr>)}</tbody>
        </Table>
      </div>
      <div className="heat-legend">
        {legend.map(([tone, label]) => <span key={tone}><i data-tone={tone}/>{label}</span>)}
        <Info label="日期轴说明">按各资产最近一次完整回放的交易日并集对齐。自然日另显示无观测的周末。工作日缺少状态统一标为无记录，节假日未单独核实。未覆盖表示日期在会话范围之外。</Info>
      </div>
    </Card>}
    {!loading && history && date && cell && (cell.row
      ? <Details key={history.session.session_id + date} history={history} row={cell.row}/>
      : <p role="status" className="monitor-muted">{history.model.asset_id} · {date} · {cell.label}</p>)}
  </div>;
}
