import { requestJson } from './httpClient';
import { predictionFrom, observationFrom, ordered, type Prediction, type Observation } from '../features/replay/model';

export const STATIC_MODELS = [
  {
    key: 'global-equity', model_id: '20261125T143449506245Z-e12fc398', asset_id: '标普500', feature_version: 'global-equity-v1',
    feature_names: ['标普500_return_1d', '标普500_momentum_5d', '标普500_momentum_20d', '标普500_volatility_20d', '标普500_ma_deviation_20d', '标普500_drawdown_60d', '道琼斯工业平均_return_1d', '道琼斯工业平均_momentum_20d', '纳斯达克100_return_1d', '纳斯达克100_momentum_20d', '英国富时100_return_1d', '英国富时100_momentum_20d', '泛欧斯托克50_return_1d', '泛欧斯托克50_momentum_20d', '日经225_return_1d', '日经225_momentum_20d', '美元指数DXY_return_1d', '美元指数DXY_momentum_20d', '欧元兑美元_return_1d', '欧元兑美元_momentum_20d', '美元兑日元_return_1d', '美元兑日元_momentum_20d', '美元兑离岸人民币_return_1d', '美元兑离岸人民币_momentum_20d', 'vix_return_1d', 'vix_level', 'ovx_return_1d', 'ovx_level'],
    path: '/model-output/20261125T143449506245Z-e12fc398.json',
  },
  {
    key: 'commodity', model_id: '20261125T143646657107Z-fc60d8fe', asset_id: 'COMEX黄金期货', feature_version: 'commodity-v1',
    feature_names: ['COMEX黄金期货_return_1d', 'COMEX黄金期货_momentum_5d', 'COMEX黄金期货_momentum_20d', 'COMEX黄金期货_volatility_20d', 'COMEX黄金期货_ma_deviation_20d', 'COMEX黄金期货_drawdown_60d', 'COMEX铜期货_return_1d', 'COMEX铜期货_momentum_20d', 'Brent原油_return_1d', 'Brent原油_momentum_20d', 'WTI原油_return_1d', 'WTI原油_momentum_20d', '波罗的海干散货指数BDI_return_1d', '波罗的海干散货指数BDI_momentum_20d', 'brent_wti_spread', 'gold_copper_ratio'],
    path: '/model-output/20261125T143646657107Z-fc60d8fe.json',
  },
];

export type StaticModel = typeof STATIC_MODELS[number];

export type StaticSnapshot = { modelId: string; rows: Prediction[]; observations: Observation[] };

function parseStaticRow(value: unknown): Prediction | undefined {
  if (!predictionFrom(value)) return undefined;
  const row = value as Record<string, unknown>;
  const probs = [
    row.probability_0,
    row.probability_1,
    row.probability_2,
  ];
  const probabilities = probs.map(item =>
    typeof item === 'number' && Number.isFinite(item) && item >= 0 && item <= 1 ? item : null
  );
  return {
    business_date: String(row.business_date),
    close: String(row.close),
    state_id: Number(row.state_id),
    state_name: String(row.state_name),
    probabilities,
  };
}

export async function loadStaticModel(model: StaticModel, signal?: AbortSignal): Promise<StaticSnapshot> {
  const result = await requestJson('', model.path, { signal });
  if (result.status < 200 || result.status >= 300) {
    throw Object.assign(new Error(`HTTP ${result.status}`), { status: result.status });
  }
  const body = result.body;
  if (!Array.isArray(body)) throw new Error('Invalid model output format');
  const rows = ordered(body.flatMap((row: unknown) => parseStaticRow(row) || []));
  // Static JSON does not include features; expose close price as a synthetic observation.
  const observations: Observation[] = rows.map(row => ({
    business_date: row.business_date,
    features: { close: Number(row.close) },
  }));
  return { modelId: model.model_id, rows, observations };
}
