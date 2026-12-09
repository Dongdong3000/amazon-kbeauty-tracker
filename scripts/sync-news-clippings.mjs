import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const channel = 'cosmeticsS2DS';
const archivePath = resolve('dist/research-archive/data/news-clippings.json');
const channelUrl = `https://t.me/s/${channel}`;

function decodeHtml(value) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return value.replace(/&(#(?:x[0-9a-f]+|\d+)|[a-z]+);/gi, (match, code) => {
    if (code.startsWith('#')) {
      const point = code[1]?.toLowerCase() === 'x'
        ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return Number.isFinite(point) && point > 0 && point <= 0x10ffff
        ? String.fromCodePoint(point) : match;
    }
    return named[code.toLowerCase()] ?? match;
  });
}

function plainText(html) {
  return decodeHtml(html.replace(/<br\s*\/?\s*>/gi, '\n').replace(/<[^>]*>/g, ''));
}

function parseArticleLines(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const heading = lines.findIndex(line => /\bDaily News Clippings?\b/i.test(line));
  if (heading < 0) return null;

  const articles = [];
  let current = null;
  for (const line of lines.slice(heading + 1)) {
    if (/^\*{3,}$/.test(line)) break;
    const link = line.match(/^-?\s*link\s*:\s*(https?:\/\/\S+)/i);
    if (link) {
      if (current?.title) {
        try {
          const url = new URL(link[1]);
          if (url.protocol === 'http:' || url.protocol === 'https:') {
            articles.push({ ...current, url: url.href });
          }
        } catch { /* Ignore malformed links. */ }
      }
      current = null;
    } else if (!/^https?:\/\//i.test(line)) {
      const content = line.replace(/^[-•]\s*/, '').replace(/^\*+|\*+$/g, '');
      if (!current) current = { title: content, summaries: [] };
      else current.summaries.push(content);
    }
  }
  return { heading: lines[heading], articles };
}

export function parsePage(html) {
  const markers = [...html.matchAll(/data-post="cosmeticsS2DS\/(\d+)"/g)];
  return markers.map((marker, index) => {
    const part = html.slice(marker.index, markers[index + 1]?.index ?? html.length);
    const body = part.match(/<div class="tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/);
    const timestamp = part.match(/<time datetime="([^"]+)"/);
    if (!body || !timestamp) return null;
    const parsed = parseArticleLines(plainText(body[1]));
    if (!parsed?.articles.length) return null;
    const dateParts = parsed.heading.match(/\((?:(\d{4})\/)?(\d{1,2})\/(\d{1,2})\)/);
    if (!dateParts) return null;
    const postedAt = timestamp[1];
    const koreaTime = new Date(Date.parse(postedAt) + 9 * 60 * 60 * 1000);
    const year = Number(dateParts[1] ?? koreaTime.getUTCFullYear());
    const month = Number(dateParts[2]);
    const day = Number(dateParts[3]);
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) return null;
    const messageId = Number(marker[1]);
    return {
      date,
      message_id: messageId,
      message_url: `https://t.me/${channel}/${messageId}`,
      posted_at: postedAt,
      articles: parsed.articles,
    };
  }).filter(Boolean);
}

async function getPage(before) {
  const url = before ? `${channelUrl}?before=${before}` : channelUrl;
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NewsClippingArchive/1.0)' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Telegram page returned HTTP ${response.status}: ${url}`);
  return response.text();
}

async function sync() {
  const existing = await readFile(archivePath, 'utf8').then(JSON.parse).catch(error => {
    if (error.code === 'ENOENT') return { channel, clippings: [] };
    throw error;
  });
  const byId = new Map(existing.clippings.map(clipping => [clipping.message_id, clipping]));
  const seen = new Set();
  let before;
  let pages = 0;
  while (pages++ < 200) {
    const html = await getPage(before);
    const ids = [...html.matchAll(/data-post="cosmeticsS2DS\/(\d+)"/g)].map(match => Number(match[1]));
    const newIds = ids.filter(id => !seen.has(id));
    if (!newIds.length) break;
    newIds.forEach(id => seen.add(id));
    parsePage(html).forEach(clipping => byId.set(clipping.message_id, clipping));
    const oldest = Math.min(...ids);
    if (oldest <= 1 || oldest === before) break;
    before = oldest;
  }
  if (!seen.size) throw new Error('Telegram returned no channel posts; archive was not changed.');
  const archive = {
    channel,
    clippings: [...byId.values()].sort((a, b) => b.date.localeCompare(a.date) || b.message_id - a.message_id),
  };
  const output = `${JSON.stringify(archive, null, 2)}\n`;
  await mkdir(dirname(archivePath), { recursive: true });
  const oldOutput = await readFile(archivePath, 'utf8').catch(() => '');
  if (output !== oldOutput) await writeFile(archivePath, output, 'utf8');
  console.log(`NEWS_CLIPPINGS_${output === oldOutput ? 'UNCHANGED' : 'UPDATED'} posts=${archive.clippings.length} links=${archive.clippings.reduce((n, item) => n + item.articles.length, 0)} pages=${pages}`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  sync().catch(error => { console.error(error); process.exitCode = 1; });
}
