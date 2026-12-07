import { after, utc } from './series.js';

const ns = 'http://www.w3.org/2000/svg';
const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const gridNumber = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 2 });
const day = 86400000;
const iso = (time) => new Date(time).toISOString().slice(0, 10);

function svgNode(tag, attributes, label) {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (label !== undefined) node.textContent = label;
  return node;
}

function niceStep(rough) {
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const fraction = rough / magnitude;
  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10) * magnitude;
}

export function drawChart(host, { series, start, end, mode, currency, empty }) {
  host.replaceChildren();
  if (!series.some(s => s.points.length)) {
    const notice = document.createElement('div');
    notice.className = 'empty';
    notice.textContent = empty;
    host.append(notice);
    host.removeAttribute('tabindex');
    return;
  }
  const w = Math.max(236, host.clientWidth), compact = w < 570;
  const h = mode === 'price' ? (compact ? 205 : 240) : (compact ? 260 : 330);
  const l = compact ? 42 : 59, r = w - 12, t = 16, b = h - 29;
  const x0 = utc(start), x1 = Math.max(utc(end), x0 + day);
  const x = date => l + (utc(date) - x0) / (x1 - x0) * (r - l);
  let low = Infinity, high = -Infinity;
  for (const s of series) for (const p of s.points) {low = Math.min(low, p.value); high = Math.max(high, p.value);}
  const pad = (high - low || high * .1 || 1) * .075;
  const step = niceStep((high - low + 2 * pad) / 4.8);
  const floor = Math.max(0, Math.floor((low - pad) / step) * step);
  const ceiling = Math.ceil((high + pad) / step) * step;
  const y = value => b - (value - floor) / (ceiling - floor) * (b - t);
  const svg = svgNode('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': host.getAttribute('aria-label') });
  const line = (x1,y1,x2,y2,stroke,attrs={}) => svgNode('line',{x1,y1,x2,y2,stroke,...attrs});
  const label = (x,y,text,anchor='end') => svgNode('text',{x,y,'text-anchor':anchor},text);
  for (let i = 0; i < 12; i++) {
    const value = floor + step*i;
    if (value > ceiling + step*.0001) break;
    svg.append(line(l,y(value),r,y(value),'#e1e9e4'), label(l-7,y(value)+3,(value >= 10000 ? gridNumber : number).format(value)));
  }
  if (mode === 'index') svg.append(line(l,y(100),r,y(100),'#8f9f9c',{'stroke-dasharray':'4 4'}));
  const n = compact ? 3 : 5;
  for(let i=0; i<n; i++){
    const fraction = i / (n-1), date = iso(x0 + (x1-x0)*fraction);
    const short = x1-x0 < 370*day ? date.slice(5).replace('-', '.') : date.slice(0,7).replace('-','.');
    svg.append(label(l + fraction*(r-l),h-7,short,i===0?'start':i===n-1?'end':'middle'));
  }
  for(const s of series) {
    if(!s.points.length) continue;
    const path = s.points.map((p,i)=>(i?'L':'M')+x(p.date).toFixed(2)+','+y(p.value).toFixed(2)).join(' ');
    svg.append(svgNode('path',{d:path,fill:'none',stroke:s.color,'stroke-width':series.length>8?1.5:2.1,'stroke-linejoin':'round','stroke-linecap':'round'}));
    const p=s.points.at(-1);
    svg.append(svgNode('circle',{cx:x(p.date),cy:y(p.value),r:2.5,fill:s.color}));
  }
  const cross = line(l,t,l,b,'#5b7772',{'stroke-dasharray':'3 3',visibility:'hidden'});
  const markers = svgNode('g',{}), tip = document.createElement('div');
  tip.className='chart-tip';tip.hidden=true;
  svg.append(cross, markers);host.append(svg,tip);host.tabIndex=0;
  host.title = '차트에서 움직이거나 좌우 방향키로 거래일을 확인하세요.';
  const dates=[...new Set(series.flatMap(s=>s.points.map(p=>p.date)))].sort();
  let active=dates.length-1;
  function hide(){cross.setAttribute('visibility','hidden');markers.replaceChildren();tip.hidden=true;}
  function show(date) {
    const entries=[];
    for(const s of series){
      if(!s.points.length || date<s.points[0].date || date>s.points.at(-1).date)continue;
      const point=s.points[after(s.points,date)-1];
      entries.push({s,point});
    }
    if(!entries.length){hide();return;}
    entries.sort((a,b)=>b.point.value-a.point.value);
    const xx=x(date);
    cross.setAttribute('visibility','visible');cross.setAttribute('x1',xx);cross.setAttribute('x2',xx);
    markers.replaceChildren();tip.replaceChildren();
    const header=document.createElement('header');header.textContent=date.replaceAll('-','.');tip.append(header);
    for(const {s,point} of entries){
      markers.append(svgNode('circle',{cx:xx,cy:y(point.value),r:3.3,fill:s.color,stroke:'#fff','stroke-width':1.3}));
    }
    for(const {s,point} of entries.slice(0,8)){
      const row=document.createElement('div');row.className='tip-row';
      const dot=document.createElement('i');dot.className='dot';dot.style.setProperty('--series',s.color);
      const name=document.createElement('span');name.textContent=s.name;
      const val=document.createElement('strong');val.textContent=number.format(point.value)+(mode==='price'&&currency?' '+currency:'');
      row.append(dot,name,val);
      if(point.actual!==date){const asof=document.createElement('small');asof.textContent=point.actual.slice(5).replace('-','.')+' 종가';row.append(asof);}
      tip.append(row);
    }
    if(entries.length>8){const more=document.createElement('small');more.textContent='외 '+(entries.length-8)+'개 종목';tip.append(more);}
    tip.hidden=false;
    tip.style.left=Math.max(4,Math.min(w-tip.offsetWidth-4,xx>w*.55?xx-tip.offsetWidth-10:xx+10))+'px';
    tip.style.top=t+'px';
  }
  function locate(e) {
    const rect=svg.getBoundingClientRect(), px=(e.clientX-rect.left)*w/rect.width;
    if(px<l-4||px>r+4){hide();return;}
    const target=iso(x0+Math.max(0,Math.min(1,(px-l)/(r-l)))*(x1-x0));
    let a=0,z=dates.length-1;
    while(a<z){const m=(a+z+1)>>>1;if(dates[m]<=target)a=m;else z=m-1;}
    active=a;show(dates[active]);
  }
  svg.onpointermove=locate;svg.onpointerdown=locate;svg.onpointerleave=hide;
  host.onfocus=()=>show(dates[active]);host.onblur=hide;
  host.onkeydown=e=>{
    if(e.key==='Escape'){hide();return;}
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
    e.preventDefault();active=Math.max(0,Math.min(dates.length-1,active+(e.key==='ArrowRight'?1:-1)));show(dates[active]);
  };
}
