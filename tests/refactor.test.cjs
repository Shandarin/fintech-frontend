const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const validation = require('../.test-build/src/lib/validation.js');
const quotes = require('../.test-build/src/features/market/quotes.js');
const assets = require('../.test-build/src/features/market/assets.js');
const documents = require('../.test-build/src/features/documents/model.js');
const replay = require('../.test-build/src/features/replay/model.js');
const quality = require('../.test-build/src/features/quality/model.js');
const nav = require('../.test-build/src/config/navigation.js');
test('filings require a verified equity identifier, never an index or a display name',()=>{
  const asset = {id:'沪深300',group:'中国权益',metric:'close'};
  for (const code of ['000300.SH','000001.SH','399001.SZ','510300.SH','AAPL','']) {
    assert.equal(assets.filingSecurity({...asset,code}),undefined);
  }
  assert.deepEqual(assets.filingSecurity({...asset,id:'600519',code:'600519.SH'}),{market:'CN',symbol:'600519'});
  assert.deepEqual(assets.filingSecurity({...asset,id:'EQUITY:XHKG:700'}),{market:'HK',symbol:'00700'});
  assert.deepEqual(assets.filingSecurity({...asset,id:'EQUITY:US:AAPL'}),{market:'US',symbol:'AAPL'});
});
const palette = require('../.test-build/src/styles/palette.js');

test('shared date and number guards reject invalid calendar days and nonnumeric prices', () => {
  assert.equal(validation.isDate('2026-02-28'), true);
  assert.equal(validation.isDate('2026-02-30'), false);
  assert.equal(validation.isDate('2026-01-01T00:00:00Z'), false);
  assert.equal(validation.numericText('0.0000123400'), '0.0000123400');
  assert.equal(validation.numericText('1e-9'), '1e-9');
  assert.equal(validation.numericText('NaN'), undefined);
  assert.equal(validation.numericText(''), undefined);
});
test('market quotes retain decimal precision, sort chronologically and represent missing values as null', () => {
  const series = quotes.normaliseQuoteRows([
    { business_date: '2026-03-02', value: '123.123456789000', daily_return: 0 },
    { business_date: '2026-02-27', value: '', daily_return: null },
  ]);
  assert.deepEqual(series.map(x => x.business_date), ['2026-02-27','2026-03-02']);
  assert.equal(series[0].value, null);
  assert.equal(series[1].value, '123.123456789000');
  assert.equal(quotes.hasQuoteValue(series[0]), false);
  assert.equal(quotes.hasQuoteValue(series[1]), true);
});
test('malformed market responses fail instead of fabricating values', () => {
  assert.throws(() => quotes.normaliseQuoteRows([{business_date:'bad',value:'23'}]), /Invalid quote/);
  assert.throws(() => quotes.normaliseQuoteRows([{business_date:'2026-01-01',value:'missing'}]), /Invalid quote/);
  assert.equal(quotes.chartQuoteFrom({business_date:'2026-01-01',value:null}).value, null);
  assert.equal(quotes.chartQuoteFrom({business_date:'2026-01-01',value:'=1+2'}).value, null);
  assert.equal(quotes.chartStateFrom({business_date:'2026-01-01',state_name:'up',state_id:-1}), undefined);
});
test('shared asset catalog parser excludes sample groups and rejects invalid metadata', () => {
  const row = asset => ({asset_id:'沪深300',metadata:JSON.stringify(asset)});
  assert.deepEqual(assets.assetFromApi(row({字段:'close',大类:'中国权益'})),{id:'沪深300',group:'中国权益',metric:'close'});
  assert.equal(assets.assetFromApi(row({字段:'close',大类:'示例'})), null);
  assert.equal(assets.assetFromApi(row({字段:'other',大类:'中国权益'})), null);
  assert.throws(() => assets.assetFromApi({asset_id:'a',metadata:'{bad'}));
});
test('news list only uses confirmed mapping and publication time, preserving page order for missing dates',()=>{
  const record = {record_id:'a', metric:'news', date_known:1,business_date:'2026-10-13',
    time_status:'publish_epoch_confirmed',event_time_raw:'2026-10-13T09:30:00+08:00'};
  const fields = {mapping_status:'confirmed',col_04:'财联社星矿',col_07:JSON.stringify([{stocks_code:'sz000823'},{stocks_code:'SZ000823'},{stocks_code:' '}])};
  const a=documents.normaliseDocument({...record,payload:JSON.stringify(fields)});
  const b=documents.normaliseDocument({...record,record_id:'b',event_time_raw:'2026-10-13T14:15:03+08:00'});
  const c=documents.normaliseDocument({...record,record_id:'c',date_known:0,time_status:'unconfirmed_timestamp_semantics'});
  assert.deepEqual(documents.newsMeta(a),{source:'财联社星矿',codes:['SZ000823']});
  assert.deepEqual(documents.newsMeta({...a,payload:JSON.stringify({...fields,mapping_status:''})}),{source:'',codes:[]});
  assert.deepEqual(documents.newsMeta({...a,payload:JSON.stringify({...fields,col_07:'{'})}),{source:'财联社星矿',codes:[]});
  assert.equal(c.publishedAt,'');
  const rows=[a,b,c];
  assert.deepEqual(documents.groupHeadlines(rows),[['2026-10-13',[b,a]],['',[c]]]);
  assert.equal(rows[0],a);
});
test('document page parser is strict, discards blank records, preserves text and cursor', () => {
  const page = documents.normaliseDocumentPage({items:[null,{}, {record_id:'x',title:'真实资讯',metric:'news',payload:'{"text":"hello"}',date_known:true}],next_cursor:'next'});
  assert.equal(page.items.length,1);
  assert.equal(page.items[0].date_known,1);
  assert.equal(page.next_cursor,'next');
  assert.equal(documents.parsePayload(page.items[0].payload).text,'hello');
  assert.throws(()=>documents.normaliseDocumentPage({items:[{title:'no id'}]}),/Missing document identifier/);
  assert.throws(()=>documents.parsePayload('[1,2]'),/Invalid document payload/);
});
test('replay API parsers retain the probability index and reject bad sessions', () => {
  const row = replay.predictionFrom({business_date:'2026-01-12',state_name:'状态',state_id:2,close:'4321.987654321',probabilities:[0.1, 2, 0.9]});
  assert.equal(row.close,'4321.987654321');
  assert.deepEqual(row.probabilities,[0.1,null,0.9]);
  assert.equal(replay.predictionFrom({business_date:'2026-02-30',state_name:'x',state_id:0,close:'1'}),undefined);
  assert.equal(replay.sessionFrom({session_id:'s',model_id:'m',status:'RUNNING',start_date:'2026-01-03',end_date:'2026-01-02'}),undefined);
  assert.equal(replay.statusTitle('COMPLETED'),'已完成');
});
test('quality parser omits missing totals rather than converting them to zero',()=>{
  assert.equal(quality.completeTotal([], 'accepted_records'),undefined);
  assert.equal(quality.completeTotal([{run_id:1,source_id:'s',status:'SUCCESS',finished_at:''}], 'accepted_records'),undefined);
  assert.equal(quality.completeTotal([{run_id:1,source_id:'s',status:'SUCCESS',finished_at:'',accepted_records:0}], 'accepted_records'),0);
  assert.deepEqual(quality.validRecords([{run_id:2,source_id:'s'},{name:'bad'}],quality.runRecord).map(x=>x.run_id),[2]);
});
test('navigation, chart palette and CSS theme have a single source of truth', () => {
  assert.equal(new Set(nav.NAV.map(x=>x.route)).size, nav.NAV.length);
  assert.equal(new Set(nav.SEARCH_DESTINATIONS.map(x=>x.href)).size, nav.SEARCH_DESTINATIONS.length);
  assert.equal(palette.ACCENT_COLOR,'#F0520F');
  assert.equal(palette.BRAND_COLOR,'#F0520F');
  const base = path.resolve(__dirname, '..', 'src/styles');
  const tokens = fs.readFileSync(path.join(base,'tokens.css'),'utf8');
  assert.match(tokens,/--bg:\s*#ffffff/i);
  assert.match(tokens,/--accent:\s*#F0520F/i);
  const entry = fs.readFileSync(path.join(base,'index.css'),'utf8');
  const imports=[...entry.matchAll(/@import '\.\/([^']+)'/g)].map(m=>m[1]);
  assert.equal(new Set(imports).size,imports.length);
  for(const file of imports) assert.ok(fs.existsSync(path.join(base,file)),file);
});

test('decimal-string daily returns preserve valid and missing values', () => {
  const {normaliseQuoteRows} = require('../.test-build/src/features/market/quotes.js');
  const row = {business_date:'2026-04-30',value:'74.23'};
  assert.equal(normaliseQuoteRows([{...row,daily_return:'0.02203065134'}])[0].daily_return,0.02203065134);
  assert.equal(normaliseQuoteRows([{...row,daily_return:0}])[0].daily_return,0);
  assert.equal(normaliseQuoteRows([{...row,daily_return:null}])[0].daily_return,null);
  assert.equal(normaliseQuoteRows([row])[0].daily_return,undefined);
  for (const value of ['', 'NaN', 'Infinity', 'invalid', true]) {
    assert.throws(() => normaliseQuoteRows([{...row,daily_return:value}]),/Invalid daily return/);
  }
});

test('today-only state is visible, retains source and rejects mismatched assets', () => {
  const row = { asset_id:'bond', model_id:'new', state_id:2, state_name:'C', state_names:['A','B','C'],
    business_date:'2026-04-15', close:'1.23450', probabilities:[null, 0.25, 0.75],
    price_source:'yield_curve', indicator_as_of:'2026-04-14', sentiment_as_of:'bad' };
  assert.equal(replay.todayFrom(row,'other'),undefined);
  assert.equal(replay.todayFrom({...row,business_date:'2026-02-30'},'bond'),undefined);
  const card = replay.regimeCard(replay.todayFrom(row,'bond'));
  assert.equal(card.history,undefined);
  assert.equal(card.today.price_source,'yield_curve');
  assert.equal(card.today.indicator_as_of,'2026-04-14');
  assert.equal(card.today.sentiment_as_of,undefined);
  assert.equal(card.latest.close,'1.23450');
  assert.deepEqual(card.latest.probabilities,[null,0.25,0.75]);
  assert.deepEqual(card.names,['A','B','C']);
});

test('dashboard fallback is dated, never mixes model versions or replaces newer data', () => {
  const history = { model:{model_id:'old',state_names:['historical']}, rows:[{business_date:'2026-04-10'}] };
  assert.equal(replay.regimeCard(),undefined);
  const fallback = replay.regimeCard(undefined,history);
  assert.equal(fallback.today,undefined);
  assert.equal(fallback.latest.business_date,'2026-04-10');
  const recent = {model_id:'new',business_date:'2026-04-11'};
  assert.equal(replay.regimeCard(recent,history).history,undefined);
  assert.equal(replay.regimeCard(recent,history).names,undefined);
  assert.equal(replay.regimeCard({...recent,model_id:'old'},history).history,history);
  assert.equal(replay.regimeCard({...recent,business_date:'2026-04-09'},history).today,undefined);
});

test('asset deep links, latest model, manual choices and live models take priority', () => {
  const first = {asset_id:'沪深300',model_id:'20261001-1'};
  const last = {asset_id:'沪深300',model_id:'20261201-1'};
  const other = {asset_id:'bond',model_id:'20261202-1'};
  const models = [first,other,last];
  assert.equal(replay.preferredModel(models,'','',''),last);
  assert.equal(replay.preferredModel(models,'','',first.model_id),first);
  assert.equal(replay.preferredModel(models,'沪深300','',other.model_id),last);
  assert.equal(replay.preferredModel(models,'bond',first.model_id,last.model_id),other);
  assert.equal(replay.preferredModel(models,'沪深300',first.model_id,other.model_id),first);
  assert.equal(replay.preferredModel(models,'missing','',''),undefined);
  const archived = {asset_id:'commodity',model_id:'20261101-1'};
  assert.deepEqual(replay.offlineOnly(models,[first,{...other,model_id:'old'},archived]),[archived]);
  const session = { model_id:first.model_id, status:'COMPLETED', end_date:'2026-04-15' };
  const newer = { ...session, model_id:last.model_id };
  const sessions = [session, newer, {...newer, status:'FAILED', end_date:'2026-04-16'}];
  assert.equal(replay.latestReplay(models,sessions,'沪深300').session,newer);
  assert.equal(replay.latestReplay(models,sessions,'bond'),undefined);
});

test('all model features are retained and levels are not formatted as returns', () => {
  const keys = Array.from({length:31},(_,i) => 'dynamic_' + i);
  const values = Object.fromEntries(keys.map((name,i) => [name,i]));
  const parsed = replay.observationFrom({business_date:'2026-04-30',features:{...values,missing:null}});
  assert.deepEqual(parsed.features, values);
  assert.equal(replay.isPercentFeature('close'),false);
  assert.equal(replay.isPercentFeature('yield_momentum_20d'),false);
  assert.equal(replay.isPercentFeature('momentum_20d'),true);
});

test('replay keeps legacy sentiment labels and formats only text coverage as a percentage', () => {
  for (const [key, label, percent] of [
    ['sentiment_score', '舆情得分', false],
    ['sentiment_volume_anomaly', '舆情量异常度', false],
    ['news_tone_5d', '新闻 · 5 日情绪', false],
    ['news_tone_20d', '新闻 · 20 日情绪', false],
    ['wechat_tone_20d', '公众号 · 20 日情绪', false],
    ['news_coverage_5d', '新闻 · 5 日覆盖率', true],
    ['wechat_coverage_20d', '公众号 · 20 日覆盖率', true],
  ]) {
    assert.equal(replay.featureTitle(key), label);
    assert.equal(replay.isPercentFeature(key), percent);
  }
});

test('replay aliases are for display only and never reorder model outputs', () => {
  const momentum = ['高动量状态', '低动量状态', '中动量状态'];
  assert.deepEqual(momentum.map(replay.regimeName), ['牛市', '熊市', '震荡']);
  assert.deepEqual(['熊市状态', '震荡状态', '牛市状态'].map(replay.regimeName), ['熊市', '震荡', '牛市']);
  assert.deepEqual(['震荡','未知','状态 4'].map(replay.regimeName), ['震荡','未知','状态 4']);
  const input = {business_date:'2026-04-30',state_id:1,state_name:momentum[1],probabilities:[0.03,0.91,0.06],close:'1.2000'};
  const parsed = replay.predictionFrom(input);
  assert.equal(replay.regimeName(parsed.state_name),'熊市');
  assert.deepEqual(parsed,input);
  assert.equal(replay.regimeProbability(0.9999947),'>99.9%');
  assert.equal(replay.regimeProbability(0.000002,2),'<0.01%');
  assert.equal(replay.regimeProbability(0.9818),'98.2%');
  assert.equal(replay.regimeProbability(1),'100.0%');
  assert.equal(replay.regimeProbability(0),'0.0%');
});

test('competition view uses the latest completed business date and longest matching history', () => {
  const model = {asset_id:'asset',model_id:'v1'};
  const full = {model_id:'v1',status:'COMPLETED',end_date:'2026-04-30',result_count:30};
  const sessions = [
    {...full,result_count:1},
    {...full,status:'FAILED',end_date:'2026-05-01'},
    {...full,status:'RUNNING',end_date:'2026-05-02'},
    {...full,result_count:0,end_date:'2026-05-03'},
    {...full,end_date:'2026-04-29',result_count:600},
    full,
  ];
  assert.equal(replay.latestReplay([model],sessions,'asset').session,full);
  const newer = {...full,end_date:'2026-05-04'};
  assert.equal(replay.latestReplay([model],[...sessions,newer],'asset').session,newer);
});

test('replay isolates visible history and aligns missing feature days without filling them',()=>{
  const rows=['01','03','04','05'].map((day,i)=>({business_date:'2026-01-'+day,state_id:i<2?0:1}));
  const frame=replay.replayFrame(rows,'2026-01-03');
  assert.deepEqual(frame.visible,rows.slice(0,2));
  assert.equal(frame.streak,2);
  assert.deepEqual(frame.changes,[rows[0]]);
  assert.equal(replay.replayFrame(rows,'').selected,rows[3]);
  assert.equal(replay.replayFrame(rows,'2026-01-04').streak,1);
  assert.equal(replay.replayFrame(rows,'2025-12-31').selected,undefined);
  const days=replay.timelineDays(frame.visible,[{business_date:'2026-01-02',features:{momentum_5d:0}}]);
  assert.equal(days[0].features,undefined);
  assert.equal(days[1].features.momentum_5d,0);
  assert.equal(days[1].prediction,undefined);
  assert.equal(days[2].prediction,rows[1]);
});

test('asset search preserves zeroes and ranks exact codes across markets before substrings',()=>{
  const items = [{id:'000300扩展'}, {id:'沪深300',code:'000300.SH'}, {id:'other',name:'示例名称',code:'000300.SZ'}];
  assert.deepEqual(assets.searchAssets(items,' 000300 '),[items[1],items[2],items[0]]);
  for(const term of ['000300.sh','沪深300']) assert.deepEqual(assets.searchAssets(items,term),[items[1]]);
  assert.deepEqual(assets.searchAssets(items,'示例名称'),[items[2]]);
  assert.deepEqual(assets.searchAssets(items,' '),items);
});

test('news identifiers preserve exchange and do not resolve index codes as companies',()=>{
  assert.equal(assets.newsCode('EQUITY:XSHE:000001'),'SZ000001');
  assert.equal(assets.newsCode('INDEX:XSHG:000001'),'SH000001');
  assert.equal(assets.newsCode('沪深300','000300.SH'),'SH000300');
  assert.equal(assets.newsCode('黄金','AU.SHF'),undefined);
  assert.equal(assets.newsEquity('SH000001'),undefined);
  assert.equal(assets.newsEquity('SZ000001'),'EQUITY:XSHE:000001');
  assert.equal(assets.newsEquity('SH600519'),'EQUITY:XSHG:600519');
  assert.equal(assets.newsEquity('SH510300'),undefined);
});

test('issue groups keep severity and sources separate and retain unknown counts',()=>{
  const issue={rule_id:'empty_body',severity:'warning',details:'{}'};
  const issues=[{...issue,id:1,affected:0},{...issue,id:2,affected:3},{...issue,id:3,severity:'error'},{...issue,id:4},{...issue,id:5,affected:1}];
  const groups=quality.groupIssues(issues,i=>i.id<4?'news':'crawl');
  assert.deepEqual(groups.map(g=>g.items.map(i=>i.id)),[[1,2],[3],[4,5]]);
  assert.deepEqual(groups.map(g=>g.affected),[3,undefined,undefined]);
  assert.equal(quality.issueOrigin(issues[0]),undefined);
  assert.deepEqual(quality.issueOrigin({...issue,details:'{"domain":"document","record_id":"doc-id"}'}),{domain:'document',recordId:'doc-id'});
});

test('old alert routes keep event identifiers without adding a second redirect',()=>{
  assert.equal(nav.researchAlias('#/features?model=m&session=s&date=2026-04-30'),'#/regimes?model=m&session=s&date=2026-04-30&tab=research');
  assert.equal(nav.monitoringAlias('#/alerts'),'#/monitoring?tab=events');
  assert.equal(nav.monitoringAlias('#/alerts?event=abc%2B123&tab=status'),'#/monitoring?event=abc%2B123&tab=status');
  assert.equal(nav.monitoringAlias('#/monitoring?tab=events'),undefined);
});

test('model labels use training cutoff and only show a disambiguator for collisions',()=>{
  const model={asset_id:'A',training_end:'2024-01-01',model_id:'old-version'};
  const next={...model,model_id:'new-version'};
  assert.equal(replay.modelLabel(model,[model]),'A · 2024-01-01');
  assert.notEqual(replay.modelLabel(model,[model,next]),replay.modelLabel(next,[model,next]));
});

test('replay selections retain section and replace stale drill-down parameters',()=>{
  const hash=nav.replayHash('#/regimes?tab=model&asset=a&model=m1&session=s1&date=2025-01-01','m2');
  assert.equal(hash,'#/regimes?tab=model&model=m2');
  assert.equal(nav.replayHash('#/features','m+2','s2','2025-02-01'),'#/features?model=m%2B2&session=s2&date=2025-02-01');
});

test('asset search keeps ambiguous symbols distinguishable without repeating the same label',()=>{
  const rows=[{name:'上证指数',id:'上证指数',code:'000001.SH',group:'指数'},{name:'平安银行',id:'平安银行',code:'000001.SZ',group:'股票'}];
  assert.deepEqual(assets.searchAssets(rows,'000001').map(assets.assetLabel),['上证指数 · 000001.SH · 指数','平安银行 · 000001.SZ · 股票']);
});
