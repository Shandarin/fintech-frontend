const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sessionFromLogin, protectedRequest } = require('../.test-build/src/services/identity.js');
const { freshEvents, mergeEvents } = require('../.test-build/src/state/Monitoring.js');
const { datesFor, cellFor, parseWorkspace, historyRows } = require('../.test-build/src/features/replay/heatmap.js');
const { replayUpdate, incompleteReplay } = require('../.test-build/src/services/replayStream.js');

test('credential boundary rejects absent permissions, expired responses and untrusted request URLs', async () => {
  const fields = { access_token:'test', expires_at:new Date(Date.now()+60000).toISOString(), user:{ username:'name', role:'ANALYST', permissions:['monitoring:read'] } };
  assert.deepEqual(sessionFromLogin(fields).user, fields.user);
  assert.throws(() => sessionFromLogin({...fields, expires_at:'2020-01-01T00:00:00Z'}));
  assert.throws(() => sessionFromLogin({...fields, user:{...fields.user, permissions:null}}));
  await assert.rejects(() => protectedRequest('https://test.invalid/api/v1/monitoring/events', {}));
  await assert.rejects(() => protectedRequest('/api/v1/auth/login', {}));
});

function event(id, read = null) {
  return { id, kind:'DATA', title:'event', body:{}, created_at:'2026-04-20T00:00:00Z', read_at:read };
}
test('WS and REST compensation preserve exact event IDs across overlap, gaps and retransmission', () => {
  const a = '9007199254740993', b = '9007199254740995', c = '9007199254740996';
  const original = {items:[event(a)], unread:1, latest_id:a, next_cursor:''};
  const batch = [event(c,'2026-04-21'), event(a), event(b), event(b)];
  assert.deepEqual(freshEvents(batch, a).map(item => item.id), [b,c]);
  const next = mergeEvents(original,batch);
  assert.equal(next.unread,2);
  assert.equal(next.latest_id,c);
  assert.deepEqual(next.items.map(item => item.id), [c,b,a]);
  assert.strictEqual(mergeEvents(next,batch),next);
  assert.throws(() => freshEvents([event('bad')], a));
  assert.throws(() => freshEvents([event(3)], a));
});
test('live alert page keeps a cursor at the oldest displayed item when receiving bursts', () => {
  const next = mergeEvents({items:[],unread:0,latest_id:'0',next_cursor:''}, Array.from({length:107},(_,i)=> event(String(i+1))));
  assert.equal(next.items.length,50);
  assert.equal(next.next_cursor,'58');
  assert.equal(next.unread,107);
});

const session = {session_id:'S', model_id:'M', start_date:'2026-04-24', end_date:'2026-04-30'};
const row = {business_date:'2026-04-24', state_id:1, state_name:'中动量状态', close:'1.000', probabilities:[0.2,0.5,0.3]};
const history = {model:{ model_id:'M', asset_id:'A' }, session, rows:[row, {...row, business_date:'2026-04-30'}]};
test('comparison heatmap uses the union of observed dates, never fills a holiday or a gap with a neutral label', () => {
  const second = {...history, rows:[{...row,business_date:'2026-04-27'}]};
  assert.deepEqual(datesFor([history,second], false), ['2026-04-24','2026-04-27','2026-04-30']);
  assert.equal(datesFor([history,second], true).length,7);
  assert.deepEqual(datesFor([], true), []);
  assert.equal(cellFor(history,'2026-04-24').label,'震荡');
  assert.equal(cellFor(history,'2026-04-25').label,'周末休市');
  assert.equal(cellFor(history,'2026-04-27').label,'无记录');
  assert.equal(cellFor(history,'2026-05-01').label,'未覆盖');
  assert.equal(cellFor({...history,rows:[{...row,business_date:'2026-04-25'}]},'2026-04-25').label,'震荡');
});
test('workspace validates the selected day, model and session, preserves zero and never fabricates missing features', () => {
  const ws = { sessionId:'S', date:row.business_date, regime:{ eventId:'E', assetId:'A', modelId:'M', stateId:1, stateName:row.state_name, close:row.close, probabilities:row.probabilities },
    features:[{name:'a',value:0},{name:'b',value:null}], market:{assetId:'A',value:'1.0000',recordId:'R'}, unreadAlertCount:null };
  const result = parseWorkspace(ws, history, row);
  assert.equal(result.source.value,'1.0000');
  assert.deepEqual(result.features,[{name:'a',value:0}]);
  assert.equal(result.unread,undefined);
  assert.equal(parseWorkspace({...ws, unreadAlertCount:0},history,row).unread,0);
  assert.throws(() => parseWorkspace({...ws, date:'2026-04-28'},history,row));
  assert.throws(() => parseWorkspace({...ws, sessionId:'another'},history,row));
  assert.throws(() => parseWorkspace({...ws, regime:{...ws.regime,modelId:'another'}},history,row));
});
test('replay push deduplicates by event ID and refuses features from another day or session', () => {
  const event = {type:'regime_update', event_id:'E', item:{...row, event_id:'E', model_id:'M', session_id:'S'},
    features:{ session_id:'S',event_id:'E',business_date:row.business_date,features:{a:0} }};
  const seen = new Set();
  assert.equal(replayUpdate({type:'heartbeat'},session,seen),undefined);
  assert.equal(replayUpdate({...event,item:{...event.item, session_id:'bad'}},session,seen),undefined);
  assert.deepEqual(replayUpdate(event,session,seen).observation.features,{a:0});
  assert.equal(replayUpdate(event,session,seen),undefined);
  assert.equal(replayUpdate({...event,features:{...event.features,business_date:'2026-04-27'}},session,new Set()).observation,undefined);
  assert.equal(replayUpdate({...event,features:undefined},session,new Set()).observation,undefined);
});

test('signed-in requests use direct routes and a 401 clears the memory-only session', async () => {
  const auth = require('../.test-build/src/services/identity.js');
  const originalFetch = global.fetch, originalWindow = global.window;
  const signal = new AbortController().signal;
  global.window = {isSecureContext:true};
  const calls = [];
  global.fetch = async (path, options) => {
    calls.push([path, new Headers(options.headers).get('Authorization')]);
    if (path.endsWith('/login')) return {ok:true, status:200, json:async () => ({
      access_token:'test-credential',
      expires_at:new Date(Date.now()+60000).toISOString(),
      user:{username:'test',role:'ANALYST',permissions:['monitoring:read']},
    })};
    return {status: path.endsWith('/rules') ? 401 : 200};
  };
  try {
    await auth.login('test','test',signal);
    assert.equal(auth.account().username,'test');
    await auth.protectedRequest('/graphql',{signal});
    await auth.protectedRequest('/api/v1/monitoring/rules',{signal});
    assert.equal(auth.account(),null);
    await auth.protectedRequest('/api/v1/monitoring/events',{signal});
    assert.deepEqual(calls,[
      ['/api/v1/auth/login',null], ['/graphql','Bearer test-credential'],
      ['/api/v1/monitoring/rules','Bearer test-credential'], ['/market-api/v1/monitoring/events',null],
    ]);
  } finally {
    auth.logout(); global.fetch = originalFetch; global.window = originalWindow;
  }
});

test('completion recovers dates inserted behind the cursor without reloading a complete replay', () => {
  const finished = {status:'COMPLETED',expected_results:3};
  const subset = new Map([['2023-10-16',1],['2023-10-20',1]]);
  const all = new Map([...subset, ['2023-10-17',1]]);
  const sameCountDifferentDay = new Map([...subset, ['2023-10-18',1]]);
  assert.equal(incompleteReplay(finished, subset, subset), true);
  assert.equal(incompleteReplay(finished, all, subset), true);
  assert.equal(incompleteReplay(finished, all, sameCountDifferentDay), true);
  assert.equal(incompleteReplay(finished, all, all), false);
  assert.equal(incompleteReplay({...finished, status:'RUNNING'}, subset, subset), false);
});

test('overview requests a date range, sparse history falls back and exports have no date filter', async () => {
  const previous = global.fetch;
  const requests = [];
  try {
    global.fetch = async path => {
      requests.push(new URL(path, 'https://test.invalid').searchParams);
      return {status:200, text:async () => JSON.stringify({items:[]})};
    };
    const signal = new AbortController().signal;
    const selection = {session_id:'s',end_date:'2026-04-30',result_count:1051};
    await historyRows(selection,signal,60);
    await historyRows(selection,signal);
    assert.equal(requests.length,3);
    assert.equal(requests[0].get('from'),'2025-12-31');
    assert(!requests[1].has('from') && !requests[2].has('from'));
  } finally { global.fetch = previous; }
});

test('rally observations distinguish a crossing from ongoing pressure and absent history', () => {
  const {rallyWatch, predictionFrom} = require('../.test-build/src/features/replay/model.js');
  const observation={version:'rally-reversal-v1',window:5,metric:'yield',active:true,event:true,cooldown:30,change:9,score:1.2};
  const state={business_date:'2026-04-29',close:'2',state_id:2,state_name:'牛市',warning:observation};
  assert.deepEqual(predictionFrom(state).warning,observation);
  assert.equal(rallyWatch({...observation,event:false}).event,false);
  for (const value of [null,{...observation,score:0},{...observation,metric:'price'},{...observation,change:NaN}])
    assert.equal(predictionFrom({...state,warning:value}).warning,undefined);
});

test('pre-breach watches preserve source precision across replay, WS and today, independently of rallies', () => {
  const {predictionFrom, todayFrom, riskWatchStatus} = require('../.test-build/src/features/replay/model.js');
  const risk = {version:'pre-breach-v1',metric:'close',window:20,drawdown:.03589,threshold:.024,
    limit:.050000000000000044,active:true,event:true,breached:false,cooldown:30};
  const warning = {version:'rally-reversal-v1',window:20,metric:'close',active:false,event:false,
    cooldown:30,change:-.019,score:-.1};
  const item = {...row,asset_id:'沪深300',model_id:'M',session_id:'S',event_id:'D',risk_watch:risk,warning};
  assert.deepEqual(todayFrom(item,'沪深300').risk_watch,risk);
  assert.deepEqual(predictionFrom(item).warning,warning);
  const fresh = replayUpdate({type:'regime_update',event_id:'D',item},session,new Set());
  assert.deepEqual(fresh.row.risk_watch,risk);
  assert.equal(riskWatchStatus(fresh.row.risk_watch),'首次触发');
  const continuing = {...risk,event:false};
  assert.equal(riskWatchStatus(predictionFrom({...item,risk_watch:continuing}).risk_watch),'临界区回撤扩大');
  const inactive = {...continuing,active:false,drawdown:0};
  assert.equal(riskWatchStatus(predictionFrom({...item,risk_watch:inactive}).risk_watch),'无新增信号');
  const reached = {...inactive,drawdown:.05,breached:true};
  assert.equal(riskWatchStatus(predictionFrom({...item,risk_watch:reached}).risk_watch),'已达风险线');
  for (const risk_watch of [null, undefined, {...risk,version:'unknown'}, {...risk,metric:'yield'},
    {...risk,window:19}, {...risk,cooldown:0}, {...risk,drawdown:0}, {...risk,drawdown:NaN},
    {...risk,drawdown:-.01}, {...risk,drawdown:.08}, {...risk,threshold:null}, {...risk,threshold:.06},
    {...risk,limit:5}, {...risk,active:false}, {...risk,breached:true}, {...reached,active:true},
    {...reached,event:true}, {...reached,drawdown:0}]) {
    const parsed = predictionFrom({...item,risk_watch});
    assert.equal(parsed.risk_watch,undefined);
    assert.deepEqual(parsed.warning,warning);
    assert.equal(parsed.state_name,item.state_name);
  }
});

test('short-horizon cluster interpretation is scoped to the two GMM feature versions', () => {
  const {regimeExplanation} = require('../.test-build/src/features/replay/model.js');
  for (const version of ['global-equity-v1','commodity-v1']) {
    assert.match(regimeExplanation(version),/GMM.*20 日.*熊市、震荡、牛市.*短期.*簇归属概率/);
  }
  for (const version of [undefined,'a-equity-hmm-v3','cn-bond-hmm-v1']) {
    assert.doesNotMatch(regimeExplanation(version),/GMM/);
  }
});
