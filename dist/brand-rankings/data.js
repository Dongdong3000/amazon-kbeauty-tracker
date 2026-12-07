import { brandKey, fromTitle, resolveBrand } from './aliases.js';

export const MARKET_CODES = ['US', 'UK', 'FR', 'DE', 'IT', 'ES'];
const archive = new URL('../data/snapshots/', import.meta.url);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const missingBrand = /^(?:미분류(?:\s*후보)?|확인\s*필요|unknown(?: brand)?|unclassified|generic|not available|n\/?a|no brand|unbranded|[-–—])$/iu;
const sorting = new Intl.Collator('ko', { sensitivity: 'base', numeric: true });

async function fetchArchive(path) {
  return fetch(new URL(path, archive), { cache: 'no-cache' });
}

export async function loadDates() {
  const response = await fetchArchive('index.json');
  if (!response.ok) throw new Error('아카이브 날짜 목록을 불러오지 못했습니다.');
  const index = await response.json();
  if (!Array.isArray(index.dates)) throw new Error('아카이브 날짜 형식이 올바르지 않습니다.');
  return [...new Set(index.dates.filter(d => typeof d === 'string' && datePattern.test(d)))].sort().reverse();
}

const text = s => typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '';

function classify(product) {
  const kBrand = text(product.canonical_brand);
  if (kBrand && !missingBrand.test(kBrand)) {
    const known = resolveBrand(kBrand);
    // canonical_brand is the archive's separate K-beauty field. If a name
    // conflicts with the origin registry, keep its origin unverified.
    return { name: known?.name || kBrand, group: !known || known.group === 'K-뷰티' ? 'K-뷰티' : '미분류' };
  }
  const name = text(product.brand) || text(product.store_brand);
  if (name && missingBrand.test(name)) return null;
  if (name) return resolveBrand(name) || { name, group: '미분류' };
  return fromTitle(text(product.title));
}

function emptyMarket(reason) {
  return { status: 'missing', sourceKind: 'none', reason, observed: 0, unclassified: 0, originUnknown: 0 };
}

function asinOf(row) {
  const asin = text(row.asin).toUpperCase();
  if (/^[A-Z0-9]{10}$/.test(asin)) return asin;
  // A directly recorded Amazon product permalink is equivalent evidence.
  return (text(row.url).match(/^https?:\/\/(?:www\.)?amazon\.(?:com|co\.uk|de|fr|it|es)\/(?:[^/?#]+\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})(?:[/?#]|$)/i)?.[1] || '').toUpperCase();
}

function readMarket(snapshot, code) {
  if (!snapshot || typeof snapshot !== 'object' || (snapshot.market_code && snapshot.market_code !== code)) {
    return { quality: emptyMarket('invalid-snapshot'), records: [] };
  }
  const hasAll = Array.isArray(snapshot.all_products) && snapshot.all_products.length > 0;
  const rows = hasAll ? snapshot.all_products : (Array.isArray(snapshot) ? snapshot : snapshot.products);
  if (!Array.isArray(rows)) return { quality: emptyMarket('invalid-snapshot'), records: [] };
  const onlyTracked = !hasAll || (snapshot.all_products_complete === false && rows.length < 100 &&
    rows.length === snapshot.products?.length && rows.every(r => typeof r?.canonical_brand === 'string'));
  const recovered = snapshot.source === 'phone_capture_ocr';
  const byRank = new Map(), conflicts = new Set();
  for (const row of rows) {
    if (!row || row.rank == null) continue;
    const rank = Number(row.rank), asin = asinOf(row);
    if (!asin || !Number.isInteger(rank) || rank < 1 || rank > 100) continue;
    if (byRank.has(rank) && byRank.get(rank).asin !== asin) conflicts.add(rank);
    else if (!byRank.has(rank)) byRank.set(rank, { asin, row });
  }
  const distinct = new Set(), records = [];
  for (const rank of [...byRank.keys()].sort((a,b) => a-b)) {
    if (conflicts.has(rank)) continue;
    const { asin, row } = byRank.get(rank);
    if (distinct.has(asin)) continue;
    distinct.add(asin);
    records.push(classify(row));
  }
  const observed = records.length;
  const full = hasAll && !recovered && snapshot.complete !== false && snapshot.all_products_complete !== false && observed === 100;
  const reason = full ? '' : recovered ? 'ocr' : onlyTracked ? 'tracked-only' : 'incomplete';
  return {
    quality: { status: full ? 'full' : 'partial', sourceKind: onlyTracked ? 'subset' : 'all', reason, observed,
      unclassified: records.filter(r => !r).length, originUnknown: records.filter(r => r?.group === '미분류').length },
    records
  };
}

async function loadMarket(date, code) {
  try {
    const response = await fetchArchive(date + '/' + code + '.json');
    if (!response.ok) return { quality: emptyMarket(response.status === 404 ? 'no-snapshot' : 'fetch-error'), records: [] };
    return readMarket(await response.json(), code);
  } catch {
    return { quality: emptyMarket('fetch-error'), records: [] };
  }
}

export async function loadRanking(date) {
  if (typeof date !== 'string' || !datePattern.test(date)) throw new Error('날짜 형식이 올바르지 않습니다.');
  const snapshots = await Promise.all(MARKET_CODES.map(code => loadMarket(date, code)));
  const markets = {}, groups = new Map();
  MARKET_CODES.forEach((code, i) => {
    markets[code] = snapshots[i].quality;
    for (const brand of snapshots[i].records) {
      if (!brand) continue;
      const key = brandKey(brand.name) || brand.name;
      let row = groups.get(key);
      if (!row) {
        row = { name: brand.name, group: brand.group, counts: {}, total: 0, rank: 0 };
        groups.set(key, row);
      } else if (row.group !== brand.group) row.group = '미분류';
      row.counts[code] = (row.counts[code] || 0) + 1;
      row.total++;
    }
  });
  const rows = [...groups.values()].sort((a, b) => b.total - a.total || sorting.compare(a.name, b.name));
  rows.forEach((row, i) => {
    row.rank = i && row.total === rows[i-1].total ? rows[i-1].rank : i + 1;
    for (const code of MARKET_CODES) {
      row.counts[code] ??= markets[code].status === 'full' ? 0 : null;
    }
  });
  return { date, markets, rows };
}
