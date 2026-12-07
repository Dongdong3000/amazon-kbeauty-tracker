import { boundary, cleanPrices, isDate, makeWindow, today, utc } from './series.js';
import { drawChart } from './chart.js';

const $ = id => document.getElementById(id);
const palette = ['#096d60','#d16b34','#475cad','#9e4179','#55862d','#bd4852','#247d9b','#907024','#6848a3','#436570'];
const colorFor = i => palette[i] ?? `hsl(${Math.round((i*137.508)%360)} 56% ${i%2?40:46}%)`;
const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 });
const signed = new Intl.NumberFormat('ko-KR', { signDisplay:'exceptZero', minimumFractionDigits:1, maximumFractionDigits:1 });
const displayDate = date => date?.replaceAll('-','.') || '—';
const regionLabels={KR:'한국',KOR:'한국',Korea:'한국',US:'미국',USA:'미국',JP:'일본',Japan:'일본',CN:'중국',China:'중국',HK:'홍콩',FR:'프랑스',France:'프랑스',IT:'이탈리아',GB:'영국',UK:'영국',DE:'독일',BR:'브라질',CH:'스위스',CA:'캐나다',EU:'유럽'};
const state = { stocks:[], selected:new Set(), raw:'', period:'YTD', end:null, today:today(), busy:false };
const cache=new Map();
let loadVersion=0, figures=[];

function node(tag, cls, value) {
  const el=document.createElement(tag);
  if(cls) el.className=cls;
  if(value!=null) el.textContent=value;
  return el;
}
function dot(color) {
  const el=node('i','dot');el.setAttribute('aria-hidden','true');el.style.setProperty('--series',color);return el;
}
const titleFor = s => s.name || s.symbol;
const regionFor = s => s.country || regionLabels[s.region] || s.region || '기타';
const stale = date => (utc(state.today)-utc(date))/86400000>7;
const price = (value,currency) => number.format(value)+(currency?' '+currency:'');

function notify(message, retry) {
  const el=$('alert');el.replaceChildren();el.hidden=!message;
  if(!message)return;
  el.append(document.createTextNode(message));
  if(retry){const button=node('button',null,'다시 시도');button.onclick=retry;button.style.textDecoration='underline';el.append(' ',button);}
}
async function getFile(url) {
  const response=await fetch(url,{cache:'no-cache'});
  if(!response.ok)throw new Error('HTTP '+response.status);
  return response.json();
}
function loadStock(stock){
  if(!cache.has(stock.symbol)) {
    const item={points:[],pending:null,failure:false};cache.set(stock.symbol,item);
    const limit=[state.today, state.end, isDate(stock.lastDate)?stock.lastDate:state.today].sort()[0];
    item.pending=getFile('./data/'+encodeURIComponent(stock.symbol)+'.json')
      .then(data=>{item.points=cleanPrices(data,stock.symbol,limit,stock.splitAdjustments); if(!item.points.length)throw new Error('종가 없음');})
      .catch(()=>{item.failure=true;})
      .finally(()=>{item.pending=null;});
  }
  return cache.get(stock.symbol).pending;
}
function filtered() {
  const term=$('search').value.trim().toLocaleLowerCase();
  return state.stocks.filter(s=>(!$('region').value||regionFor(s)===$('region').value) &&
    [titleFor(s),s.symbol,s.market,s.sourceName,s.country,s.region].filter(Boolean).join(' ').toLocaleLowerCase().includes(term));
}
function renderChoices(){
  const visible=filtered(),list=$('choices');list.replaceChildren();
  for(const s of visible){
    const label=node('label','choice'),input=node('input');input.type='checkbox';input.checked=state.selected.has(s.symbol);
    input.addEventListener('change',()=>{
      if(input.checked)state.selected.add(s.symbol);else state.selected.delete(s.symbol);
      updateSelected();refresh();
    });
    const caption=node('span');
    caption.append(node('b',null,titleFor(s)),node('small',null,s.symbol+' · '+regionFor(s)));
    label.append(input,caption);list.append(label);
  }
  if(!visible.length)list.append(node('div','empty','일치하는 기업이 없습니다.'));
  $('select-visible').disabled=!visible.length;updateSelected();
}
function updateSelected(){
  $('picked').textContent=state.selected.size+'개 선택';$('clear').disabled=!state.selected.size;
}

function chartOptions(container, options){figures.push([container,options]);drawChart(container,options);}
function render() {
  if(!state.end)return;
  figures=[];
  const start=boundary(state.end,state.period), end=state.end;
  const selected=state.stocks.filter(s=>state.selected.has(s.symbol));
  const windows=new Map();
  for(const s of state.stocks){
    const item=cache.get(s.symbol);
    if(item?.points.length)windows.set(s.symbol,makeWindow(item.points,start,end));
  }
  const included=selected.filter(s=>windows.get(s.symbol));
  const detail=s=>windows.get(s.symbol);
  const toSeries=(s,points)=>({symbol:s.symbol,name:titleFor(s),color:s.color,points});
  const busyText=state.busy?'종가를 불러오는 중입니다.':'선택한 종목의 해당 기간 종가가 없습니다.';
  $('compare-range').textContent=displayDate(start)+' — '+displayDate(end);
  chartOptions($('compare-chart'),{start,end,mode:'index',series:included.map(s=>toSeries(s,detail(s).index)),empty:selected.length?busyText:'왼쪽 목록에서 비교할 기업을 선택하세요.'});
  const legend=$('compare-legend');legend.replaceChildren();
  for(const s of included){
    const entry=node('span','legend-item');entry.append(dot(s.color),node('span',null,titleFor(s)),node('strong',null,signed.format(detail(s).returnPct)+'%'));legend.append(entry);
  }
  const raw=state.stocks.find(s=>s.symbol===state.raw), values=raw&&detail(raw);
  $('raw-meta').textContent=[raw?.market,raw?.currency,(state.period==='YTD'?'연초 이후':state.period==='3Y'?'최근 3년':'최근 5년')].filter(Boolean).join(' · ');
  $('raw-price').textContent=values?price(values.latest.close,raw.currency):'—';
  $('raw-last').textContent=values?displayDate(values.latest.date)+' 종가'+(stale(values.latest.date)?' · 최근 7일간 새 종가 없음':''):'';
  chartOptions($('raw-chart'),{start,end,mode:'price',currency:raw?.currency,series:values?[toSeries(raw,values.raw)]:[],empty:busyText});
  const rows=$('rows');rows.replaceChildren();
  for(const s of selected){
    const win=detail(s),tr=node('tr'),nm=node('td','name-cell'),name=node('span');
    name.append(dot(s.color),document.createTextNode(titleFor(s)));nm.append(name,node('small',null,s.symbol+' · '+regionFor(s)));tr.append(nm);
    if(win){
      const base=node('td',null,displayDate(win.base.date)),latest=node('td',null,displayDate(win.latest.date));
      if(win.shortHistory)base.append(node('small','subnote','첫 수록일 기준'));
      if(stale(win.latest.date))latest.append(node('small','subnote','최근 7일간 새 종가 없음'));
      tr.append(base,node('td',null,price(win.base.close,s.currency)),latest,node('td',null,price(win.latest.close,s.currency)),node('td',win.returnPct>=0?'up':'down',signed.format(win.returnPct)+'%'));
    }else{
      const cell=node('td',null,cache.get(s.symbol)?.failure?'가격 파일을 불러올 수 없습니다.':state.busy?'불러오는 중':'해당 기간 데이터 없음');cell.colSpan=5;tr.append(cell);
    }
    rows.append(tr);
  }
  if(!selected.length){const tr=node('tr'),cell=node('td',null,'비교할 기업을 선택하세요.');cell.colSpan=6;tr.append(cell);rows.append(tr);}
}
async function refresh(){
  const version=++loadVersion;
  const wanted=state.stocks.filter(s=>state.selected.has(s.symbol)||s.symbol===state.raw);
  const tasks=wanted.map(loadStock).filter(Boolean);
  state.busy=tasks.length>0;render();
  if(tasks.length)await Promise.all(tasks);
  if(version!==loadVersion)return;
  state.busy=false;render();
  const failed=wanted.filter(s=>cache.get(s.symbol)?.failure);
  if(failed.length)notify('종가를 불러오지 못한 기업: '+failed.map(titleFor).join(', '),()=>{for(const s of failed)cache.delete(s.symbol);refresh();});
  else notify(stale(state.end)?'가장 최근에 수록된 종가는 '+displayDate(state.end)+' 기준입니다.':'');
}
async function init(){
  notify('종목 목록을 불러오는 중입니다.');
  try{
    const manifest=await getFile('./data/index.json'),seen=new Set();
    state.stocks=(Array.isArray(manifest.stocks)?manifest.stocks:[]).filter(s=>{
      if(!s||typeof s.symbol!=='string'||!s.symbol||seen.has(s.symbol))return false;
      seen.add(s.symbol);return true;
    }).map((s,i)=>({...s,color:colorFor(i)}));
    if(!state.stocks.length)throw new Error('종목 목록에 데이터가 없습니다.');
    const dates=state.stocks.map(s=>s.lastDate).filter(d=>isDate(d)&&d<=state.today).sort();
    state.end=dates.at(-1);
    if(!state.end)throw new Error('완료된 거래일의 종가가 없습니다.');
    const updated=new Date(manifest.updatedAt);
    $('updated-at').textContent=Number.isFinite(updated.valueOf())?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(updated)+' KST':displayDate(state.end);
    const regions=[...new Set(state.stocks.map(regionFor))];
    for(const region of regions)$('region').append(new Option(region,region));
    const available=state.stocks.filter(s=>isDate(s.lastDate)&&s.lastDate<=state.today);
    const firstOfRegion=new Map();for(const s of available){if(!firstOfRegion.has(regionFor(s)))firstOfRegion.set(regionFor(s),s);}
    const defaults=[...firstOfRegion.values(),...available];
    for(const s of defaults){if(state.selected.size>=3)break;state.selected.add(s.symbol);}
    for(const s of state.stocks)$('raw-symbol').append(new Option(titleFor(s)+' · '+s.symbol,s.symbol));
    state.raw=available[0].symbol;$('raw-symbol').value=state.raw;
    renderChoices();await refresh();
  }catch(e){notify('대시보드 데이터를 열 수 없습니다. '+e.message,()=>location.reload());}
}
$('search').oninput=renderChoices;$('region').onchange=renderChoices;
$('select-visible').onclick=()=>{for(const s of filtered())state.selected.add(s.symbol);renderChoices();refresh();};
$('clear').onclick=()=>{state.selected.clear();renderChoices();refresh();};
$('raw-symbol').onchange=e=>{state.raw=e.target.value;refresh();};
$('periods').onclick=e=>{const b=e.target.closest('button[data-period]');if(!b)return;state.period=b.dataset.period;for(const btn of $('periods').querySelectorAll('button'))btn.setAttribute('aria-pressed',String(btn===b));render();};
let layoutFrame;
const observer=new ResizeObserver(entries=>{
  if(!entries.some(e=>e.contentRect.width!==Number(e.target.dataset.width)))return;
  for(const e of entries)e.target.dataset.width=String(e.contentRect.width);
  cancelAnimationFrame(layoutFrame);layoutFrame=requestAnimationFrame(()=>{for(const [el,options] of figures)drawChart(el,options);});
});
observer.observe($('compare-chart'));observer.observe($('raw-chart'));init();
