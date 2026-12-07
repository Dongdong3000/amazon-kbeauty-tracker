import {copyFile, readFile, writeFile} from 'node:fs/promises';

const root = new URL('../', import.meta.url);
// The daily Amazon export writes its ranking page to both URLs. Restore the
// category map at the root whenever Pages builds that export.
await copyFile(new URL('site-src/home.html', root), new URL('dist/index.html', root));

const amazon = new URL('dist/dashboard/index.html', root);
let page = await readFile(amazon, 'utf8');
page = page.replace(/<nav id="(?:stock-prices-link|hub-navigation)"[\s\S]*?<\/nav>\s*/, '');
if (!page.includes('</header>')) throw new Error('Amazon dashboard header missing');
const nav = '<nav id="hub-navigation" aria-label="대시보드 탐색" style="display:flex;flex-wrap:wrap;gap:1.25rem;margin:0 0 18px;font-size:1rem;font-weight:650"><a href="../" style="color:#175d4c">전체 대시보드</a><a href="../brand-rankings/" style="color:#175d4c">브랜드별 SKU 비교</a><a href="../stock-prices/" style="color:#175d4c">주요 기업 주가 추이</a></nav>';
page = page.replace(/<\/header>\s*/, '</header>\n  ' + nav + '\n  ');
const comparison = (await readFile(new URL('site-src/amazon-comparison.html', root), 'utf8')).trim();
page = page.replace(/<section class="panel section" id="brand-comparison"[\s\S]*?<\/section>\s*/, '');
const archive = '<section class="panel section" id="archive">';
if (!page.includes(archive)) throw new Error('Amazon dashboard archive section missing');
page = page.replace(archive, comparison + '\n  ' + archive);
for (const [heading, id] of [['일별 베스트셀러 SKU 추이','sku-history'], ['시장별 브랜드 SKU 추이','brand-history']]) {
  if (page.includes(`id="${id}"`)) continue;
  const marker = `<h2>${heading}</h2>`;
  if (!page.includes(marker)) throw new Error('Amazon dashboard section missing: ' + heading);
  page = page.replace(marker, `<h2 id="${id}">${heading}</h2>`);
}
await writeFile(amazon, page);
