import { Input } from '../components/ui/input';
import { NativeSelect } from '../components/ui/native-select';
import React, { useEffect, useState } from 'react';
import { Button, Card, Field, Info, PageHead } from '../components/ui';
import RecordSource from '../components/RecordSource';

type Domain = 'market' | 'indicator' | 'document' | 'social';
function fromLink(){
  const q=new URLSearchParams(location.hash.split('?')[1]);
  const domain=q.get('domain');
  const recordId=q.get('id')?.trim();
  if(!recordId || /^\.{1,2}$/.test(recordId) || !['market','indicator','document','social'].includes(domain||''))return;
  return {domain:domain as Domain,recordId};
}
export default function Lineage() {
  const [selection,setSelection]=useState(fromLink);
  const [domain,setDomain]=useState<Domain>(selection?.domain??'market');
  const [recordId,setRecordId]=useState(selection?.recordId??'');
  useEffect(()=>{
    const sync=()=>{
      const next=fromLink();
      setSelection(next);
      setDomain(next?.domain??'market');
      setRecordId(next?.recordId??'');
    };
    window.addEventListener('hashchange',sync);
    return ()=>window.removeEventListener('hashchange',sync);
  },[]);
  const [revision,retry]=useState(0);
  return <>
    <PageHead title="数据溯源" actions={<a className="text-link" href="#/regimes?tab=evidence&view=trace">回放输入溯源</a>}/>
    <Card className="lineage-lookup-card">
      <div className="comparison-tools">
        <a href="#/data?tab=history&detail=data" className="text-link">去行情选记录</a>
        <a href="#/data?tab=macro" className="text-link">选择宏观指标</a>
        <a href="#/data?tab=news" className="text-link">选择资讯</a>
        <small>在记录详情中选择“查看来源”，即可直接打开数据溯源。</small>
      </div>
      <details open={!selection}><summary>手动查询</summary>
      <form className="lineage-lookup" onSubmit={e => {
        e.preventDefault();
        const id=recordId.trim();
        if(!id || /^\.{1,2}$/.test(id)) return;
        history.replaceState(history.state,'','#/lineage?'+new URLSearchParams({domain,id}));
        setSelection({domain,recordId:id});retry(n=>n+1);
      }}>
        <Field label="数据类型"><NativeSelect value={domain} onChange={e => { setDomain(e.target.value as Domain); }}><option value="market">行情</option><option value="indicator">宏观指标</option><option value="document">资讯研报</option><option value="social">社交数据</option></NativeSelect></Field>
        <Field label="记录编号"><Input value={recordId} autoComplete="off" onChange={e => { setRecordId(e.target.value); }} required/></Field>
        <Button type="submit" variant="primary" icon="search" disabled={!recordId.trim() || /^\.{1,2}$/.test(recordId.trim())}>查询来源</Button>
        <Info label="如何查找来源">也可在行情、指标或研报详情中直接选择“查看来源”。</Info>
      </form></details>
    </Card>
    {selection && <RecordSource key={JSON.stringify([selection.domain,selection.recordId,revision])} domain={selection.domain} recordId={selection.recordId} initialOpen/>}
  </>;
}
