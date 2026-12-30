import { hasQuoteValue, type Quote } from './quotes';

export function monthsBefore(end: string, months: number) {
  const cutoff = new Date(end);
  if (months) {
    const day = cutoff.getUTCDate();
    cutoff.setUTCDate(1);
    cutoff.setUTCMonth(cutoff.getUTCMonth() - months + 1, 0);
    cutoff.setUTCDate(Math.min(day, cutoff.getUTCDate()));
  }
  return cutoff.toISOString().slice(0, 10);
}

export function comparePrices(items: { id: string; rows: Quote[] }[], months: number, daily = false, commonOnly = false) {
  if (items.length < 2) return;
  const prices = items.map(item => new Map(item.rows.map(row =>
    [row.business_date, daily ? (row.daily_return == null ? null : row.daily_return * 100) : hasQuoteValue(row) ? Number(row.value) : null] as const)));
  const dates = Array.from(new Set(items.flatMap(item => item.rows.map(row => row.business_date)))).sort();
  const common = dates.filter(date => prices.every(series => series.get(date) != null));
  const end = common.at(-1);
  if (!end) return;
  const cutoff = monthsBefore(end, months);
  const start = common.find(date => !months || date >= cutoff);
  if (!start || start === end || (!daily && prices.some(series => series.get(start) === 0))) return;
  const window = (commonOnly ? common : dates).filter(date => date >= start && date <= end);
  return { start, end, series: items.map(({ id }, index) => {
    const values = prices[index];
    const base = values.get(start)!;
    const data = window.map(date => {
      const value = values.get(date);
      return [Date.parse(date), value == null ? null : daily ? value : (value / base - 1) * 100] as [number, number | null];
    });
    return { id, data, change: data[data.length - 1][1]! };
  }) };
}
