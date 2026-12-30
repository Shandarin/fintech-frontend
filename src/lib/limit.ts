/** Limit concurrent requests across components, including queued work after navigation. */
export function requestLimit(size: number) {
  const queue: (() => void)[] = [];
  let available = size;
  return async function run<T>(signal: AbortSignal, task: () => Promise<T>): Promise<T> {
    if (available) available--;
    else await new Promise<void>(resolve => queue.push(resolve));
    try {
      signal.throwIfAborted();
      return await task();
    } finally {
      const next = queue.shift();
      if (next) next();
      else available++;
    }
  };
}
