import RecordSource from '../components/RecordSource';
import { Table } from '../components/ui/table';
import React, { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, Info, Modal, Notice, PageHead, SearchBox, Tabs } from '../components/ui';
import { pages } from '../services/pagedApi';
import { groupIssues,issueOrigin,repairAdvice, sourceRecord, runRecord, issueRecord, validRecords, completeTotal, rules, kinds, severityLabels, runLabels, fileName, numberLabel, type Run, type Issue, type Records } from '../features/quality/model';

export function ImportRecords({quality = false}:{quality?:boolean}):React.ReactElement {
  const [data, setData] = useState<Records>();
  const [errors, setErrors] = useState<string[]>([]);
  const [refresh, setRefresh] = useState(0);
  const prior=history.state?.qualityView;
  const [query,setQuery]=useState<string>(prior?.query??'');
  const [expanded,setExpanded]=useState<number[]>(prior?.expanded??[]);
  const runId=new URLSearchParams(location.hash.split('?')[1]).get('run');
  function link(tab:string,run?:number) {
    history.replaceState({...history.state,searchReturn:window.scrollY},'');
    location.hash='/quality?tab='+tab+(run==null?'':'&run='+run);
  }
  const [exceptions,setExceptions]=useState<boolean>(prior?.exceptions??false);
  const [page, setPage] = useState<number>(prior?.page??0);
  const [detail, setDetail] = useState<Run | Issue>();
  useEffect(() => {
    const c = new AbortController();
    setErrors([]); setData(undefined); setDetail(undefined);
    Promise.allSettled([
      pages<unknown>('market-api/v1/sources', c.signal),
      pages<unknown>('market-api/v1/runs', c.signal, {dataset:'main'}),
      pages<unknown>('market-api/v1/quality', c.signal, {dataset:'main'}),
    ]).then(([sources, runs, issues]) => {
      if (c.signal.aborted) return;
      setData({sources:sources.status === 'fulfilled' ? validRecords(sources.value,sourceRecord) : [], runs:runs.status === 'fulfilled' ? validRecords(runs.value,runRecord) : [], issues:issues.status === 'fulfilled' ? validRecords(issues.value,issueRecord) : []});
      setErrors([sources,runs,issues].flatMap(r => r.status === 'rejected' ? [r.reason instanceof Error ? r.reason.message : '读取失败'] : []));
    });
    return () => c.abort();
  }, [refresh]);
  useEffect(()=>{
    history.replaceState({...history.state,qualityView:{query,expanded,page,exceptions}},'');
  },[query,expanded,page,exceptions]);
  const sources = useMemo(() => new Map(data?.sources.map(s => [s.source_id,s])), [data]);
  const runs = useMemo(() => new Map(data?.runs.map(r => [r.run_id,r])), [data]);
  const runFor = (id:number | undefined) => id === undefined ? undefined : runs.get(id);
  const sourcePath = (run?:Run) => run ? sources.get(run.source_id)?.relative_path || run.source_id : '';
  const issueTitle = (issue:Issue) => rules[issue.rule_id] || issue.rule_id || `质量记录 ${issue.id}`;
  const needle = query.trim().toLowerCase();
  const flagged=new Map(data?.issues.filter(i=>i.severity!=='info').map(i=>[i.run_id,issueTitle(i)]));
  const visibleRuns = (data?.runs || []).filter(r => (!runId || String(r.run_id)===runId) && (!exceptions || flagged.has(r.run_id) || r.status==="FAILED" || r.status==="PARTIAL" || (r.rejected_records??0)>0) && `${kinds[sources.get(r.source_id)?.kind || '']||''} ${sourcePath(r)} ${r.run_id}`.toLowerCase().includes(needle));
  const visibleIssues = (data?.issues || []).filter(i => (!runId || String(i.run_id)===runId) && `${issueTitle(i)} ${repairAdvice(i)} ${sourcePath(runFor(i.run_id))} ${i.run_id ?? ''}`.toLowerCase().includes(needle));
  const visibleSources = (data?.sources || []).filter(s => `${s.relative_path} ${kinds[s.kind] || s.kind}`.toLowerCase().includes(needle));
  const showRuns = !!data?.runs.length;
  const origin=detail && 'rule_id' in detail && issueOrigin(detail);
  const groups=quality?groupIssues(visibleIssues,issue=>{
    const run=runFor(issue.run_id);
    return run ? sources.get(run.source_id)?.kind || run.source_id : '';
  }):[];
  const visibleCount = quality ? groups.length : showRuns ? visibleRuns.length : visibleSources.length;
  const pageCount = Math.max(1, Math.ceil(visibleCount / 20));
  const current = Math.min(page, pageCount - 1);
  const windowStart = current * 20;
  const pageEnd = windowStart + 20;
  const byRun=useMemo(()=>{
    const map=new Map<number,Issue[]>();
    for(const item of data?.issues??[])if(item.run_id!=null) {
      const list=map.get(item.run_id)??[];
      list.push(item);map.set(item.run_id,list);
    }
    return map;
  },[data]);
  const issueForRun = (id:number) => byRun.get(id)??[];
  const accepted = completeTotal(data?.runs || [], 'accepted_records');
  const rejected = completeTotal(data?.runs || [], 'rejected_records');
  return <div className="import-records">
    <div className="tools-toolbar">
      {runId && <Button onClick={()=>link(quality?'quality':'sources')}>批次 {runId} ×</Button>}
      <SearchBox value={query} onChange={value => {setQuery(value);setPage(0);}} placeholder={quality ? '搜索提示、建议或来源' : '搜索来源或批次'}/>
      {!quality && showRuns && <label><input type="checkbox" checked={exceptions} onChange={e=>{setExceptions(e.target.checked);setPage(0);}}/> 只看异常</label>}
      <Button icon="refresh" busy={!data} onClick={() => setRefresh(n => n + 1)}>刷新</Button>
    </div>
    {!!errors.length && <Notice tone="warning"><span>部分数据读取失败</span><Info label="查看读取错误">{errors.join('；')}</Info><Button variant="ghost" onClick={() => setRefresh(n => n + 1)}>重试</Button></Notice>}
    {!data && <p className="tools-loading" role="status">读取中…</p>}
    {quality && !runId && data && (data.runs.length > 0 || data.issues.length > 0) && <div className="quality-summary">
      {!!data.runs.length && <>
        <div><span>导入批次</span><strong>{data.runs.length.toLocaleString()}</strong></div>
        {accepted !== undefined && <div><span>已接收</span><strong>{accepted.toLocaleString()}</strong></div>}
        {rejected !== undefined && <div><span>未接收</span><strong>{rejected.toLocaleString()}</strong></div>}
      </>}
      {!!data.issues.length && <div><span>质量提示</span><strong>{data.issues.length.toLocaleString()}</strong></div>}
    </div>}
    {data && !visibleCount && (query || exceptions || runId) && <p role="status">没有匹配的记录</p>}
    {visibleCount > 0 && <Card className="table-card import-table-card">
      <div className="table-scroll"><Table className={quality?'data-table issue-groups':showRuns?'data-table run-list':'data-table'}>
        <thead>{quality ? <tr><th>质量提示与批次</th><th>来源类型</th><th>级别</th><th className="numeric">涉及记录合计</th><th>处理建议（仅供参考）</th></tr>
          : showRuns ? <tr><th>来源</th><th>完成时间</th><th>导入状态</th><th>质量检查 <Info label="质量检查说明">导入已完成的批次仍可能有质量提示。</Info></th><th className="numeric">接收</th><th className="numeric">未接收</th><th><span className="sr-only">操作</span></th></tr>
          : <tr><th>来源</th><th>类型</th></tr>}</thead>
        <tbody>{quality ? groups.slice(windowStart,pageEnd).map(({items,kind,affected}) => {
          const issue=items[0];
          return <tr key={issue.id}>
            <td><details open={expanded.includes(issue.id)} onToggle={e=>{
              const open=e.currentTarget.open;
              setExpanded(ids=>ids.includes(issue.id)===open?ids:open?[...ids,issue.id]:ids.filter(id=>id!==issue.id));
            }}><summary>{issueTitle(issue)} · {items.length} 条</summary>
              <ul>{items.map(item=><li key={item.id}>
                <button type="button" className="table-text-button" title={sourcePath(runFor(item.run_id))} onClick={()=>setDetail(item)}>
                  {item.run_id!=null?'批次 '+item.run_id:'检查 '+item.id} · {numberLabel(item.affected)||'—'}
                </button>
                {item.run_id!=null && <Button variant="ghost" onClick={()=>link('sources',item.run_id)}>查看批次</Button>}
              </li>)}</ul>
            </details></td>
            <td>{kinds[kind] || kind || '—'}</td>
            <td>{issue.severity && <Badge tone={issue.severity==='error'?'red':'amber'}>{severityLabels[issue.severity]||issue.severity}</Badge>}</td>
            <td className="numeric">{numberLabel(affected)||'—'}</td>
            <td className="ev-advice">{repairAdvice(issue)}</td>
          </tr>;
        }) : showRuns ? visibleRuns.slice(windowStart,pageEnd).map(run => <tr key={run.run_id}>
          <td className="source-file"><small>{kinds[sources.get(run.source_id)?.kind || ''] || sources.get(run.source_id)?.kind}</small> <button type="button" className="table-text-button" title={sourcePath(run)} onClick={() => setDetail(run)}>批次 {run.run_id}</button></td>
          <td>{run.finished_at && Number.isFinite(Date.parse(run.finished_at))?new Date(run.finished_at).toLocaleString('zh-CN',{hour12:false}):run.finished_at||'—'}</td>
          <td>{run.status && <Badge tone={run.status === 'SUCCESS' ? 'green' : run.status === 'FAILED' ? 'red' : 'amber'}>{runLabels[run.status] || run.status}</Badge>}</td>
          <td>{issueForRun(run.run_id).length?<button className="text-link" onClick={()=>link('quality',run.run_id)}>{issueForRun(run.run_id).length} 条提示</button>:errors.length?'—':'暂无提示'}</td>
          <td className="numeric">{numberLabel(run.accepted_records)}</td><td className="numeric">{numberLabel(run.rejected_records)||"—"}</td>
          <td><Button variant="ghost" title="查看批次和质量提示" onClick={() => setDetail(run)}>查看批次</Button></td>
        </tr>) : visibleSources.slice(windowStart,pageEnd).map(source => <tr key={source.source_id}><td className="source-file" title={source.relative_path || source.source_id}>{fileName(source.relative_path || source.source_id)}</td><td>{kinds[source.kind] || source.kind}</td></tr>)}</tbody>
      </Table></div>
      <div className="table-footer"><span>{visibleCount.toLocaleString()} 项</span>{pageCount > 1 && <div><Button disabled={!current} onClick={() => setPage(current-1)}>上一页</Button><span>{current+1} / {pageCount}</span><Button disabled={current+1>=pageCount} onClick={() => setPage(current+1)}>下一页</Button></div>}</div>
    </Card>}
    {detail && <Modal title={'rule_id' in detail ? '质量详情' : '导入批次'} onClose={() => setDetail(undefined)}>
      {'rule_id' in detail && detail.run_id!==undefined && runFor(detail.run_id) &&
        <Button onClick={()=>setDetail(runFor(detail.run_id!))}>查看关联批次</Button>}
      <dl className="key-values">
        {sourcePath('rule_id' in detail ? runFor(detail.run_id) : detail) && <div><dt>来源</dt><dd>{sourcePath('rule_id' in detail ? runFor(detail.run_id) : detail)}</dd></div>}
        {detail.run_id !== undefined && <div><dt>批次</dt><dd>{detail.run_id}</dd></div>}
        {'rule_id' in detail ? <>{repairAdvice(detail) && <div><dt>修复建议</dt><dd>{repairAdvice(detail)}</dd></div>}{detail.rule_id && <div><dt>质量提示</dt><dd>{issueTitle(detail)}</dd></div>}{detail.affected !== undefined && <div><dt>涉及记录</dt><dd>{numberLabel(detail.affected)}</dd></div>}</>
          : <>{detail.status && <div><dt>状态</dt><dd>{runLabels[detail.status] || detail.status}</dd></div>}{detail.input_records !== undefined && <div><dt>输入记录</dt><dd>{numberLabel(detail.input_records)}</dd></div>}{detail.accepted_records !== undefined && detail.rejected_records !== undefined ? <div><dt>接收 / 拒收</dt><dd>{numberLabel(detail.accepted_records)} / {numberLabel(detail.rejected_records)}</dd></div> : <>{detail.accepted_records !== undefined && <div><dt>接收</dt><dd>{numberLabel(detail.accepted_records)}</dd></div>}{detail.rejected_records !== undefined && <div><dt>拒收</dt><dd>{numberLabel(detail.rejected_records)}</dd></div>}</>}{detail.finished_at && <div><dt>完成时间</dt><dd>{detail.finished_at}</dd></div>}</>}
      </dl>
      {origin && <RecordSource {...origin}/>}
      {'rule_id' in detail && detail.details && <details><summary>原始检查结果</summary><pre className="source-detail-text">{detail.details}</pre></details>}
      {!('rule_id' in detail) && issueForRun(detail.run_id).length > 0 && <ul className="run-issues">{issueForRun(detail.run_id).map(issue => <li key={issue.id}><button type="button" onClick={() => setDetail(issue)}>{issueTitle(issue)}</button></li>)}</ul>}
    </Modal>}
  </div>;
}

export default function Quality():React.ReactElement {
  const [hash,setHash]=useState(location.hash);
  const tab = new URLSearchParams(hash.split('?')[1]).get('tab')==='quality'?'quality':'sources';
  useEffect(()=>{
    const sync=()=>setHash(location.hash);
    window.addEventListener('hashchange',sync);
    return ()=>window.removeEventListener('hashchange',sync);
  },[]);
  return <><PageHead title="数据管理"/><Tabs items={[{id:'sources',label:'导入批次'},{id:'quality',label:'质量检查'}]} value={tab} onChange={next=>{history.replaceState({...history.state,searchReturn:window.scrollY},'');location.hash='/quality?tab='+next;}}/><ImportRecords key={hash} quality={tab === 'quality'}/></>;
}
