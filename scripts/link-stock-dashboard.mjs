import {readFile, writeFile} from 'node:fs/promises';

// The Amazon publisher periodically regenerates both entry pages.
for (const [file, href] of [
  ['dist/index.html', 'stock-prices/'],
  ['dist/dashboard/index.html', '../stock-prices/'],
]) {
  const url = new URL('../' + file, import.meta.url);
  const html = await readFile(url, 'utf8');
  if (html.includes('id="stock-prices-link"')) continue;
  if (!html.includes('</header>')) throw new Error('Dashboard header missing in ' + file);
  const nav = '<nav id="stock-prices-link" aria-label="대시보드" style="margin:0 0 18px"><a style="color:#17634e;font-size:1rem;font-weight:650" href="' + href + '">국내외 뷰티 기업 주가 비교</a></nav>';
  await writeFile(url, html.replace('</header>', '</header>\n  ' + nav));
}
