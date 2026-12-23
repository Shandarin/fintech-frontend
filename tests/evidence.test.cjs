const test=require('node:test');
const assert=require('node:assert/strict');
const {parseCatalog,parseReport,parseTrace,parseSequences,evidenceLink}=require('../.test-build/src/features/replay/evidence.js');
const {repairAdvice}=require('../.test-build/src/features/quality/model.js');
const model={model_id:'m',asset_id:'a',feature_version:'f',training_end:'2020-01-01',feature_names:['x','x']};
const session={model_id:'m',session_id:'s'};
const run={model,session};
const identity={...model,...session,model_sha256:'a',snapshot_sha256:'b'};
test('catalog preserves repeated columns and rejects coverage inconsistencies',()=>{
  const page={...identity,start_date:'2021-01-01',end_date:'2021-01-02',observations:1,expected_results:2,
    items:[{name:'x',inputs:['a'],positions:[1,2],valid:0,missing:1}]};
  assert.equal(parseCatalog(page,run).items[0].positions.length,2);
  assert.throws(()=>parseCatalog({...page,observations:2},run));
  assert.throws(()=>parseCatalog({...page,session_id:'other'},run));
});
test('trace requires the exact day and event and does not impute absent features',()=>{
  const day='2021-01-01', item={...identity,event_id:'ev',business_date:day,state_name:'a',close:'5',
    features:{x:null},sources:[],notes:[]};
  assert.equal(parseTrace(item,run,day,'ev').features.x,null);
  assert.throws(()=>parseTrace(item,run,day,'other'));
  assert.throws(()=>parseTrace(item,run,'2021-01-02',''));
  assert.throws(()=>parseTrace({...item,sources:[{entity_id:'a',business_date:'2022-01-01',match:'snapshot',features:[]}]},run,day,'ev'));
  assert.match(evidenceLink(session,'trace',day,'ev','x & y'),/feature=x\+%26\+y/);
});
test('evidence from another model or a training period is rejected',()=>{
  const report={...identity,first_date:'2021-01-01',last_date:'2021-01-02',rows:2,groups:[],warnings:[]};
  assert.equal(parseReport({items:[report]},run).rows,2);
  assert.equal(parseReport({items:[]},run),null);
  assert.throws(()=>parseReport({items:[{...report,model_id:'wrong'}]},run));
  assert.throws(()=>parseReport({items:[{...report,first_date:'2019-01-01'}]},run));
});
test('sequences reject the wrong window or unordered steps',()=>{
  const steps=[1,2,3].map(n=>({title:'test',event_id:String(n),business_date:'2021-01-0'+n,metric:'f',value:1,previous:0,condition:'x'}));
  const page={...identity,window:3,supported:true,processed:3,expired:0,pending:0,items:[{span:2,steps,event_id:'3',business_date:'2021-01-03'}]};
  assert.equal(parseSequences(page,run,3).items.length,1);
  assert.throws(()=>parseSequences(page,run,5));
  steps.reverse();
  assert.throws(()=>parseSequences(page,run,3));
});
test('repair messages must originate from a real rule payload',()=>{
  assert.equal(repairAdvice({details:'bad'}),'');
  assert.equal(repairAdvice({details:'{}'}),'');
  assert.equal(repairAdvice({details:'{"suggestion":"review"}'}),'review');
  assert.match(repairAdvice({details:'{"suggestion":"Check whether a full-text source is available; retain the index."}'}),/核查全文/);
});
