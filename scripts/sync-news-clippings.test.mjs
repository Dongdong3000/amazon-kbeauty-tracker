import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePage } from './sync-news-clippings.mjs';

test('archives only dated news posts and accepts both summary styles', () => {
  const html = `
    <div data-post="cosmeticsS2DS/42"><div class="tgme_widget_message_text">
      [대신증권 화장품 김다혜]<br/><br/>(12/10) Daily News Clippings<br/><br/>
      <b>첫 기사 &amp; 변화</b><br/>-첫 요약<br/>- link: <a href="https://buly.kr/abc">https://buly.kr/abc</a><br/><br/>
      <b>두 번째 기사</b><br/>하이픈 없는 요약<br/>link: <a href="https://myip.kr/def">https://myip.kr/def</a><br/><br/>***
    </div><time datetime="2026-12-09T21:30:00+00:00"></time></div>
    <div data-post="cosmeticsS2DS/43"><div class="tgme_widget_message_text">(12/10) Daily Amazon Ranking<br/>link: https://example.com</div><time datetime="2026-12-09T21:31:00+00:00"></time></div>
  `;
  const items = parsePage(html);
  assert.equal(items.length, 1);
  assert.equal(items[0].date, '2026-12-10');
  assert.equal(items[0].message_url, 'https://t.me/cosmeticsS2DS/42');
  assert.deepEqual(items[0].articles, [
    { title: '첫 기사 & 변화', summaries: ['첫 요약'], url: 'https://buly.kr/abc' },
    { title: '두 번째 기사', summaries: ['하이픈 없는 요약'], url: 'https://myip.kr/def' },
  ]);
});
