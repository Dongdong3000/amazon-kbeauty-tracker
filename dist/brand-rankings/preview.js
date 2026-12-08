import {loadDates, loadRanking} from './data.js';

const markets = ['US', 'UK', 'FR', 'DE', 'IT', 'ES'];
const note = document.getElementById('brand-comparison-note');
const wrapper = document.getElementById('brand-comparison-table');

async function showPreview() {
  const [latest] = await loadDates();
  if (!latest) {
    note.textContent = '조회할 스냅샷이 없습니다.';
    return;
  }
  const result = await loadRanking(latest);
  const complete = markets.filter(code => result.markets[code]?.status === 'full').length;
  const unknown = markets.reduce((sum, code) => sum + (result.markets[code]?.unclassified || 0), 0);
  const summary = [latest, '국가별 SKU 합계 상위 20개 브랜드', '100개 순위 수집 ' + complete + '/6개국'];
  if (unknown) summary.push('브랜드 미확인 ' + unknown + '개 제외');
  if (complete < 6) summary.push('일부 시장은 수집분만 합산');
  note.textContent = summary.join(' · ');
  const body = wrapper.querySelector('tbody');
  for (const row of result.rows.slice(0, 20)) {
    const tr = body.insertRow();
    const korean = row.group === 'K-뷰티';
    if (korean) tr.style.backgroundColor = '#e6f1e9';
    const values = [row.rank, row.name + (korean ? ' · K-뷰티' : ''), ...markets.map(code => row.counts[code] ?? '—'), row.total];
    values.forEach((value, index) => {
      const cell = index === 1 ? document.createElement('th') : document.createElement('td');
      if (index === 1) {
        cell.scope = 'row';
        cell.style.cssText = 'position:static;background:transparent;color:inherit;font-size:inherit';
      }
      cell.textContent = String(value);
      tr.appendChild(cell);
    });
  }
  wrapper.hidden = !body.rows.length;
  if (!body.rows.length) note.textContent += ' · 비교할 수 있는 브랜드가 없습니다.';
}

showPreview().catch(() => {
  note.textContent = '비교표를 불러올 수 없습니다. 전체 브랜드·날짜별 비교에서 다시 확인해 주세요.';
});
