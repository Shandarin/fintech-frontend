import { LoginButton } from '../../components/AccountPanel';
import { useCallback, useMemo, useState, useLayoutEffect, useRef } from 'react';
import { Button, Modal } from '../../components/ui';
import { Input } from '../../components/ui/input';
import { Icon } from '../../components/Icon';
import { useApp } from '../../state/AppContext';
import { board, dockGrid, type Board } from './grid';
import { DASHBOARD_WIDGETS, sanitizeDashboardWidgets, shiftDashboardWidget, type DashboardWidgetId } from './widgets';

export function useBoard(){
  const {state,update,notify}=useApp();
  const saved=useMemo(()=>board(sanitizeDashboardWidgets(state.widgets),state.dashboardGrid,state.dashboardDock),[state.widgets,state.dashboardGrid,state.dashboardDock]);
  const [steps,setSteps]=useState<Board[]>([]);
  const [picker,setPicker]=useState(false);
  const current=steps.at(-1)??saved;
  const editing=steps.length>0;
  const containerRef=useRef<HTMLDivElement>(null);
  const [desktop,setDesktop]=useState(false);
  useLayoutEffect(()=>{
    const element=containerRef.current!;
    const resize=()=>setDesktop(element.clientWidth>=840);
    resize();
    const observer=new ResizeObserver(resize);
    observer.observe(element);
    return ()=>observer.disconnect();
  },[]);
  const change=useCallback((next:Board)=>{
    setSteps(prev=>[...prev.slice(-30),next]);
  },[]);
  function save(next:Board){
    update(s=>({...s,widgets:next.ids,dashboardGrid:next.cells,dashboardDock:next.dock}));
    setSteps([]);setPicker(false);
    notify('看板布局已更新');
  }
  function move(id:DashboardWidgetId,delta:-1|1){
    const ids=shiftDashboardWidget(current.ids,id,delta);
    const other=current.ids[current.ids.indexOf(id)+delta];
    const dock=desktop && other ? dockGrid(current.cells,current.dock??dockGrid(current.cells),[id,other]) : current.dock;
    change(board(ids,current.cells,dock));
  }
  return {current,editing,containerRef,desktop,picker,setPicker,
    start:()=>setSteps([saved]),cancel:()=>setSteps([]),canUndo:steps.length>1,
    undo:()=>setSteps(prev=>prev.slice(0,-1)),finish:()=>save(current),save,change,move};
}

function category(id:DashboardWidgetId){
  if(id.startsWith('regime-')||id==='tools')return '研究';
  if(id==='documents')return '资讯';
  if(id==='monitoring')return '监控';
  return '行情';
}
export function WidgetPicker({ids,toggle,close,editing}:{editing:boolean;ids:DashboardWidgetId[];toggle:(id:DashboardWidgetId)=>void;close:()=>void}){
  const {user}=useApp();
  const [query,setQuery]=useState('');
  const [group,setGroup]=useState('全部');
  const items=DASHBOARD_WIDGETS.filter(w=>(group==='全部'||category(w.id)===group)&&w.title.toLowerCase().includes(query.trim().toLowerCase()));
  const added=items.filter(w=>ids.includes(w.id));
  const lockedIntraday=!user?.permissions.includes('market:read');
  const choices=items.filter(w=>!ids.includes(w.id)).sort((a,b)=>lockedIntraday?Number(a.id==='intraday')-Number(b.id==='intraday'):0);
  function list(rows:typeof items,active:boolean){
    return <div className="dashboard-picker">{rows.map(w=>{
      const restricted=w.id==='intraday' && lockedIntraday;
      const locked=active?!editing:restricted;
      return <button key={w.id} type="button" className={'dashboard-picker-item'+(active?' is-added':'')} disabled={locked}
        aria-label={(active?editing?'移除':'已添加':'添加')+w.title+'卡片'} onClick={()=>toggle(w.id)}>
        <Icon name={w.icon} size={18}/><span>{w.title}{restricted && <small>{user?'需实时行情权限':'需登录及实时行情权限'}</small>}</span>
        <Icon name={locked?(active?'check':'lock'):active?'minus':'plus'} size={16}/>
      </button>;
    })}</div>;
  }
  return <Modal drawer title="添加卡片" onClose={close} footer={<Button variant="primary" onClick={close}>返回看板</Button>}>
    <Input aria-label="搜索卡片" placeholder="搜索卡片" value={query} onChange={e=>setQuery(e.target.value)}/>
    <div className="segments board-categories">{['全部','行情','研究','资讯','监控'].map(name=>
      <button key={name} className={group===name?'active':''} aria-pressed={group===name} onClick={()=>setGroup(name)}>{name}</button>)}</div>
    {!user && choices.some(w=>w.id==='intraday') && <LoginButton>登录查看分时行情</LoginButton>}
    <small className="board-save-hint">{editing?'点击完成保存布局，取消放弃修改':'选择卡片后立即添加并保存'}</small>
    {list(choices,false)}
    {!!added.length && <details><summary>已添加（{added.length}）</summary>{list(added,true)}</details>}
    {!items.length&&<p role="status">未找到匹配卡片</p>}
  </Modal>;
}
