import { useEffect, useState } from 'react';
import { Button, Info, Modal } from '../../components/ui';
import { NativeSelect } from '../../components/ui/native-select';
import { useApp } from '../../state/AppContext';
import { layoutKey, readLayout, saveLayout } from './layouts';
import type { DashboardWidgetId } from './widgets';

export default function Layouts({widgets,apply}:{widgets:DashboardWidgetId[];apply:(ids:DashboardWidgetId[])=>void}) {
  const {user,notify}=useApp();
  const [key,setKey]=useState('');
  const [slot,select]=useState(1);
  const [action,setAction]=useState<'replace'|'apply'>();
  const [saved,setSaved]=useState<DashboardWidgetId[]>();
  const [error,fail]=useState(false);
  useEffect(()=>{
    let current=true;
    setKey('');setSaved(undefined);fail(false);
    layoutKey(user?.username,slot).then(k=>{
      if(!current) return;
      setSaved(readLayout(k));setKey(k);
    }).catch(()=>{ if(current) fail(true); });
    return ()=>{ current=false; };
  },[slot,user]);
  function save(){
    try {
      const ids=saveLayout(key,widgets);
      setSaved(ids);notify('已在本机保存布局 '+slot);
    } catch { notify('无法保存到当前浏览器','error'); }
    setAction(undefined);
  }
  return <div className="ev-switch ev-layouts">
    <NativeSelect aria-label="本机布局" value={slot} onChange={e=>select(Number(e.target.value))}>
      {[1,2,3].map(id=><option key={id} value={id}>本机布局 {id}</option>)}</NativeSelect>
    <Button disabled={!key} onClick={()=>saved?setAction('replace'):save()}>保存当前布局</Button>
    {saved && <Button disabled={!key} onClick={()=>setAction('apply')}>应用布局（{saved.length}）</Button>}
    <Info label="本机布局说明">每个登录名和访客在此浏览器各有三组布局，记录卡片种类和顺序。当前看板偏好仍由浏览器共享，不会保存行情或登录凭证。</Info>
    {error && <span role="status">当前浏览器无法访问本机布局</span>}
    {action && <Modal title={action==='replace'?'覆盖本机布局 '+slot+'？':'替换当前看板布局？'} onClose={()=>setAction(undefined)}
      footer={<><Button onClick={()=>setAction(undefined)}>取消</Button><Button variant="primary" onClick={()=>{
        if(action==='replace') save();
        else if(saved){ apply(saved);setAction(undefined);notify('已应用布局 '+slot); }
      }}>确认</Button></>}>
      <p>{action==='replace'?'保存后将覆盖这组卡片配置。':'当前卡片和排序会替换为本机布局 '+slot+'。'}</p>
    </Modal>}
  </div>;
}
