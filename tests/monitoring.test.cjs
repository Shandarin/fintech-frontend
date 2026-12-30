const {test}=require('node:test');
const assert=require('node:assert/strict');
test('monitoring proxy protects reads and mutations, injecting credentials only server-side',async()=>{
 const {marketAccessPlugin,authorizeMarketProxy}=await import('../scripts/market-proxy.mjs');let middleware;
 marketAccessPlugin('private-test-token').configureServer({middlewares:{use:f=>middleware=f}});
 const bad={url:'/market-api/v1/monitoring/rules',socket:{remoteAddress:'10.0.0.2'},headers:{host:'localhost:5173'}};
 let blocked=false;const res={setHeader(){},end(){blocked=true}};middleware(bad,res,()=>assert.fail('remote access allowed'));assert.equal(res.statusCode,403);assert.ok(blocked);
 let handler;authorizeMarketProxy({on:(name,f)=>handler=f},'private-test-token');let sent;
 handler({setHeader:(k,v)=>sent=[k,v],destroy:()=>assert.fail('local rejected')},{url:'/api/v1/monitoring/rules',socket:{remoteAddress:'127.0.0.1'},headers:{host:'localhost:5173',origin:'http://localhost:5173'}});assert.deepEqual(sent,['Authorization','Bearer private-test-token']);
});
test('monitor events validate identifiers and reject unsafe source links',()=>{
 const {validEventPage,safeSource}=require('../.test-build/src/state/Monitoring.js');
 assert.equal(safeSource('javascript:alert(1)'),null);assert.equal(safeSource('https://www.hkexnews.hk/'),'https://www.hkexnews.hk/');
 assert.throws(()=>validEventPage({items:[{id:'bad'}],unread:1,latest_id:'1'}));assert.equal(validEventPage({items:[],unread:0,latest_id:'0',next_cursor:''}).unread,0);
});

test('live events preserve page boundaries while earlier history is loading',()=>{
 const {mergeHistory,mergeEvents,refreshEvents,collapseEvents}=require('../.test-build/src/state/Monitoring.js');
 const event=id=>({id:String(id),kind:'PRICE',title:'event',body:{},created_at:'2026-03-01T00:00:00Z'});
 const items=Array.from({length:100},(_,i)=>event(100-i));
 const first={items:items.slice(0,50),next_cursor:'51',latest_id:'100',unread:100};
 const live=mergeEvents(first,[event(101)]);
 assert.equal(live.next_cursor,'52');
 const expanded=mergeEvents({...first,expanded:true},[event(101)]);
 assert.equal(expanded.next_cursor,'51');
 const accumulated=expanded.items;
 const burst=mergeEvents(expanded,Array.from({length:80},(_,i)=>event(102+i)));
 const refreshed=refreshEvents(burst,{...burst,items:burst.items.slice(0,50),next_cursor:'132'});
 assert.equal(refreshed.items.length,131);
 assert.equal(refreshed.next_cursor,'51');
 assert.equal(collapseEvents(refreshed).next_cursor,'132');
 assert.equal(collapseEvents(refreshed).items.length,50);
 const all=mergeHistory(accumulated,items.slice(49));
 assert.deepEqual(all.map(e=>e.id),[event(101),...items].map(e=>e.id));
 assert.equal(mergeHistory([{...all[0],read_at:'now'}],all)[0].read_at,'now');
});
