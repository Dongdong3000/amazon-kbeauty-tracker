// Run with Node 22+: node scripts/update-stock-prices.mjs
// Use --backfill to check older gaps. Existing rows are never overwritten.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const dataDir = path.join(root, 'dist', 'stock-prices', 'data');
const manifestFile = path.join(dataDir, 'index.json');
const now = new Date();
const dayMs = 86_400_000;
const backfill = process.argv.slice(2).includes('--backfill');
const referenceStart = new Date(now);
referenceStart.setUTCFullYear(referenceStart.getUTCFullYear() - 5);
const seedDate = new Date(+referenceStart - 45 * dayMs).toISOString().slice(0, 10);
const universe = [
  ['한국', 'KRW', '코스피', [
    ['192820.KS', '코스맥스'], ['278470.KS', '에이피알'], ['161890.KS', '한국콜마'],
    ['090430.KS', '아모레퍼시픽'], ['051900.KS', 'LG생활건강'], ['483650.KS', '달바글로벌'],
    ['002790.KS', '아모레퍼시픽홀딩스'], ['018250.KS', '애경산업']
  ]],
  ['한국', 'KRW', '코스닥', [
    ['251970.KQ', '펌텍코리아'], ['241710.KQ', '코스메카코리아'], ['257720.KQ', '실리콘투'],
    ['214150.KQ', '클래시스'], ['214450.KQ', '파마리서치'], ['018290.KQ', '브이티'],
    ['237880.KQ', '클리오'], ['114840.KQ', '아이패밀리에스씨'], ['352480.KQ', '씨앤씨인터내셔널']
  ]],
  ['미국', 'USD', 'NYSE', [['EL', '에스티 로더'], ['COTY', '코티'], ['ELF', 'e.l.f. 뷰티']]],
  ['미국', 'USD', 'NASDAQ', [['ULTA', '울타 뷰티']]],
  ['프랑스', 'EUR', 'Euronext Paris', [['OR.PA', '로레알'], ['MC.PA', 'LVMH']]],
  ['독일', 'EUR', 'Xetra', [['BEI.DE', '바이어스도르프']]],
  ['이탈리아', 'EUR', 'Euronext Milan', [['ICOS.MI', '인터코스']]],
  ['일본', 'JPY', '도쿄증권거래소', [
    ['4911.T', '시세이도'], ['4452.T', '카오'], ['4922.T', '고세홀딩스'], ['4927.T', '폴라 오르비스']
  ]],
  ['중국', 'CNY', '상하이증권거래소', [['603605.SS', '프로야'], ['600315.SS', '상하이자화']]]
].flatMap(([country, currency, market, companies]) => companies.map(([symbol, name]) => ({
  symbol, name, region: country === '한국' ? '국내' : '해외', country, currency, market
})));

async function readOptional(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function atomicWrite(file, contents) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(tmp, contents, { flag: 'wx' });
    await fs.rename(tmp, file);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

async function fetchChart(symbol, startDate) {
  // Pad the UTC request boundary to include Asia's first exchange-local day.
  const startMs = Date.parse(startDate) - dayMs;
  const params = new URLSearchParams({
    period1: String(Math.floor(startMs / 1000)), period2: String(Math.ceil(+now / 1000)),
    interval: '1d', events: 'splits', includePrePost: 'false'
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    const host = attempt === 1 ? 'query2' : 'query1';
    const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${params}`;
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(25000)
      });
      if (!response.ok) throw new Error(`Yahoo HTTP ${response.status}`);
      const json = await response.json();
      if (json.chart?.error) throw new Error(json.chart.error.description);
      const chart = json.chart?.result?.[0];
      if (!chart?.timestamp?.length || !chart.indicators?.quote?.[0]?.close?.length) {
        throw new Error('Yahoo returned no daily bars');
      }
      return chart;
    } catch (error) {
      if (attempt === 2) throw error;
      await sleep(600 * (2 ** attempt));
    }
  }
}

// Epochs are never truncated in UTC. A prior exchange-local date is final.
// For today's last bar, require both a matching dated exchange session and
// an observed quote from its close. This works with DST and shortened days.
function chartData(stock, result) {
  const { meta } = result;
  if (meta.symbol !== stock.symbol || meta.currency !== stock.currency || meta.instrumentType !== 'EQUITY') {
    throw new Error('Unexpected Yahoo listing: ' + [meta.symbol, meta.currency, meta.instrumentType].join('/'));
  }
  if (!meta.exchangeTimezoneName) throw new Error('Missing exchange time zone');
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: meta.exchangeTimezoneName, year: 'numeric', month: '2-digit', day: '2-digit'
  });
  const dateOf = epoch => fmt.format(new Date(epoch * 1000));
  const today = dateOf(+now / 1000);
  const clockFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: meta.exchangeTimezoneName, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const quoteTime = Number.isFinite(meta.regularMarketTime) ? meta.regularMarketTime : 0;
  const clockOfQuote = clockFormatter.format(new Date(quoteTime * 1000));
  const clockNow = clockFormatter.format(now);
  // Yahoo's KRX schedule can still list 15:00. Never accept that as the
  // regular close. The other exchanges use Yahoo's dated trading session.
  const localClose = { '한국': '15:30', '일본': '15:30', '중국': '15:00' }[stock.country];
  const session = meta.currentTradingPeriod?.regular;
  const currentFinal = Number.isFinite(session?.end) && dateOf(session.end) === today
    && Number.isFinite(session.start) && session.start < session.end && dateOf(session.start) === today
    && +now >= (session.end + 30 * 60) * 1000
    && quoteTime >= session.end - 120 && dateOf(quoteTime) === today
    && (stock.country !== '한국' || clockNow >= '17:00')
    && (!localClose || clockOfQuote >= localClose);
  const quote = result.indicators.quote[0];
  const bars = new Map();
  result.timestamp.forEach((epoch, i) => {
    if (!Number.isFinite(epoch) || !(quote.volume?.[i] > 0)) return;
    const date = dateOf(epoch);
    let close = quote.close[i];
    // Yahoo can publish a null Asian daily close for the previous local
    // session while already reporting its actual closing print in metadata.
    const verifiedAsianClose = localClose && date === dateOf(quoteTime)
      && clockOfQuote >= localClose && Number.isFinite(quote.low?.[i]) && Number.isFinite(quote.high?.[i])
      && meta.regularMarketPrice >= quote.low[i] && meta.regularMarketPrice <= quote.high[i];
    if (close == null && verifiedAsianClose && (date < today || currentFinal)) close = meta.regularMarketPrice;
    if (!Number.isFinite(close) || close <= 0) return;
    if (date > today || (date === today && (!currentFinal
      || Math.abs(close - meta.regularMarketPrice) > Math.max(0.000001, close * 0.000001)))) return;
    bars.set(date, close);
  });
  if (!bars.size) throw new Error('No completed trading sessions');
  const splitEvents = Object.values(result.events?.splits ?? {}).map(event => ({
    date: dateOf(event.date), divisor: event.numerator / event.denominator
  })).filter(event => Number.isFinite(event.divisor) && event.divisor > 0 && event.divisor !== 1);
  return { bars, splitEvents, meta };
}

function validateArchive(doc, symbol) {
  let previous = '';
  if (doc.symbol !== symbol || !Array.isArray(doc.prices)) throw new Error('Invalid saved archive');
  for (const [date, close] of doc.prices) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= previous || !Number.isFinite(close) || close <= 0) {
      throw new Error('Invalid saved close at ' + date);
    }
    previous = date;
  }
  if (!(doc.splitAdjustments ?? []).every(a => /^\d{4}-\d{2}-\d{2}$/.test(a.through) && Number.isFinite(a.divisor) && a.divisor > 0)) {
    throw new Error('Invalid saved split adjustment');
  }
}

function divisorAt(date, adjustments) {
  return adjustments.reduce((value, adj) => date <= adj.through ? value * adj.divisor : value, 1);
}

function pricesText(doc) {
  const head = JSON.stringify({ symbol: doc.symbol, splitAdjustments: doc.splitAdjustments });
  return head.slice(0, -1) + ',"prices":[\n' + doc.prices.map(row => JSON.stringify(row)).join(',\n') + '\n]}\n';
}

async function updateStock(stock) {
  const file = encodeURIComponent(stock.symbol) + '.json';
  const location = path.join(dataDir, file);
  const saved = await readOptional(location, { symbol: stock.symbol, prices: [], splitAdjustments: [] });
  validateArchive(saved, stock.symbol);
  const first = saved.prices[0]?.[0];
  const last = saved.prices.at(-1)?.[0];
  const startDate = last && !backfill
    ? new Date(Date.parse(last) - 14 * dayMs).toISOString().slice(0, 10)
    : first && first < seedDate ? first : seedDate;
  const chart = await fetchChart(stock.symbol, startDate);
  const { bars, splitEvents, meta } = chartData(stock, chart);
  const lastSaved = saved.prices.at(-1);
  const lastSourceDate = [...bars.keys()].at(-1);
  if (!lastSaved && +now - Date.parse(lastSourceDate) > 35 * dayMs) throw new Error('Listing has no recent trades');
  // Historical chart closes are restated by Yahoo on splits. Preserve the old
  // archive bytes and tell the viewer how to compare across a split boundary.
  const adjustments = [...(saved.splitAdjustments ?? [])];
  if (lastSaved && bars.has(lastSaved[0])) {
    const splits = splitEvents.filter(s => s.date > lastSaved[0] && s.date <= lastSourceDate);
    const divisor = splits.reduce((v, s) => v * s.divisor, 1);
    if (divisor !== 1) {
      const previous = lastSaved[1] / divisorAt(lastSaved[0], adjustments);
      const source = bars.get(lastSaved[0]);
      if (Math.abs(previous / divisor / source - 1) < 0.005) adjustments.push({ through: lastSaved[0], divisor });
      else if (Math.abs(previous / source - 1) >= 0.005) throw new Error('Unresolved split factor in saved overlap');
    }
  }
  const rows = new Map(saved.prices);
  for (const [date, close] of bars) {
    if (date >= startDate && !rows.has(date)) rows.set(date, close * divisorAt(date, adjustments));
  }
  const added = rows.size - saved.prices.length;
  const prices = [...rows].sort(([a], [b]) => a.localeCompare(b));
  if (added || adjustments.length !== (saved.splitAdjustments?.length ?? 0)) {
    await atomicWrite(location, pricesText({ symbol: stock.symbol, prices, splitAdjustments: adjustments }));
  }
  const entry = { ...stock, file, timezone: meta.exchangeTimezoneName,
    sourceName: meta.longName || meta.shortName || stock.symbol, firstDate: prices[0][0],
    lastDate: prices.at(-1)[0], count: prices.length };
  return { entry, added };
}

async function run() {
  const existing = await readOptional(manifestFile, { stocks: [] });
  if (!Array.isArray(existing.stocks)) throw new Error('Invalid manifest');
  const entries = new Map(existing.stocks.map(item => [item.symbol, item]));
  let pending = 0;
  let newRows = 0;
  const errors = [];
  async function worker() {
    while (pending < universe.length) {
      const stock = universe[pending++];
      try {
        const { entry, added } = await updateStock(stock);
        entries.set(stock.symbol, entry);
        newRows += added;
        console.log(`${stock.symbol} ${entry.sourceName}: +${added}, ${entry.firstDate}..${entry.lastDate}`);
      } catch (e) {
        errors.push(`${stock.symbol}: ${e.message}`);
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  const order = [...new Set([...universe.map(s => s.symbol), ...entries.keys()])];
  const stocks = order.filter(s => entries.has(s)).map(s => entries.get(s));
  if (stocks.length && (newRows || JSON.stringify(stocks) !== JSON.stringify(existing.stocks))) {
    await atomicWrite(manifestFile, JSON.stringify({ updatedAt: now.toISOString(), stocks }, null, 2) + '\n');
  }
  console.log(`${stocks.length} indexed symbols; ${newRows} added closes; ${errors.length} failed`);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  }
}

async function main() {
  await fs.mkdir(dataDir, { recursive: true });
  const lock = path.join(root, '.stock-prices-update.lock');
  let fd;
  try {
    fd = await fs.open(lock, 'wx');
    await fd.writeFile(JSON.stringify({ host: os.hostname(), pid: process.pid, startedAt: now.toISOString() }));
    await run();
  } finally {
    if (fd) {
      await fd.close();
      await fs.unlink(lock);
    }
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
