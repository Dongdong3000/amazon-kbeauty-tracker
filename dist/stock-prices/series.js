const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const dateOf = (ms) => new Date(ms).toISOString().slice(0, 10);
export const utc = (date) => Date.parse(date + 'T00:00:00Z');
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
export const isDate = (value) => typeof value === 'string' && isoDate.test(value) && Number.isFinite(utc(value)) && dateOf(utc(value)) === value;

export function boundary(end, period) {
  const year = Number(end.slice(0, 4));
  if (period === 'YTD') return (year - 1) + '-12-31';
  const targetYear = year - (period === '3Y' ? 3 : 5);
  const month = Number(end.slice(5, 7));
  const lastDay = new Date(Date.UTC(targetYear, month, 0)).getUTCDate();
  return dateOf(Date.UTC(targetYear, month - 1, Math.min(Number(end.slice(8)), lastDay)));
}

export function cleanPrices(data, symbol, limit, adjustments = []) {
  if (data?.symbol !== symbol || !Array.isArray(data.prices)) throw new Error('가격 데이터 형식 오류');
  const prices = new Map();
  const splits = data.splitAdjustments ?? adjustments;
  if (!Array.isArray(splits) || splits.some(s => !isDate(s.through) || !Number.isFinite(s.divisor) || s.divisor <= 0)) {
    throw new Error('분할 정보 형식 오류');
  }
  for (const row of data.prices) {
    if (!Array.isArray(row)) continue;
    const [date, close] = row;
    if (!isDate(date) || date > limit || !Number.isFinite(close) || close <= 0) continue;
    const adjusted = splits.reduce((value, s) => date <= s.through ? value / s.divisor : value, close);
    prices.set(date, { date, close, adjusted });
  }
  return [...prices.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// First position strictly after the given calendar date.
export function after(points, date) {
  let low = 0, high = points.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (points[mid].date <= date) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function makeWindow(prices, start, end) {
  const past = after(prices, start);
  const last = after(prices, end);
  if (!last || prices[last - 1].date < start) return null;
  const base = prices[past ? past - 1 : 0];
  const latest = prices[last - 1];
  const index = [{ date: base.date < start ? start : base.date, actual: base.date, value: 100 }];
  for (const p of prices.slice(past || 1, last)) index.push({ date: p.date, actual: p.date, value: 100 * p.adjusted / base.adjusted });
  const raw = prices.slice(past > 0 && prices[past - 1].date === start ? past - 1 : past, last)
    .map(p => ({ date: p.date, actual: p.date, value: p.close }));
  return { base, latest, index, raw, returnPct: (latest.adjusted / base.adjusted - 1) * 100, shortHistory: base.date > start };
}
