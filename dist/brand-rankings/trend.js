import { loadDates, loadRanking, MARKET_CODES } from './data.js';
import { brandKey, brandSearchTerms } from './aliases.js';

const $ = id => document.getElementById(id);
const palette = ['#225fca','#cf4b32','#21816a','#913ec7','#d18908','#127ca0'];
const day = 86400000;
const utc = date => Date.parse(date + 'T00:00:00Z');
const cache = new Map();
const state = { dates: [], observations: [], choices: [], selected: [], sequence: 0, initialized: false };

function getRanking(date) {
  if (!cache.has(date)) cache.set(date, loadRanking(date).catch(error => { cache.delete(date); throw error; }));
  return cache.get(date);
}
function node(tag, className, content) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (content != null) el.textContent = String(content);
  return el;
}
function svgNode(tag, attrs = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}
const complete = ranking => MARKET_CODES.every(code => ranking.markets?.[code]?.status === 'full');

function refreshChoices() {
  const choices = new Map();
  for (const point of state.observations) {
    if (!point.complete) continue;
    for (const row of point.ranking.rows) {
      if (!['K-뷰티','글로벌'].includes(row.group)) continue;
      const key = brandKey(row.name);
      const previous = choices.get(key);
      if (!previous || point.date > previous.date) choices.set(key, { key, name: row.name, group: row.group, total: row.total, date: point.date });
    }
  }
  // Preserve selected brands even if they do not appear in the newly chosen period.
  for (const item of state.selected) if (!choices.has(item.key)) choices.set(item.key, item);
  state.choices = [...choices.values()].sort((a,b) => b.total-a.total || a.name.localeCompare(b.name,'ko'));
  if (!state.initialized && state.choices.length) {
    const k = state.choices.filter(x => x.group === 'K-뷰티').slice(0,3);
    const global = state.choices.filter(x => x.group === '글로벌').slice(0,3);
    state.selected = [...k,...global];
    state.initialized = true;
  }
}

function showBrandChoices() {
  const list = $('trend-brand-list');
  const search = brandKey($('trend-search').value).replaceAll(' ','');
  const group = $('trend-group').value;
  const rows = state.choices.filter(item => (group === '전체' || item.group === group) &&
    (!search || brandSearchTerms(item.name).some(alias => brandKey(alias).replaceAll(' ','').includes(search))));
  $('trend-selection-count').textContent = state.selected.length + '/6';
  list.replaceChildren();
  if (!rows.length) { list.append(node('span','trend-empty','조건에 맞는 브랜드가 없습니다.')); return; }
  for (const item of rows) {
    const label = node('label','trend-brand');
    const input = document.createElement('input'); input.type = 'checkbox';
    input.checked = state.selected.some(x => x.key === item.key);
    input.disabled = !input.checked && state.selected.length >= 6;
    input.addEventListener('change', () => {
      if (input.checked && state.selected.length < 6) state.selected.push(item);
      else if (!input.checked) state.selected = state.selected.filter(x => x.key !== item.key);
      showBrandChoices(); renderChart();
    });
    label.append(input,node('span',null,item.name),node('small',null,item.group)); list.append(label);
  }
}

function renderChart() {
  const target = $('trend-chart'), legend = $('trend-legend'); target.replaceChildren(); legend.replaceChildren();
  const data = state.observations;
  if (!data.length) { target.append(node('p','trend-empty','선택한 기간에 수집 기록이 없습니다.')); return; }
  if (!state.selected.length) { target.append(node('p','trend-empty','비교할 브랜드를 선택해 주세요.')); return; }
  if (!data.some(p => p.complete)) { target.append(node('p','trend-empty','이 기간에 6개국이 모두 확인된 날짜가 없습니다.')); return; }
  const points = data.map(p => ({ ...p, byBrand: new Map(p.ranking.rows.map(r => [brandKey(r.name),r])) }));
  const numbers = points.filter(p => p.complete).flatMap(p => state.selected.map(b => p.byBrand.get(b.key)?.total || 0));
  const rawMax = Math.max(1,...numbers), step = rawMax <= 10 ? 2 : rawMax <= 25 ? 5 : rawMax <= 50 ? 10 : 20;
  const max = Math.ceil(rawMax / step) * step;
  const width=1000,height=320,left=52,right=28,top=18,bottom=43,plotW=width-left-right,plotH=height-top-bottom;
  const minT=utc(data[0].date), maxT=utc(data[data.length-1].date);
  const x=t => left + (maxT===minT ? plotW/2 : (t-minT)/(maxT-minT)*plotW);
  const y=v => top + plotH - v/max*plotH;
  const svg=svgNode('svg',{viewBox:`0 0 ${width} ${height}`,role:'img','aria-label':'선택한 브랜드의 6개국 합계 SKU 수 추이'});
  for(let i=0;i<=4;i++) {
    const value=max*i/4, py=y(value);
    svg.append(svgNode('line',{x1:left,x2:width-right,y1:py,y2:py,class:'trend-gridline'}));
    const label=svgNode('text',{x:left-8,y:py+4,'text-anchor':'end',class:'trend-axis-label'});label.textContent=Number.isInteger(value)?value:value.toFixed(1);svg.append(label);
  }
  const tickIndexes=new Set();
  for(let i=0;i<=5;i++)tickIndexes.add(Math.round((data.length-1)*i/5));
  for(const i of tickIndexes){const p=data[i],px=x(utc(p.date));const label=svgNode('text',{x:px,y:height-12,'text-anchor':i===0?'start':i===data.length-1?'end':'middle',class:'trend-axis-label'});label.textContent=p.date.slice(5);svg.append(label);}
  state.selected.forEach((brand,index) => {
    const color=palette[index], runs=[];let run=[],last=null;
    for(const point of points){
      if(!point.complete){if(run.length)runs.push(run);run=[];last=null;continue;}
      const stamp=utc(point.date),value=point.byBrand.get(brand.key)?.total || 0;
      if(last!==null && stamp-last>day*1.5){if(run.length)runs.push(run);run=[];}
      run.push({x:x(stamp),y:y(value),value,date:point.date});last=stamp;
    }
    if(run.length)runs.push(run);
    for(const items of runs){
      if(items.length>1)svg.append(svgNode('polyline',{points:items.map(p=>`${p.x},${p.y}`).join(' '),stroke:color,class:'trend-line'}));
      for(const p of items){const dot=svgNode('circle',{cx:p.x,cy:p.y,r:3.8,fill:color,class:'trend-dot'});const title=svgNode('title');title.textContent=`${brand.name} · ${p.date} · ${p.value}개`;dot.append(title);svg.append(dot);}
    }
    const latest=points[points.length-1], lastText=latest.complete ? (latest.byBrand.get(brand.key)?.total || 0)+'개' : '미확인';
    const item=node('span','trend-legend-item');const swatch=node('i','trend-swatch');swatch.style.backgroundColor=color;
    item.append(swatch,node('span',null,`${brand.name} · ${lastText}`));legend.append(item);
  });
  target.append(svg);
  const scroll=$('trend-scroll');
  scroll.scrollLeft=scroll.scrollWidth;
}

async function loadTrend() {
  const current=++state.sequence, date=$('date').value, range=$('trend-range').value;
  const requested=new URLSearchParams(location.search).get('date');
  const end=state.dates.includes(date)?date:state.dates.includes(requested)?requested:state.dates[state.dates.length-1];
  const lower=range==='all'?-Infinity:utc(end)-(Number(range)-1)*day;
  const dates=state.dates.filter(d=>d<=end && utc(d)>=lower);
  $('trend-status').textContent='추이 데이터를 불러오는 중입니다. (0/'+dates.length+')';
  const out=new Array(dates.length);let next=0, finished=0;
  async function worker(){
    while(next<dates.length && current===state.sequence){
      const i=next++;
      try { const ranking=await getRanking(dates[i]);out[i]={date:dates[i],ranking,complete:complete(ranking)}; }
      catch { out[i]={date:dates[i],ranking:{rows:[],markets:{}},complete:false}; }
      if(current===state.sequence)$('trend-status').textContent=`추이 데이터를 불러오는 중입니다. (${++finished}/${dates.length})`;
    }
  }
  await Promise.all(Array.from({length:Math.min(3,dates.length)},()=>worker()));
  if(current!==state.sequence)return;
  state.observations=out.filter(Boolean);refreshChoices();showBrandChoices();renderChart();
  const available=state.observations.filter(p=>p.complete).length;
  const incomplete=state.observations.length-available;
  const first=new Date(Math.max(utc(state.dates[0]),lower)).toISOString().slice(0,10);
  const absent=Math.max(0, Math.round((utc(end)-utc(first))/day)+1-state.observations.length);
  $('trend-status').textContent=`${first} ~ ${end} · 6개국 확인 ${available}일${incomplete?' · 불완전 '+incomplete+'일 제외':''}${absent?' · 미수집 '+absent+'일':''}`;
}

async function startTrend(){
  try {
    state.dates=[...new Set(await loadDates())].sort();
    if(!state.dates.length){$('trend-status').textContent='수집된 날짜가 없습니다.';return;}
    await loadTrend();
  } catch { $('trend-status').textContent='차트 데이터를 불러오지 못했습니다. 페이지를 새로고침해 주세요.'; }
}
$('date').addEventListener('change',loadTrend);
$('trend-range').addEventListener('change',loadTrend);
$('trend-search').addEventListener('input',showBrandChoices);
$('trend-group').addEventListener('change',showBrandChoices);
startTrend();
