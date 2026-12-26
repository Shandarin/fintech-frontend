import { useCallback, useMemo, useState, useLayoutEffect, useRef } from 'react';
import { Button, Modal } from '../../components/ui';
import { Input } from '../../components/ui/input';
import { Icon } from '../../components/Icon';
import { useApp } from '../../state/AppContext';
import { board, dockGrid, type Board } from './grid';
import { DASHBOARD_WIDGETS, sanitizeDashboardWidgets, shiftDashboardWidget, type DashboardWidgetId } from './widgets';

export function useBoard(){
  const {state,update}=useApp();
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
  function finish(){
    update(s=>({...s,widgets:current.ids,dashboardGrid:current.cells,dashboardDock:current.dock}));
    setSteps([]);
  }
  function move(id:DashboardWidgetId,delta:-1|1){
    const ids=shiftDashboardWidget(current.ids,id,delta);
    const other=current.ids[current.ids.indexOf(id)+delta];
    const dock=desktop && other ? dockGrid(current.cells,current.dock??dockGrid(current.cells),[id,other]) : current.dock;
    change(board(ids,current.cells,dock));
  }
  return {current,editing,containerRef,desktop,picker,setPicker,
    start:()=>setSteps([saved]),cancel:()=>setSteps([]),canUndo:steps.length>1,
    undo:()=>setSteps(prev=>prev.slice(0,-1)),finish,change,move};
}

function category(id:DashboardWidgetId){
  if(id.startsWith('regime-')||id==='tools')return '研究';
  if(id==='documents')return '资讯';
  if(id==='monitoring')return '监控';
  return '行情';
}
export function WidgetPicker({ids,toggle,close}:{ids:DashboardWidgetId[];toggle:(id:DashboardWidgetId)=>void;close:()=>void}){
  const [query,setQuery]=useState('');
  const [group,setGroup]=useState('全部');
  const items=DASHBOARD_WIDGETS.filter(w=>(group==='全部'||category(w.id)===group)&&w.title.toLowerCase().includes(query.trim().toLowerCase()));
  return <Modal drawer title="添加卡片" onClose={close} footer={<Button variant="primary" onClick={close}>返回看板</Button>}>
    <Input aria-label="搜索卡片" placeholder="搜索卡片" value={query} onChange={e=>setQuery(e.target.value)}/>
    <div className="segments board-categories">{['全部','行情','研究','资讯','监控'].map(name=>
      <button key={name} className={group===name?'active':''} aria-pressed={group===name} onClick={()=>setGroup(name)}>{name}</button>)}</div>
    <div className="dashboard-picker">{items.map(w=>{
      const active=ids.includes(w.id);
      return <button key={w.id} type="button" className={'dashboard-picker-item'+(active?' is-added':'')} aria-pressed={active}
        aria-label={(active?'移除':'添加')+w.title+'卡片'} onClick={()=>toggle(w.id)}>
        <Icon name={w.icon} size={18}/><span>{w.title}</span><Icon name={active?'check':'plus'} size={16}/>
      </button>;
    })}</div>
    {!items.length&&<p role="status">未找到匹配卡片</p>}
  </Modal>;
}
