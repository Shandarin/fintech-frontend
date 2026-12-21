import { isDate, isFiniteNumber, isRecord, isText, numericText } from '../../lib/validation';
import { protectedRequest } from '../../services/identity';
import { pages } from '../../services/pagedApi';
import { latestReplay, modelFrom, ordered, predictionFrom, regimeName, sessionFrom, type Prediction, type ReplayHistory } from './model';

export const REGIME_WIDGET_ASSETS: Record<string, string> = {
  'regime-a-share': '沪深300',
  'regime-bond': '中国10年国债收益率',
  'regime-commodity': 'COMEX黄金期货',
  'regime-global': '标普500',
};

export async function historyRows(session: ReplayHistory['session'], signal: AbortSignal, recentDays = 0): Promise<Prediction[]> {
  const params: Record<string,string> = { session_id: session.session_id };
  // The overview only needs its visible strip. Fall back for sparse calendars.
  if (recentDays > 0 && (session.result_count ?? 0) > recentDays) {
    const since = new Date(session.end_date + 'T00:00:00Z');
    since.setUTCDate(since.getUTCDate() - 2 * recentDays);
    params.from = since.toISOString().slice(0, 10);
  }
  const raw = await pages<unknown>('api/v1/regimes', signal, params);
  const rows = ordered(raw.flatMap(row => predictionFrom(row) ?? []));
  if (params.from && rows.length < recentDays) return historyRows(session, signal);
  return rows;
}

export async function loadReplays(assets: string[], signal: AbortSignal, onHistory: (history: ReplayHistory) => void, fail: (asset: string) => void, recentDays = 0) {
  const [catalog, records] = await Promise.all([
    pages<unknown>('api/v1/models', signal),
    pages<unknown>('api/v1/stream/sessions', signal),
  ]);
  const models = catalog.flatMap(row => modelFrom(row) ?? []);
  const sessions = records.flatMap(row => sessionFrom(row) ?? []);
  await Promise.all(assets.map(async assetId => {
    const selected = latestReplay(models, sessions, assetId);
    if (!selected) return;
    try {
      const rows = await historyRows(selected.session, signal, recentDays);
      if (rows.length && !signal.aborted) onHistory({ ...selected, rows });
    } catch { if (!signal.aborted) fail(assetId + '回放'); }
  }));
}

export function datesFor(histories: ReplayHistory[], calendar: boolean) {
  const days = [...new Set(histories.flatMap(history => history.rows.map(row => row.business_date)))].sort();
  if (!calendar || !days.length) return days;
  const start = Date.parse(days[0]), end = Date.parse(days[days.length - 1]);
  return Array.from({ length: (end - start) / 86400000 + 1 }, (_, index) =>
    new Date(start + index * 86400000).toISOString().slice(0, 10));
}
const tones = new Map([['牛市','bull'], ['震荡','neutral'], ['熊市','bear']]);

export function cellFor(history: ReplayHistory, date: string) {
  const row = history.rows.find(value => value.business_date === date);
  if (row) {
    const label = regimeName(row.state_name);
    return { label, tone: tones.get(label) ?? 'other', row };
  }
  if (date < history.session.start_date || date > history.session.end_date) return { label: '未覆盖', tone: 'outside' };
  // No exchange holiday calendar is available. Never infer closure from a missing quote.
  if ([0, 6].includes(new Date(date).getUTCDay())) return { label: '周末休市', tone: 'weekend' };
  return { label: '无记录', tone: 'missing' };
}

export const query = `query Workspace($sessionId: ID!, $date: String!) {
  workspace(sessionId: $sessionId, date: $date) {
    sessionId date
    regime { eventId assetId modelId stateId stateName close probabilities featureVersion processedAt }
    features { name value }
    market { assetId metric value recordId sourceId sourceLocator }
    unreadAlertCount
  }
}`;

export function parseWorkspace(value: unknown, history: ReplayHistory, row: Prediction) {
  if (!isRecord(value) || value.sessionId !== history.session.session_id || value.date !== row.business_date ||
      !isRecord(value.regime) || value.regime.modelId !== history.model.model_id ||
      value.regime.assetId !== history.model.asset_id || value.regime.stateId !== row.state_id ||
      value.regime.stateName !== row.state_name || !isText(value.regime.eventId) ||
      !(value.features === null || Array.isArray(value.features))) throw new Error('回放详情与当前选择不一致');
  const regime = value.regime;
  const prediction = predictionFrom({ business_date: value.date, close: regime.close, state_id: regime.stateId,
    state_name: regime.stateName, probabilities: regime.probabilities });
  if (!prediction || prediction.close !== row.close) throw new Error('回放行情与当前选择不一致');
  const features = (value.features ?? []).flatMap(feature =>
    isRecord(feature) && isText(feature.name) && isFiniteNumber(feature.value) ? [{ name: feature.name, value: feature.value }] : []);
  const market = value.market;
  const source = isRecord(market) && market.assetId === history.model.asset_id && isText(market.recordId)
    ? { recordId: market.recordId, sourceId: isText(market.sourceId) ? market.sourceId : undefined,
        locator: isText(market.sourceLocator) ? market.sourceLocator : undefined, value: numericText(market.value),
        metric: isText(market.metric) ? market.metric : undefined } : undefined;
  return { prediction, features, source, eventId: String(regime.eventId),
    featureVersion: isText(regime.featureVersion) ? regime.featureVersion : undefined,
    processedAt: isText(regime.processedAt) ? regime.processedAt : undefined,
    unread: isFiniteNumber(value.unreadAlertCount) && Number.isSafeInteger(value.unreadAlertCount) && value.unreadAlertCount >= 0
      ? value.unreadAlertCount : undefined };
}

export async function workspace(history: ReplayHistory, row: Prediction, signal: AbortSignal) {
  const response = await protectedRequest('/graphql', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ query, variables: { sessionId: history.session.session_id, date: row.business_date } }),
  });
  if (!response.ok) throw new Error('回放详情读取失败');
  const result = await response.json();
  const failed = new Set<string>();
  const labels = new Map([['features','特征'], ['market','行情来源'], ['unreadAlertCount','账户未读预警']]);
  for (const error of result?.errors ?? []) failed.add(labels.get(error?.path?.[1]) ?? '部分详情');
  return { ...parseWorkspace(result?.data?.workspace, history, row), failures: [...failed] };
}

export type DayEvent = { id: string; title: string; fact?: string };
export async function calendarEvents(date: string, signal: AbortSignal): Promise<DayEvent[]> {
  if (!isDate(date)) throw new Error('日期无效');
  const records = await pages<unknown>('market-api/v1/economic-calendar', signal, { dataset: 'main', date });
  return records.flatMap(row => {
    if (!isRecord(row) || !isText(row.payload) || !isText(row.record_id)) return [];
    const event = JSON.parse(row.payload);
    if (!isRecord(event) || !isText(event.IndicatorName)) return [];
    const fact = event.IndicatorFact;
    return [{ id: row.record_id, title: event.IndicatorName,
      fact: isText(fact) || isFiniteNumber(fact) ? String(fact) : undefined }];
  });
}
