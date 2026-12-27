import { isFiniteNumber, isRecord, isText, isDate, numericText } from '../../lib/validation';

const statusNames: Record<string, string> = {
  QUEUED: '排队中', RUNNING: '回放中', PAUSED: '已暂停', DRAINING: '收尾中',
  COMPLETED: '已完成', FAILED: '回放失败', CANCELLED: '已取消', STOPPED: '已停止',
};
// Display aliases only. Keep model output, state IDs and probability order intact.
const regimeNames = new Map([
  ['低动量状态', '熊市'], ['中动量状态', '震荡'], ['高动量状态', '牛市'],
  ['熊市状态', '熊市'], ['震荡状态', '震荡'], ['牛市状态', '牛市'],
]);
export function regimeName(name: string = ''): string {
  return regimeNames.get(name) ?? name;
}

// A small but nonzero probability should not look like a certain outcome.
export function regimeProbability(value: number, decimals: 1 | 2 = 1): string {
  const step = 10 ** -decimals;
  if (value > 0 && value * 100 < step / 2) return `<${step.toFixed(decimals)}%`;
  if (value < 1 && value * 100 >= 100 - step / 2) return `>${(100 - step).toFixed(decimals)}%`;
  return `${(value * 100).toFixed(decimals)}%`;
}

export const featureLabels: Record<string, string> = {
  return_1d: '单日对数收益率', momentum_5d: '5 日动量', momentum_20d: '近 20 个交易日涨跌幅',
  volatility_20d: '20 日年化波动率', ma_deviation_20d: '20 日均线偏离', drawdown_60d: '60 日回撤',
  momentum_20d_csi500: '中证 500 · 20 日动量', volatility_20d_csi500: '中证 500 · 20 日年化波动率',
  momentum_20d_chinext: '创业板 · 20 日动量', reversal_5d: '5 日反转', new_high_20d: '是否创 20 日新高',
  spread_20d: '中证 500 与沪深 300 的 20 日动量差', corr_60d: '60 日相关性', corr_eigen_share_60d: '60 日相关矩阵首特征值占比',
  vix: '波动率指数 VIX', breadth_x12: '指标 X12', breadth_x13: '指标 X13',
  cpi_yoy: 'CPI 同比', ppi_yoy: 'PPI 同比', m1_yoy: 'M1 同比', m2_yoy: 'M2 同比',
  sentiment_score: '舆情得分', sentiment_volume: '舆情量', sentiment_volume_anomaly: '舆情量异常度',
  news_tone_5d: '新闻 · 5 日情绪', news_tone_20d: '新闻 · 20 日情绪', wechat_tone_20d: '公众号 · 20 日情绪',
  news_coverage_5d: '新闻 · 5 日覆盖率', wechat_coverage_20d: '公众号 · 20 日覆盖率',
  yield_change_1d: '10 年期收益率单日下降值', yield_momentum_5d: '10 年期收益率 5 日下降值',
  yield_momentum_20d: '10 年期收益率 20 日下降值', yield_volatility_20d: '收益率变动 20 日年化波动率',
  yield_ma_deviation_20d: '20 日均值减当前收益率', yield_drawdown_60d: '60 日最高收益率减当前值',
  slope_10y_1y: '10 年与 1 年期利差', slope_30y_10y: '30 年与 10 年期利差',
  yield_momentum_20d_5y: '5 年期收益率 20 日下降值', yield_momentum_20d_30y: '30 年期收益率 20 日下降值',
  close: '收盘价',
};
export type Session = {
  start_date: string; end_date: string; session_id: string; model_id: string; status: string;
  result_count?: number; expected_results?: number; warmup_count?: number; warmup_required?: number; error?: string;
};
export type Model = {
  model_id: string; asset_id: string; training_start?: string; training_end?: string; replay_start?: string; replay_end?: string;
  feature_names: string[]; feature_version?: string; state_names?: string[];
};
export type RallyWatch = {
  version: string; metric: 'close' | 'yield'; window: number; change: number;
  score: number; active: boolean; event: boolean; cooldown: number;
};

export function rallyWatch(value: unknown): RallyWatch | undefined {
  if (!isRecord(value) || value.version !== 'rally-reversal-v1' ||
      (value.metric !== 'close' && value.metric !== 'yield') ||
      !isFiniteNumber(value.window) || ![5, 20, 120].includes(value.window) ||
      !isFiniteNumber(value.score) || !isFiniteNumber(value.change) ||
      !isFiniteNumber(value.cooldown) || !Number.isInteger(value.cooldown) || value.cooldown < 0 ||
      typeof value.active !== 'boolean' || value.active !== (value.score >= 1) ||
      typeof value.event !== 'boolean' || (value.event && !value.active)) return undefined;
  return { version: value.version, metric: value.metric, window: value.window,
    change: value.change, score: value.score, active: value.active, event: value.event, cooldown: value.cooldown };
}

export type RiskWatch = {
  version: 'pre-breach-v1'; metric: 'close'; window: 20; drawdown: number; threshold: number;
  limit: number; breached: boolean; active: boolean; event: boolean; cooldown: 30;
};

export function riskWatch(value: unknown): RiskWatch | undefined {
  // The backend converts log drawdowns to fractions. Its 5% limit can be
  // 0.050000000000000044. Preserve the original values and authoritative flags.
  const tolerance = 1e-12;
  if (!isRecord(value) || value.version !== 'pre-breach-v1' || value.metric !== 'close' ||
      value.window !== 20 || value.cooldown !== 30 ||
      !isFiniteNumber(value.limit) || Math.abs(value.limit - .05) > tolerance ||
      !isFiniteNumber(value.threshold) || value.threshold <= 0 || value.threshold > value.limit + tolerance ||
      !isFiniteNumber(value.drawdown) || value.drawdown < 0 || value.drawdown > 1 ||
      typeof value.breached !== 'boolean' || typeof value.active !== 'boolean' || typeof value.event !== 'boolean' ||
      (value.breached ? value.drawdown < value.limit - tolerance : value.drawdown > value.limit + tolerance) ||
      (value.active && (value.breached || value.drawdown < value.threshold - tolerance)) ||
      (value.event && !value.active)) return undefined;
  return { version: value.version, metric: value.metric, window: value.window, drawdown: value.drawdown,
    threshold: value.threshold, limit: value.limit, breached: value.breached,
    active: value.active, event: value.event, cooldown: value.cooldown };
}

export function riskWatchStatus(watch: RiskWatch): string {
  if (watch.breached) return '已达风险线';
  if (watch.event) return '首次触发';
  if (watch.active) return '临界区回撤扩大';
  return '无新增信号';
}

export function regimeExplanation(featureVersion?: string): string {
  if (featureVersion === 'commodity-v1' || featureVersion === 'global-equity-v1') {
    return 'GMM 按训练期 20 日动量为三个簇排序。熊市、震荡、牛市分别对应短期动量较低、中等和较高的簇。状态旁的百分比为当前观测的簇归属概率，不能据此判断长期牛熊或未来涨跌。';
  }
  return '状态旁的百分比表示模型对当前状态归属的相对支持度，无法用来判断下个交易日的涨跌。';
}

export type Prediction = { processed_at?: string; event_id?: string; warning?: RallyWatch; risk_watch?: RiskWatch; state_id: number; business_date: string; close: string; state_name: string; probabilities: (number | null)[] };
export type Observation = { business_date: string; features: Record<string, number> };
export type Snapshot = { sessionId: string; rows: Prediction[]; observations: Observation[] };
// A price level is not a return. New model features default to the API's own units.
const ratioFeatures = new Set(['return_1d', 'momentum_5d', 'momentum_20d', 'volatility_20d', 'ma_deviation_20d', 'drawdown_60d',
  'momentum_20d_csi500', 'volatility_20d_csi500', 'momentum_20d_chinext', 'reversal_5d', 'spread_20d',
  'news_coverage_5d', 'wechat_coverage_20d']);
export const isPercentFeature = (key: string) => ratioFeatures.has(key);
export const featureTitle = (key: string) => {
  if (Object.hasOwn(featureLabels, key)) return featureLabels[key];
  // Older multi-market models prefix common price features with the exact instrument ID.
  const suffix = ['return_1d','momentum_5d','momentum_20d','volatility_20d','ma_deviation_20d','drawdown_60d']
    .find(name => key.endsWith('_' + name));
  return suffix ? key.slice(0, -suffix.length - 1) + ' · ' + featureLabels[suffix] : key;
};
export const statusTitle = (key: string) => Object.hasOwn(statusNames, key) ? statusNames[key] : key;
export function modelFrom(value: unknown): Model | undefined {
  if (!isRecord(value) || !isText(value.model_id) || !isText(value.asset_id)) return undefined;
  return {
    model_id: value.model_id, asset_id: value.asset_id,
    ...(isDate(value.training_start)?{training_start:value.training_start}:{}),
    training_end: isDate(value.training_end) ? value.training_end : undefined,
    replay_start: isDate(value.replay_start) ? value.replay_start : undefined,
    replay_end: isDate(value.replay_end) ? value.replay_end : undefined,
    state_names: Array.isArray(value.state_names) && value.state_names.every(isText) ? value.state_names : undefined,
    feature_names: Array.isArray(value.feature_names) ? value.feature_names.filter(isText) : [],
    feature_version: isText(value.feature_version) ? value.feature_version : undefined,
  };
}
export function sessionFrom(value: unknown): Session | undefined {
  if (!isRecord(value) || !isText(value.session_id) || !isText(value.model_id) || !isText(value.status) ||
      !isDate(value.start_date) || !isDate(value.end_date) || value.start_date > value.end_date) return undefined;
  const count = (item: unknown) => isFiniteNumber(item) && Number.isInteger(item) && item >= 0 ? item : undefined;
  return {
    session_id: value.session_id, model_id: value.model_id, status: value.status,
    start_date: value.start_date, end_date: value.end_date,
    result_count: count(value.result_count), expected_results: count(value.expected_results),
    warmup_count: count(value.warmup_count), warmup_required: count(value.warmup_required),
    error: isText(value.error) ? value.error : undefined,
  };
}
export function predictionFrom(value: unknown): Prediction | undefined {
  if (!isRecord(value) || !isDate(value.business_date) || !isText(value.state_name) ||
      !isFiniteNumber(value.state_id) || !Number.isInteger(value.state_id) || value.state_id < 0) return undefined;
  const close = numericText(value.close);
  if (close === undefined) return undefined;
  const probs = Array.isArray(value.probabilities)
    ? value.probabilities
    : [value.probability_0, value.probability_1, value.probability_2];
  const warning = rallyWatch(value.warning);
  const risk = riskWatch(value.risk_watch);
  return {
    ...(warning ? { warning } : {}),
    ...(isText(value.processed_at) && Number.isFinite(Date.parse(value.processed_at)) ? {processed_at:value.processed_at} : {}),
    ...(isText(value.event_id) ? {event_id:value.event_id} : {}),
    ...(risk ? { risk_watch: risk } : {}),
    business_date: value.business_date, close, state_id: value.state_id, state_name: value.state_name,
    // Preserve vector indices when an individual probability is missing or invalid.
    probabilities: probs.map(item =>
      isFiniteNumber(item) && item >= 0 && item <= 1 ? item : null),
  };
}
export function observationFrom(value: unknown): Observation | undefined {
  if (!isRecord(value) || !isDate(value.business_date) || !isRecord(value.features)) return undefined;
  const features = Object.fromEntries(Object.entries(value.features).filter((entry): entry is [string, number] =>
    isFiniteNumber(entry[1]) && (!isPercentFeature(entry[0]) || Number.isFinite(entry[1] * 100))));
  return Object.keys(features).length ? { business_date: value.business_date, features } : undefined;
}
/** An empty cursor follows the newest result. A fixed cursor never falls forward. */
export function replayFrame(rows: Prediction[], day: string) {
  const visible = day ? rows.filter(row => row.business_date <= day) : rows;
  const changes = visible.filter((row,i) => i === 0 || row.state_id !== visible[i-1].state_id);
  const start = changes.at(-1);
  return {visible, selected:visible.at(-1), changes, streak:start ? visible.length-visible.indexOf(start) : undefined};
}

export function timelineDays(rows: Prediction[], features: Observation[]) {
  const byDay = new Map(rows.map(row=>[row.business_date,row]));
  const values = new Map(features.map(row=>[row.business_date,row.features]));
  return [...new Set([...byDay.keys(),...values.keys()])].sort()
    .map(day=>({day,prediction:byDay.get(day),features:values.get(day)}));
}

export function ordered<T extends { business_date: string }>(rows: T[]): T[] {
  return [...new Map(rows.map(row => [row.business_date, row])).values()].sort((a, b) => a.business_date.localeCompare(b.business_date));
}

export type TodayPrediction = Prediction & {
  asset_id: string; model_id: string; state_names?: string[]; price_source?: string;
  indicator_as_of?: string; sentiment_as_of?: string;
};
export type ReplayHistory = { model: Model; session: Session; rows: Prediction[] };

export function todayFrom(value: unknown, expectedAsset: string): TodayPrediction | undefined {
  const row = predictionFrom(value);
  if (!row || !isRecord(value) || value.asset_id !== expectedAsset || !isText(value.model_id)) return undefined;
  return {
    ...row, asset_id: expectedAsset, model_id: value.model_id,
    state_names: Array.isArray(value.state_names) && value.state_names.every(isText) ? value.state_names : undefined,
    price_source: isText(value.price_source) ? value.price_source : undefined,
    indicator_as_of: isDate(value.indicator_as_of) ? value.indicator_as_of : undefined,
    sentiment_as_of: isDate(value.sentiment_as_of) ? value.sentiment_as_of : undefined,
  };
}

export function latestReplay(models: Model[], sessions: Session[], asset: string) {
  const candidates = new Map(models.filter(m => m.asset_id === asset).map(m => [m.model_id, m]));
  const session = sessions.filter(s => s.status === 'COMPLETED' && s.result_count !== 0 && candidates.has(s.model_id))
    .sort((a, b) => b.end_date.localeCompare(a.end_date) || b.model_id.localeCompare(a.model_id) ||
      (b.result_count ?? 0) - (a.result_count ?? 0))[0];
  return session ? { model: candidates.get(session.model_id)!, session } : undefined;
}

export function regimeCard(today?: TodayPrediction, history?: ReplayHistory) {
  const last = history?.rows.at(-1);
  if (today && (!last || today.business_date >= last.business_date)) {
    // Never attach a previous model's state dictionary or timeline to a new prediction.
    const matching = history?.model.model_id === today.model_id ? history : undefined;
    return { latest: today, modelId: today.model_id, today, names: today.state_names ?? matching?.model.state_names, history: matching };
  }
  if (!last || !history) return undefined;
  return { latest: last, modelId: history.model.model_id, today: undefined, names: history.model.state_names, history };
}

// API run IDs start with a sortable UTC timestamp. Explicit asset links override stored preferences.
export function preferredModel(models: Model[], asset: string, requestedId: string, storedId: string) {
  const candidates = models.filter(model => !asset || model.asset_id === asset)
    .sort((a, b) => b.model_id.localeCompare(a.model_id));
  const exact = candidates.find(model => model.model_id === requestedId);
  if (exact || asset) return exact ?? candidates[0];
  return candidates.find(model => model.model_id === storedId)
    ?? candidates.find(model => model.asset_id === '沪深300') ?? candidates[0];
}

export function offlineOnly<T extends { asset_id: string; model_id: string }>(online: Model[], archives: readonly T[]) {
  return archives.filter(file => !online.some(model =>
    model.asset_id === file.asset_id || model.model_id === file.model_id));
}

export function modelLabel(model:Model,options:Model[]) {
  const peers=options.filter(m=>m.asset_id===model.asset_id && m.training_end===model.training_end);
  const suffix=model.model_id.slice(-6);
  const unique=peers.filter(m=>m.model_id.endsWith(suffix)).length===1;
  return [model.asset_id,model.training_end,peers.length>1?(unique?suffix:model.model_id):''].filter(Boolean).join(' · ');
}

export function sessionLabel(item:Session) {
  return item.start_date.slice(2)+' 至 '+item.end_date.slice(2)+' · '+item.session_id.slice(-6);
}
