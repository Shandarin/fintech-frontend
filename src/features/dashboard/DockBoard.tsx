import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { DockviewReact, themeLight, type DockviewApi, type IDockviewHeaderActionsProps, type IDockviewPanelHeaderProps, type IDockviewPanelProps } from 'dockview-react';
import { ChartHeight, WidgetActions, type WidgetProps } from './DashboardWidget';
import { dockGrid, type Board } from './grid';
import { DASHBOARD_WIDGETS, type DashboardWidgetId } from './widgets';

type Props = {
  board: Board;
  visible: DashboardWidgetId[];
  editing: boolean;
  change: (next: Board)=>void;
  render: (id: DashboardWidgetId)=>ReactElement<WidgetProps>|null;
};
const Cards = createContext(new Map<string,WidgetProps>());
function Content({api}:IDockviewPanelProps) {
  const widget=useContext(Cards).get(api.id);
  const [height,setHeight]=useState(api.height);
  useLayoutEffect(()=>{
    if(api.id!=='performance') return;
    setHeight(api.height);
    const subscription=api.onDidDimensionsChange(e=>setHeight(e.height));
    return ()=>subscription.dispose();
  },[api]);
  return <div className="dashboard-widget board-cell" data-widget-id={api.id} inert={widget?.editing}>
    <ChartHeight.Provider value={Math.max(100,height-52)}>{widget?.children}</ChartHeight.Provider>
  </div>;
}
function Actions({activePanel}:IDockviewHeaderActionsProps) {
  const widget=useContext(Cards).get(activePanel?.id??'');
  return widget ? <WidgetActions {...widget}/> : null;
}
function Title({api}:IDockviewPanelHeaderProps) {
  return <span className="board-title">{api.title}</span>;
}
const components={widget:Content};

export default function DockBoard({board,visible,editing,render,change}:Props) {
  const [api,setApi]=useState<DockviewApi>();
  const applied=useRef<Board|null>(null);

  const cards=new Map<string,WidgetProps>();
  for (const id of visible) {
    const card=render(id);
    if (card) cards.set(id,card.props);
  }
  const cells=board.cells.filter(c=>visible.includes(c.i));
  const grid=dockGrid(cells,board.dock);
  useLayoutEffect(()=>{
    if (!api || applied.current===board) return;
    applied.current=board;
    const panels=Object.fromEntries(DASHBOARD_WIDGETS.filter(w=>visible.includes(w.id)).map(w=>[w.id,{
      id:w.id,title:cards.get(w.id)?.title??w.title,contentComponent:'widget',minimumHeight:96,minimumWidth:190
    }]));
    api.fromJSON({grid,panels});
  },[api,board,grid,visible]);

  useLayoutEffect(()=>{
    if (!api || !editing) return;
    let resizing=false;
    let last=JSON.stringify(dockGrid(board.cells,api.toJSON().grid));
    function capture() {
      if (!api || api.panels.length!==board.ids.length) return;
      const next=dockGrid(board.cells,api.toJSON().grid);
      const key=JSON.stringify(next);
      if (key===last) return;
      last=key;
      const updated={...board,dock:next};
      applied.current=updated;
      change(updated);
    }
    const listener=api.onDidLayoutChange(({reasons})=>{
      if (!resizing && (reasons.has('structure') || reasons.has('activePanel'))) capture();
    });
    function down(e:PointerEvent) {
      resizing=e.target instanceof Element && !!e.target.closest('.market-board .dv-sash');
    }
    function up() {
      if (resizing) capture();
      resizing=false;
    }
    window.addEventListener('pointerdown',down,true);
    window.addEventListener('pointerup',up);
    return ()=>{
      listener.dispose();
      window.removeEventListener('pointerdown',down,true);
      window.removeEventListener('pointerup',up);
    };
  },[api,editing,board,change]);
  return <Cards.Provider value={cards}>
    <div className="board-dock" style={{height:grid.height}}>
      <DockviewReact theme={themeLight} components={components} defaultTabComponent={Title}
        rightHeaderActionsComponent={Actions} disableFloatingGroups disableDnd={!editing}
        locked={!editing} onReady={event=>setApi(event.api)}/>
    </div>
  </Cards.Provider>;
}
