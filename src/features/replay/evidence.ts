import { isDate, isFiniteNumber, isRecord, isText, numericText } from '../../lib/validation';
import { type Session, type Model } from './model';

type Context = { model_id:string; asset_id:string; feature_version:string };
export type Run = { model:Model; session:Session };
type Identity = Context & { session_id:string; model_sha256:string; snapshot_sha256:string; training_end:string };
export type Feature = { name:string; group:string|null; formula:string|null; inputs:string[]; window:number|null;
  positions:number[]; valid:number; missing:number; first_date:string|null; last_date:string|null };
export type Catalog = Identity & { start_date:string; end_date:string; expected_results:number; observations:number; items:Feature[] };
type Source = { domain:string; entity_id:string; metric:string; business_date:string; value:string; record_id:string;
  revision:string|null; source_id:string|null; source_locator:string|null; batch_id:string|null; sha256:string|null;
  available_at:string|null; match:string; features:string[] };
export type Trace = Identity & { business_date:string; event_id:string; processed_at:string; close:string; state_name:string;
  state_id:number; probabilities:number[]; features:Record<string, number|null>; sources:Source[]; notes:string[] };
type Step = { event_id:string; business_date:string; title:string; metric:string; value:number; previous:number; condition:string };
export type Sequences = Context & { session_id:string; supported:boolean; processed:number; through:string|null;
  expired:number; pending:number; rule_id:string; window:number;
  items:{ business_date:string; event_id:string; span:number; steps:Step[] }[] };
type Group = { name:string; features:string[]; flips:number; flip_rate:number; mean_tv:number };
type Warning = { name:string; version:string; target:string; events:number; scored:number; early_hits:number; onsets:number;
  censored:number; precision:number|null; recall:number|null; unmatched_per_month:number|null; mean_lead_days:number|null };
export type Report = Context & { model_sha256:string; snapshot_sha256:string; training_end:string; first_date:string;
  last_date:string; rows:number; groups:Group[]; warnings:Warning[] };

function check(ok:unknown):asserts ok {
  if (!ok) throw new Error('数据不完整或与所选模型版本不符');
}
const count = (n:unknown) => isFiniteNumber(n) && Number.isSafeInteger(n) && n >= 0;
const texts = (v:unknown) => Array.isArray(v) && v.every(isText);
const ratio = (v:unknown) => isFiniteNumber(v) && v >= 0 && v <= 1;
function bound(v:unknown, {model,session}:Run, withSession=true):asserts v is Record<string,unknown> {
  check(isRecord(v) && v.model_id === model.model_id && v.asset_id === model.asset_id &&
    v.feature_version === model.feature_version && (!withSession || v.session_id === session.session_id));
}
function digests(v:Record<string,unknown>, {model}:Run) {
  check(isText(v.model_sha256) && isText(v.snapshot_sha256) && isDate(v.training_end) && v.training_end === model.training_end);
}
export function parseCatalog(v:unknown, run:Run) {
  bound(v,run); digests(v,run);
  check(Array.isArray(v.items) && count(v.observations) && count(v.expected_results) && isDate(v.start_date) && isDate(v.end_date));
  for (const row of v.items) check(isRecord(row) && isText(row.name) && texts(row.inputs) &&
    Array.isArray(row.positions) && row.positions.every((n:number)=>count(n) && run.model.feature_names[n-1] === row.name) &&
    count(row.valid) && count(row.missing) && Number(row.valid)+Number(row.missing) === v.observations);
  return v as Catalog;
}
export function parseTrace(v:unknown, run:Run, day:string, event:string) {
  bound(v,run); digests(v,run);
  check(isDate(v.business_date) && (!day || day === v.business_date) && isText(v.event_id) && (!event || event===v.event_id) &&
    isText(v.state_name) && numericText(v.close) && isRecord(v.features) && Object.values(v.features).every(n=>n===null || isFiniteNumber(n)) &&
    Array.isArray(v.sources) && texts(v.notes));
  for (const s of v.sources) check(isRecord(s) && isText(s.entity_id) && isDate(s.business_date) &&
    s.business_date <= v.business_date && texts(s.features) && isText(s.match));
  return v as Trace;
}
export function parseSequences(v:unknown,run:Run,window:number) {
  bound(v,run);
  check(v.window === window && typeof v.supported === 'boolean' && count(v.processed) && count(v.expired) && count(v.pending) &&
    Array.isArray(v.items) && (!v.items.length || v.supported));
  for (const item of v.items) {
    check(isRecord(item) && count(item.span) && Number(item.span)<=window && Array.isArray(item.steps) && item.steps.length===3);
    let prev='';
    for (const s of item.steps) {
      check(isRecord(s) && isText(s.event_id) && isDate(s.business_date) && prev<s.business_date &&
        isText(s.title) && isText(s.metric) && isText(s.condition) && isFiniteNumber(s.value) && isFiniteNumber(s.previous));
      prev=s.business_date;
    }
    check(item.event_id===item.steps[2].event_id && item.business_date===prev);
  }
  return v as Sequences;
}
export function parseReport(page:unknown,run:Run) {
  check(isRecord(page) && Array.isArray(page.items) && page.items.length<=1);
  if (!page.items.length) return null;
  const v:unknown=page.items[0];
  bound(v,run,false); digests(v,run);
  check(isDate(v.first_date) && isDate(v.last_date) && v.first_date>String(v.training_end) && v.first_date<=v.last_date &&
    count(v.rows) && Array.isArray(v.groups) && Array.isArray(v.warnings));
  for (const g of v.groups) check(isRecord(g) && isText(g.name) && texts(g.features) && count(g.flips) && ratio(g.flip_rate) && ratio(g.mean_tv));
  for (const w of v.warnings) check(isRecord(w) && isText(w.name) && isText(w.target) && isText(w.version) &&
    [w.events,w.scored,w.early_hits,w.onsets,w.censored].every(count) && Number(w.scored)+Number(w.censored)===w.events &&
    [w.precision,w.recall].every(n=>n===null||ratio(n)) && [w.unmatched_per_month,w.mean_lead_days].every(n=>n===null||isFiniteNumber(n)));
  return v as Report;
}
export function evidenceLink(session:Session, view:string, date='', event='', feature='') {
  const params=new URLSearchParams({tab:'evidence',view,model:session.model_id,session:session.session_id});
  if (date) params.set('date',date);
  if (event) params.set('event',event);
  if (feature) params.set('feature',feature);
  return '#/regimes?'+params;
}
