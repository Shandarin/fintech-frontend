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
  assert.deepEqual(state.widgets.filter(id=>id.startsWith('regime-')), ['regime-a-share','regime-bond','regime-commodity','regime-global']);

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
  assert.equal(dashboard.closeReturn([{value:'100',daily_return:null},{value:'110',daily_return:null}]), 110/100-1);
  assert.equal(dashboard.closeReturn([{value:'0',daily_return:null},{value:'110',daily_return:null}]), null);
  assert.equal(dashboard.closeReturn([{value:'100',daily_return:null}]), null);
  localStore();
  const state = storage.readState(); state.benchmarks = ['上证指数','标普500'];
  storage.writeState(state); assert.deepEqual(storage.readState().benchmarks,state.benchmarks);
  state.benchmarks = []; storage.writeState(state); assert.deepEqual(storage.readState().benchmarks,[]);
});

test('wide and narrow cards stack independently while full-width cards keep their place',()=>{
  const {dashboardColumns}=require('../.test-build/src/features/dashboard/widgets.js');
  const sizes={benchmarks:'wide',monitoring:'narrow',documents:'wide',shortcuts:'narrow',tools:'full',intraday:'wide'};
  assert.deepEqual(dashboardColumns(Object.keys(sizes),id=>sizes[id]),[
    {wide:['benchmarks','documents'],narrow:['monitoring','shortcuts']},
    {full:'tools',wide:[],narrow:[]},{wide:['intraday'],narrow:[]}
  ]);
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
