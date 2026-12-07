import { loadDates, loadRanking } from './data.js';
import { brandKey, brandSearchTerms } from './aliases.js';

const markets = [
  ['US','미국'], ['UK','영국'], ['FR','프랑스'], ['DE','독일'], ['IT','이탈리아'], ['ES','스페인'],
];
const datesPattern = /^\d{4}-\d{2}-\d{2}$/;
const byId = (id) => document.getElementById(id);
const integer = new Intl.NumberFormat('ko-KR');
const unit = (value) => Number.isFinite(value) ? integer.format(value) : '—';
const compactKey = (s) => brandKey(s).replaceAll(' ','');
const searchKeys = new Map();
function matches(name,term) {
  if(!term)return true;
  if(!searchKeys.has(name))searchKeys.set(name,brandSearchTerms(name).map(compactKey));
  return searchKeys.get(name).some(key=>key.includes(term));
}
const state = { group:'전체', report:null, request:0 };

function element(tag, className, content){
  const el = document.createElement(tag);
  if(className) el.className = className;
  if(content != null) el.textContent = String(content);
  return el;
}
function notice(text, retry){
  const box = byId('alert');box.hidden = !text;box.replaceChildren();
  if(!text) return;
  box.append(text);
  if(retry){
    const button=element('button',null,'다시 시도');button.type='button';button.onclick=retry;box.append(' ',button);
  }
}
function placeholder(message){
  const tr=element('tr'), cell=element('td','empty',message);
  cell.colSpan=9;tr.append(cell);byId('rows').replaceChildren(tr);byId('totals').replaceChildren();
}
const marketState = (key) => state.report?.markets?.[key]?.status ?? 'missing';
const isSubset = (key) => state.report?.markets?.[key]?.sourceKind === 'subset';
function countFor(row,key){
  if(marketState(key)==='missing')return null;
  if(isSubset(key)&&row.group!=='K-뷰티'&&!row.counts?.[key])return null;
  return row.counts?.[key]??null;
}
function updateHeaders(){
  for(const [index,[key,name]] of markets.entries()){
    const status=marketState(key),header=byId('head').children[index+2];
    header.textContent=name+(status==='partial'?'*':'');
    header.title=isSubset(key)?'K-뷰티 수록 상품만 확인 가능':status==='partial'?'일부 순위만 수집':status==='missing'?'미수집':'';
  }
}
function renderCoverage(){
  const list=byId('markets');list.replaceChildren();updateHeaders();
  if(!state.report){byId('coverage-summary').textContent='';byId('unclassified-note').textContent='';return;}
  let full=0,partial=0,missing=0,unclassified=0,originUnknown=0;
  for(const [key,name] of markets){
    const info=state.report.markets?.[key],status=marketState(key);
    const item=element('li','market '+status);
    const statusText=isSubset(key)?'K-뷰티만 수록':status==='full'?'전체 수집':status==='partial'?'일부 수집':'미수집';
    if(status==='full')full++;else if(status==='partial')partial++;else missing++;
    item.append(element('strong',null,name),element('span','value',
      status==='missing'?statusText:statusText+' · '+unit(info?.observed)+'건'));
    if(status!=='missing'&&info?.unclassified>0){
      unclassified+=info.unclassified;
      item.append(element('span','unmatched','브랜드 미확인 '+unit(info.unclassified)+'건'));
    }
    if(status!=='missing'&&info?.originUnknown>0)originUnknown+=info.originUnknown;
    list.append(item);
  }
  byId('coverage-summary').textContent=['전체 수집 '+full+'개국',partial?'일부 '+partial+'개국':'',missing?'미수집 '+missing+'개국':''].filter(Boolean).join(' · ');
  byId('unclassified-note').textContent='수집 건수는 중복을 제거한 유효 ASIN 수입니다. 브랜드 미확인 '+unit(unclassified)+'건은 브랜드별 순위에서 제외합니다. ‘미분류’는 브랜드명은 확인했으나 K-뷰티·글로벌 구분을 확인하지 못한 상품입니다'+(originUnknown?' ('+unit(originUnknown)+'건).':'.');
}
function renderRows(){
  if(!state.report)return;
  const term=compactKey(byId('search').value);
  const rows=state.report.rows;
  const selected=rows.filter(row=>(state.group==='전체'||row.group===state.group)&&matches(row.name,term))
    .sort((a,b)=>(a.rank??Infinity)-(b.rank??Infinity)||b.total-a.total||a.name.localeCompare(b.name,'ko'));
  byId('row-count').textContent='전체 '+unit(rows.length)+'개 중 '+unit(selected.length)+'개 표시';
  const sameRank=new Map();
  for(const row of rows)if(Number.isFinite(row.rank))sameRank.set(row.rank,(sameRank.get(row.rank)??0)+1);
  if(!selected.length){
    placeholder(rows.length?'조건에 맞는 브랜드가 없습니다.':'이 날짜에 집계된 브랜드가 없습니다.');
    return;
  }
  const body=document.createDocumentFragment();
  for(const row of selected){
    const tr=element('tr',row.group==='K-뷰티'?'kbeauty':'');
    const rank=element('td',null,unit(row.rank));
    if((sameRank.get(row.rank)??0)>1)rank.append(element('span','rank-shared','공동'));
    const brand=element('th');brand.scope='row';brand.append(element('span','brand-name',row.name),element('small','group',row.group));
    tr.append(rank,brand);
    for(const [key] of markets){
      const value=countFor(row,key);
      const cell=element('td',value==null?'missing-val':value===0?'zero':'',unit(value));
      if(value==null)cell.title=isSubset(key)?'K-뷰티 수록 상품만 확인 가능':'수집값 없음';
      tr.append(cell);
    }
    tr.append(element('td','sum',unit(row.total)));body.append(tr);
  }
  byId('rows').replaceChildren(body);
  const tr=element('tr'),label=element('th',null,'표시 브랜드 합계');label.colSpan=2;label.scope='row';tr.append(label);
  for(const [key] of markets){
    const counts=selected.map(row=>countFor(row,key)).filter(Number.isFinite);
    tr.append(element('td',null,counts.length?unit(counts.reduce((total,v)=>total+v,0)):'—'));
  }
  tr.append(element('td','sum',unit(selected.reduce((total,row)=>total+row.total,0))));
  byId('totals').replaceChildren(tr);
}
async function showDate(date){
  const current=++state.request;
  state.report=null;byId('report').setAttribute('aria-busy','true');byId('row-count').textContent='';
  renderCoverage();placeholder('데이터를 불러오는 중입니다.');notice('');
  try{
    const data=await loadRanking(date);
    if(current!==state.request)return;
    if(data?.date!==date||!data.markets||!Array.isArray(data.rows))throw new Error('집계 형식을 확인할 수 없습니다.');
    state.report=data;renderCoverage();renderRows();
    if(markets.every(([key])=>marketState(key)==='missing'))notice('모든 시장에서 수집 기록을 확인할 수 없습니다.');
    else if(markets.some(([key])=>isSubset(key)))notice('일부 시장은 K-뷰티 상품만 보관되어 있습니다. 표시한 순위와 합계는 수록된 상품 기준이며, 이 시장의 글로벌 브랜드 진입 여부는 확인할 수 없습니다.');
    else if(markets.some(([key])=>marketState(key)!=='full'))notice('이 날짜에는 일부 시장의 순위가 빠져 있습니다. 표는 수집된 상품을 기준으로 집계합니다.');
  }catch{
    if(current===state.request){notice('선택한 날짜의 데이터를 불러올 수 없습니다.',()=>showDate(date));placeholder('집계 데이터를 확인할 수 없습니다.');}
  }finally{if(current===state.request)byId('report').setAttribute('aria-busy','false');}
}
async function start(){
  const picker=byId('date');
  try{
    const dates=[...new Set((await loadDates()).filter(d=>datesPattern.test(d)))].sort().reverse();
    if(!dates.length){picker.replaceChildren(new Option('집계일 없음',''));notice('수집된 집계일이 없습니다.');placeholder('아직 집계된 브랜드가 없습니다.');byId('report').setAttribute('aria-busy','false');return;}
    picker.replaceChildren(...dates.map(d=>new Option(d.replaceAll('-','.'),d)));
    const fromLink=new URLSearchParams(location.search).get('date');
    picker.value=dates.includes(fromLink)?fromLink:dates[0];picker.disabled=false;await showDate(picker.value);
  }catch{
    picker.replaceChildren(new Option('조회 실패',''));notice('집계일 목록을 불러올 수 없습니다.',start);placeholder('집계일 목록을 확인할 수 없습니다.');byId('report').setAttribute('aria-busy','false');
  }
}
byId('date').onchange=e=>{const url=new URL(location.href);url.searchParams.set('date',e.target.value);history.replaceState(null,'',url);showDate(e.target.value);};
byId('filters').onclick=e=>{
  const chosen=e.target.closest('[data-group]');if(!chosen)return;
  state.group=chosen.dataset.group;
  for(const button of byId('filters').querySelectorAll('button'))button.setAttribute('aria-pressed',String(button===chosen));
  renderRows();
};
byId('search').oninput=renderRows;start();
