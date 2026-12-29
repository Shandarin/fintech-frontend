import { DASHBOARD_WIDGETS, type DashboardWidgetId } from './widgets';

export type Cell = {i:DashboardWidgetId; x:number; y:number; w:number; h:number};
export type Board = {ids:DashboardWidgetId[]; cells:Cell[]; dock?:Dock};

const heights:Partial<Record<DashboardWidgetId,number>> = {
  'regime-overview':13, benchmarks:5, performance:11, intraday:11, documents:10,
  'realtime-watchlist':8, monitoring:8, shortcuts:5, tools:4
};

// Rebuild missing geometry for older layouts. Never persist library callbacks or flags.
export function board(ids:DashboardWidgetId[], saved?:unknown, dock?:Dock):Board {
  const cells:Cell[]=[];
  for(const i of ids){
    const item=Array.isArray(saved) && saved.find(c=>c?.i===i);
    const valid=item && [item.x,item.y,item.w,item.h].every(Number.isInteger) &&
      item.x>=0 && item.y>=0 && item.y<500 && item.w>=4 && item.x+item.w<=12 && item.h>=4 && item.h<=24;
    if(valid && !cells.some(c=>c.x<item.x+item.w && c.x+c.w>item.x && c.y<item.y+item.h && c.y+c.h>item.y)){
      cells.push({i,x:item.x,y:item.y,w:item.w,h:item.h});
      continue;
    }
    const span=DASHBOARD_WIDGETS.find(w=>w.id===i)!.span;
    const w=i==='benchmarks'||span==='full'?12:span==='wide'?8:4;
    let x=0,y=Infinity;
    for(let col=0;col<=12-w;col++){
      const top=Math.max(0,...cells.filter(c=>c.x<col+w && c.x+c.w>col).map(c=>c.y+c.h));
      if(top<y){x=col;y=top;}
    }
    cells.push({i,x,y,w,h:heights[i]??11});
  }
  return {ids,cells,dock:dock && dockGrid(cells,dock)};
}

type Dock = import('dockview-react').SerializedDockview['grid'];
type Node = Dock['root'];
type Id = DashboardWidgetId;

// Migrate each uninterrupted row or column of the former 12-column grid.
function split(cells: Cell[], vertical = true, previousSingle = false): Node {
  const start = (c: Cell) => vertical ? c.y : c.x;
  const end = (c: Cell) => start(c) + (vertical ? c.h : c.w);
  const groups: Cell[][] = [];
  let edge = -1;
  for (const cell of [...cells].sort((a,b)=>start(a)-start(b))) {
    if (start(cell) >= edge) groups.push([]);
    groups.at(-1)!.push(cell);
    edge = Math.max(edge,end(cell));
  }
  // An interlocking grid has no exact split. Keep all cards in reading order.
  if (groups.length === 1 && previousSingle && cells.length > 1) {
    groups.splice(0,1,...cells.map(c=>[c]));
  }
  return {type:'branch',data:groups.map(group=>{
    const size=(Math.max(...group.map(end))-Math.min(...group.map(start)))*(vertical?28:100);
    const id=group[0].i;
    return group.length===1 ? {type:'leaf',size,data:{id,views:[id],activeView:id}}
      : {...split(group,!vertical,groups.length===1),size};
  })};
}

export function dockGrid(cells: Cell[], saved?: Dock, swap?: [Id,Id]): Dock {
  const rowHeight=(rows:Node[])=>rows.reduce((n,row)=>n+(row.size??0),0);
  const remaining = new Set(cells.map(c=>c.i));
  const rename=(id:string)=>swap && id===swap[0]?swap[1]:swap && id===swap[1]?swap[0]:id as Id;
  // Reconstruct only known local panels. Never restore component params or external windows.
  function visit(node:Node,depth=0):Node[] {
    if (!node || depth>24) return [];
    const size=Math.min(10000,Math.max(1,Number(node.size)||1));
    if (node.type==='branch' && Array.isArray(node.data)) {
      const data=node.data.flatMap(child=>visit(child,depth+1));
      return data.length?[{type:'branch',data,size}]:[];
    }
    if (node.type!=='leaf'||!node.data||Array.isArray(node.data)||!Array.isArray(node.data.views)) return [];
    const views=node.data.views.map(rename).filter(id=>remaining.delete(id));
    const active=rename(node.data.activeView??'');
    return views.length?[{type:'leaf',size,data:{id:views[0],views,activeView:views.includes(active)?active:views[0]}}]:[];
  }
  const root=saved && visit(saved.root)[0];
  if (!saved || !root || root.type!=='branch'|| !Array.isArray(root.data) ||
      !Number.isFinite(saved.width)||!Number.isFinite(saved.height)||saved.width<=0||saved.height<=0) {
    const root=split(cells);
    return {root,orientation:'VERTICAL' as Dock['orientation'],width:1200,
      height:Array.isArray(root.data)?rowHeight(root.data):0};
  }
  const horizontal=saved.orientation==='HORIZONTAL';
  let height=horizontal?Math.min(10000,saved.height):rowHeight(root.data);
  if (remaining.size) {
    const added=split(cells.filter(c=>remaining.has(c.i)));
    const rows=Array.isArray(added.data)?added.data:[];
    const data=horizontal?[{...root,size:height}]:root.data;
    height+=rowHeight(rows);
    return {root:{type:'branch',data:[...data,...rows]},height,width:saved.width,orientation:'VERTICAL' as Dock['orientation']};
  }
  return {root,height,width:saved.width,orientation:(horizontal?'HORIZONTAL':'VERTICAL') as Dock['orientation']};
}
