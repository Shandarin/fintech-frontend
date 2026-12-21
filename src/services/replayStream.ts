import { isRecord, isText } from '../lib/validation';
import { observationFrom, ordered, predictionFrom, sessionFrom, type Session, type Snapshot } from '../features/replay/model';
import { pages } from './pagedApi';
import { read } from './replay';

const finished = (s: Session) => ['COMPLETED','FAILED','CANCELLED','STOPPED'].includes(s.status);

export function replayUpdate(message: unknown, session: Session, seen: Set<string>) {
  if (!isRecord(message) || message.type !== 'regime_update' || !isRecord(message.item)) return;
  const item = message.item;
  if (item.session_id !== session.session_id || item.model_id !== session.model_id ||
      !isText(item.event_id) || message.event_id !== item.event_id || seen.has(item.event_id)) return;
  const row = predictionFrom(item);
  if (!row || row.business_date < session.start_date || row.business_date > session.end_date) return;
  seen.add(item.event_id);
  const feature = message.features;
  const observation = isRecord(feature) && feature.session_id === session.session_id &&
    feature.event_id === item.event_id && feature.business_date === row.business_date ? observationFrom(feature) : undefined;
  return { row, observation };
}

// A recovery can insert a missing day behind both date cursors. One full read
// after completion is necessary only if the final date sets still disagree.
export function incompleteReplay(session: Session, rows: ReadonlyMap<string, unknown>, features: ReadonlyMap<string, unknown>) {
  const expected = session.expected_results ?? session.result_count;
  return session.status === 'COMPLETED' && expected !== undefined &&
    (rows.size !== expected || features.size !== expected || [...rows.keys()].some(day => !features.has(day)));
}

// Keep REST cursors separate from the newest socket message. A frame received before
// reconnect reconciliation must not move the cursor past a missing trading date.
export function watchReplay(initial: Session, callbacks: {
  snapshot: (snapshot: Snapshot) => void;
  session: (session: Session) => void;
  failure: (cause: unknown) => void;
}) {
  const id = initial.session_id;
  const controller = new AbortController();
  const { signal } = controller;
  let current = initial;
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout>, flush: ReturnType<typeof setTimeout> | undefined;
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  let loading = false, pending = false, reconciled = false;
  let statesCursor = '', featuresCursor = '';
  const seen = new Set<string>();
  const rows = new Map<string, Snapshot['rows'][number]>();
  const observations = new Map<string, Snapshot['observations'][number]>();
  function publish() {
    if (flush || signal.aborted) return;
    flush = setTimeout(() => {
      flush = undefined;
      if (!signal.aborted) callbacks.snapshot({ sessionId: id, rows: ordered([...rows.values()]), observations: ordered([...observations.values()]) });
    }, 32);
  }
  function updateSession(value: unknown) {
    const next = sessionFrom(value);
    if (!next || next.session_id !== id || next.model_id !== initial.model_id) return;
    current = next;
    callbacks.session(next);
    // Advance beyond pushed rows only after the server confirms the complete prefix.
    if (!loading && next.result_count === rows.size && observations.size === rows.size &&
        rows.size > 0 && [...rows.keys()].every(day => observations.has(day))) {
      statesCursor = featuresCursor = [...rows.keys()].sort().at(-1)!;
    }
    if (finished(next)) {
      clearTimeout(retry);
      socket?.close();
      scheduleSync();
    } else if (next.result_count !== undefined && next.result_count > rows.size) scheduleSync();
  }
  function scheduleSync() {
    if (scheduled || signal.aborted) return;
    scheduled = setTimeout(() => { scheduled = undefined; void sync(); }, 300);
  }
  async function sync() {
    if (loading) { pending = true; return; }
    loading = true;
    const params = (cursor: string) => ({ session_id: id, ...(cursor ? { cursor } : {}) });
    try {
      const [states, features] = await Promise.all([
        pages<unknown>('api/v1/regimes', signal, params(statesCursor)),
        pages<unknown>('api/v1/features', signal, params(featuresCursor)),
      ]);
      if (signal.aborted) return;
      for (const raw of states) {
        const row = predictionFrom(raw);
        if (!row || !isRecord(raw) || raw.session_id !== id) throw new Error('状态记录异常');
        rows.set(row.business_date, row);
        if (isText(raw.event_id)) seen.add(raw.event_id);
        if (row.business_date > statesCursor) statesCursor = row.business_date;
      }
      for (const raw of features) {
        const row = observationFrom(raw);
        if (!row || !isRecord(raw) || raw.session_id !== id) throw new Error('特征记录异常');
        observations.set(row.business_date, row);
        if (row.business_date > featuresCursor) featuresCursor = row.business_date;
      }
      if (incompleteReplay(current, rows, observations)) {
        if (reconciled) throw new Error('回放记录与完成数量不一致，请重试');
        statesCursor = featuresCursor = '';
        reconciled = true;
        pending = true;
      } else publish();
    } catch (cause) {
      if (!signal.aborted) callbacks.failure(cause);
    } finally {
      loading = false;
      if (pending && !signal.aborted) { pending = false; scheduleSync(); }
    }
  }
  function connect() {
    if (signal.aborted || finished(current)) return;
    const url = new URL('/ws/v1/regimes', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('session_id', id);
    try {
      const ws = new WebSocket(url);
      socket = ws;
      ws.onmessage = event => {
        if (signal.aborted || socket !== ws) return;
        try {
          const message = JSON.parse(event.data);
          if (message.type === 'snapshot') {
            if (isRecord(message.data) && message.data.ready && rows.size === 0 && !loading) scheduleSync();
            return;
          }
          if (message.type === 'session_update') { updateSession(message.session); return; }
          if (message.type === 'dependency_error') { ws.close(); return; }
          const update = replayUpdate(message, initial, seen);
          if (!update) return;
          rows.set(update.row.business_date, update.row);
          if (update.observation) observations.set(update.row.business_date, update.observation);
          else scheduleSync();
          publish();
        } catch { ws.close(); }
      };
      ws.onerror = () => ws.close();
      ws.onclose = () => {
        if (!signal.aborted && !finished(current)) retry = setTimeout(() => { void sync(); connect(); }, 2000);
      };
    } catch { if (!signal.aborted) retry = setTimeout(connect, 2000); }
  }
  void sync();
  connect();
  const fallback = finished(initial) ? undefined : setInterval(async () => {
    if (signal.aborted || finished(current) || socket?.readyState === WebSocket.OPEN) return;
    try {
      const status = await read<unknown>('stream/sessions/' + encodeURIComponent(id), signal);
      if (!signal.aborted) { updateSession(status); void sync(); }
    } catch (cause) { if (!signal.aborted) callbacks.failure(cause); }
  }, 5000);
  return () => {
    controller.abort(); clearTimeout(scheduled); clearTimeout(retry); clearTimeout(flush); clearInterval(fallback);
    socket?.close();
  };
}
