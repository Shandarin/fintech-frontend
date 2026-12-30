const {closeReturn}=require('../.test-build/src/features/market/quotes.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const dashboard = require('../.test-build/src/features/dashboard/widgets.js');
const storage = require('../.test-build/src/lib/storage.js');

function localStore(initial = {}) {
  const values = new Map(Object.entries(initial));
  global.localStorage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: key => values.delete(key),
  };
  return values;
}
test('dashboard widgets: safe IDs, stable insertion and no duplicates', () => {
  assert.deepEqual(dashboard.sanitizeDashboardWidgets(['documents','bad',{},'documents','tools']),['documents','tools']);
  assert.deepEqual(dashboard.addDashboardWidget(['documents'], 'documents'),['documents']);
  assert.deepEqual(dashboard.addDashboardWidget(['documents'], 'tools'),['documents','tools']);
  assert.deepEqual(dashboard.removeDashboardWidget(['documents','tools'], 'documents'),['tools']);
  assert.deepEqual(dashboard.addDashboardWidget([], 'unregistered'),[]);
});
test('dashboard widgets: drag drop and accessible keyboard reordering', () => {
  const cards = ['regime-a-share','regime-bond','regime-commodity','regime-global'];
  const input = ['benchmarks','performance',...cards,'documents'];
  assert.deepEqual(dashboard.sanitizeDashboardWidgets(['benchmarks','performance','regime','regime-bond','documents']), input);
  assert.deepEqual(dashboard.sanitizeDashboardWidgets(['regime-global','regime','regime']), ['regime-global',...cards.slice(0,3)]);
  assert.deepEqual(dashboard.moveDashboardWidget(input,'documents','performance'),['benchmarks','documents','performance',...cards]);
  assert.deepEqual(dashboard.shiftDashboardWidget(input,'performance',1),['benchmarks','regime-a-share','performance',...cards.slice(1),'documents']);
  assert.deepEqual(dashboard.shiftDashboardWidget(input,'performance',-1),['performance','benchmarks',...cards,'documents']);
  assert.deepEqual(dashboard.shiftDashboardWidget(input,'benchmarks',-1),input);
  assert.deepEqual(dashboard.moveDashboardWidget(input,'unknown','regime-a-share'),input);
});
test('dashboard preferences: ignore retired demo cards and preserve a deliberate empty dashboard', () => {
  localStore({ [storage.STORAGE_KEY]: JSON.stringify({schema:2,widgets:['trend','state','heatmap','alerts'],prefs:{compact:true,positiveGreen:true}}) });
  const migrated = storage.readState();
  assert.deepEqual(migrated.widgets,dashboard.DEFAULT_DASHBOARD_WIDGETS);
  assert.equal(migrated.prefs.compact,true);
  assert.equal(migrated.prefs.positiveGreen,true);
  migrated.widgets = [];
  assert.equal(storage.writeState(migrated),true);
  assert.deepEqual(storage.readState().widgets,[]);
  const saved = JSON.parse(global.localStorage.getItem(storage.STORAGE_KEY));
  assert.equal(saved.dashboardVersion,3);
  assert(!saved.users && !saved.alerts && !saved.sessionUserId);
});
test('dashboard preferences: upgrade the stored old default once', () => {
  const oldDefault = ['benchmarks','performance','regime','documents','shortcuts'];
  localStore({ [storage.STORAGE_KEY]: JSON.stringify({dashboardVersion:1,widgets:oldDefault}) });
  const state = storage.readState();
  assert.deepEqual(state.widgets,dashboard.DEFAULT_DASHBOARD_WIDGETS);
  assert.deepEqual(state.widgets.filter(id=>id.startsWith('regime-')), ['regime-overview']);

  state.widgets = oldDefault;
  state.watchlist = ['asset-1'];
  state.watchGroups = [{ name: 'Custom', ids: ['asset-1'] }];
  assert.equal(storage.writeState(state),true);
  assert.deepEqual(storage.readState().widgets,dashboard.sanitizeDashboardWidgets(oldDefault));
  assert.deepEqual(storage.readState().watchGroups, state.watchGroups);
});
test('dashboard preferences: selected IDs and order survive reload, malformed IDs ignored', () => {
  localStore();
  const starting = storage.readState();
  assert.deepEqual(starting.widgets, dashboard.DEFAULT_DASHBOARD_WIDGETS);
  assert.deepEqual(starting.widgets.slice(0,3), ['benchmarks','realtime-watchlist','monitoring']);
  starting.widgets = ['tools','documents','benchmarks'];
  storage.writeState(starting);
  assert.deepEqual(storage.readState().widgets,['tools','documents','benchmarks']);
  global.localStorage.setItem(storage.STORAGE_KEY, JSON.stringify({dashboardVersion:1,widgets:['tools',null,'nope','tools','shortcuts']}));
  assert.deepEqual(storage.readState().widgets,['tools','shortcuts']);
});

test('index panel spans grow at three and six cards; returns use previous close', () => {
  assert.deepEqual([1,2,3,4,5,6,12].map(dashboard.benchmarkSpan), ['narrow','narrow','wide','wide','wide','full','full']);
  assert.equal(closeReturn([{value:'100',daily_return:null},{value:'110',daily_return:null}]), 110/100-1);
  assert.equal(closeReturn([{value:'0',daily_return:null},{value:'110',daily_return:null}]), null);
  assert.equal(closeReturn([{value:'100',daily_return:null}]), null);
  localStore();
  const state = storage.readState(); state.benchmarks = ['上证指数','标普500'];
  storage.writeState(state); assert.deepEqual(storage.readState().benchmarks,state.benchmarks);
  state.benchmarks = []; storage.writeState(state); assert.deepEqual(storage.readState().benchmarks,[]);
});

test('legacy cards gain valid non-overlapping cells and saved geometry survives reload',()=>{
  const {board}=require('../.test-build/src/features/dashboard/grid.js');
  const ids=['benchmarks','realtime-watchlist','monitoring','tools'];
  const cells=board(ids).cells;
  assert.deepEqual(cells.map(c=>[c.x,c.y,c.w]),[[0,0,12],[0,5,8],[8,5,4],[0,13,12]]);
  assert.deepEqual(board(ids,[{...cells[0],w:100}, {...cells[1],y:0}]).cells,cells);
  const map=localStore({[storage.STORAGE_KEY]:JSON.stringify({dashboardVersion:3,widgets:ids})});
  const state=storage.readState();
  assert.deepEqual(state.widgets,ids);
  state.dashboardGrid[3].h=7;
  storage.writeState(state);
  assert.equal(storage.readState().dashboardGrid[3].h,7);
  const {saveLayout,readBoard}=require('../.test-build/src/features/dashboard/layouts.js');
  map.set('slot',JSON.stringify(ids));
  assert.deepEqual(readBoard('slot').cells,cells);
  saveLayout('slot',ids,state.dashboardGrid);
  assert.deepEqual(readBoard('slot').cells,state.dashboardGrid);
});

test('local template slots isolate names and persist only widget IDs, including the empty layout',async()=>{
  const {layoutKey,readLayout,saveLayout}=require('../.test-build/src/features/dashboard/layouts.js');
  const map=localStore();
  const key=await layoutKey('sample-member',1);
  assert(!key.includes('sample-member'));
  saveLayout(key,['not-a-widget','documents','documents']);
  assert.equal(map.get(key),'["documents"]');
  assert.deepEqual(readLayout(key),['documents']);
  assert.equal(readLayout(await layoutKey(undefined,1)),undefined);
  assert.equal(readLayout(await layoutKey('sample-member',2)),undefined);
  assert.equal(readLayout(await layoutKey('other',1)),undefined);
  await assert.rejects(()=>layoutKey('other',4));
  saveLayout(key,[]);
  assert.deepEqual(readLayout(key),[]);
  map.set(key,'["bogus"]');
  assert.equal(readLayout(key),undefined);
});

test('Dockview: preserve tab groups, strip unknown views, compact hidden rows and restore slots',()=>{
  const {board,dockGrid}=require('../.test-build/src/features/dashboard/grid.js');
  const {saveLayout,readBoard}=require('../.test-build/src/features/dashboard/layouts.js');
  const ids=['benchmarks','realtime-watchlist','monitoring'];
  const {cells}=board(ids);
  const dock=dockGrid(cells);
  assert.equal(dock.height,364);
  assert.equal(dockGrid(cells.slice(1),dock).height,224);
  dock.root.data[1]={type:'leaf',size:224,data:{id:'x',views:['unknown',ids[1],ids[2],ids[2]],activeView:ids[2]}};
  const clean=dockGrid(cells,dock);
  assert.deepEqual(clean.root.data[1].data.views,ids.slice(1));
  assert.equal(clean.root.data[1].data.activeView,ids[2]);
  assert.equal(dockGrid(cells,clean,[ids[0],ids[1]]).root.data[0].data.activeView,ids[1]);
  localStore({});
  saveLayout('slot',ids,cells,dock);
  assert.deepEqual(readBoard('slot').dock,clean);
  assert.equal(board([...ids,'tools'],cells,clean).dock.root.data.length,3);
});

test('private watchlists and groups never fall back to another user or visitor',()=>{
  localStore({});
  const guest=storage.readState();
  guest.watchlist=['visitor'];
  storage.writeState(guest);
  const member=storage.readState('alice');
  assert.deepEqual(member.watchlist,[]);
  member.watchlist=['personal'];
  member.watchGroups=[{name:'group',ids:member.watchlist}];
  storage.writeState(member,'alice');
  assert.deepEqual(storage.readState('alice').watchGroups,member.watchGroups);
  assert.deepEqual(storage.readState('bob').watchlist,[]);
  assert.deepEqual(storage.readState().watchlist,['visitor']);
});

test('group only the unchanged four-market default, preserving custom layouts',()=>{
  const widgets=['benchmarks','realtime-watchlist','monitoring','performance','regime-a-share','regime-bond','regime-commodity','regime-global','documents'];
  const read=opts=>{
    localStore({[storage.STORAGE_KEY]:JSON.stringify({dashboardVersion:3,widgets,...opts})});
    return storage.readState();
  };
  assert.deepEqual(read({}).widgets,dashboard.DEFAULT_DASHBOARD_WIDGETS);
  assert.deepEqual(read({dashboardGrid:[{i:'benchmarks',x:0,y:0,w:12,h:7}]}).widgets,widgets);
  assert.deepEqual(read({widgets:widgets.slice(1)}).widgets,widgets.slice(1));
});

test('upgrade the chart-first default but preserve explicit watchlist removal',()=>{
  const {board}=require('../.test-build/src/features/dashboard/grid.js');
  const previous=['benchmarks','performance','regime-overview','realtime-watchlist','monitoring','documents'];
  for(const widgets of [previous,previous.filter(id=>id!=='realtime-watchlist')]){
    localStore({[storage.STORAGE_KEY]:JSON.stringify({dashboardVersion:3,widgets,dashboardGrid:board(widgets).cells})});
    const state=storage.readState();
    assert.deepEqual(state.widgets,widgets===previous?dashboard.DEFAULT_DASHBOARD_WIDGETS:widgets);
    if(widgets===previous)assert.equal(state.dashboardGrid[1].i,'realtime-watchlist');
  }
});

test('guest stocks initialize once and never become a personal watchlist',()=>{
  localStore({[storage.STORAGE_KEY]:JSON.stringify({watchlist:[]})});
  const guest=storage.readState();
  assert.equal(guest.watchlist.length,10);
  assert.ok(guest.watchlist.every(id=>id.startsWith('EQUITY:')));
  assert.deepEqual(storage.readState('alice').watchlist,[]);
  guest.watchlist=[];
  storage.writeState(guest);
  assert.deepEqual(storage.readState().watchlist,[]);
});
