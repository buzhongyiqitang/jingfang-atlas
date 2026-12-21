import {$,icon} from './ink.mjs';

// 只记录设备偏好，不写入可交换的工程，也不进入图谱的撤销栈。
export function readingSpace(work,head,side,host){
  const root=document.documentElement, key='jingfang:reading-space:1';
  let saved={};
  try{saved=JSON.parse(localStorage.getItem(key))||{}}catch{}
  let expanded=saved.expanded===true,hidden=saved.hidden===true;
  let ratio=Number.isFinite(saved.ratio)?Math.max(.12,Math.min(.6,saved.ratio)):.255;
  let narrow=true,drag=null;
  const store=()=>{try{localStorage.setItem(key,JSON.stringify({expanded,hidden,ratio}))}catch{}};
  const toggle=document.createElement('button');
  toggle.type='button';toggle.id='readingTools';toggle.setAttribute('aria-controls','readingHead bar foot lenses');
  head.id='readingHead';head.before(toggle);
  const grip=document.createElement('button');
  grip.type='button';grip.id='sheetGrip';grip.setAttribute('aria-controls','inspector');
  grip.innerHTML=`<i></i>${icon('next')}<i></i>`;work.append(grip);
  const clamp=(x,w)=>Math.max(200,Math.min(Math.round(w*.58),w-300,Math.round(x)));
  const width=()=>work.clientWidth||innerWidth;
  function setTools(open){
    expanded=open;store();host.closeSearch();$('#menu').hidden=true;
    root.classList.remove('searching');sync();
  }
  function sync(){
    const folded=!narrow&&!expanded,open=narrow||!hidden;
    root.classList.toggle('book-mode',folded);
    toggle.hidden=grip.hidden=narrow;
    const label=folded?'展开工具栏':'收起工具栏';
    if(toggle.title!==label){
      toggle.title=label;toggle.setAttribute('aria-label',label);toggle.setAttribute('aria-expanded',String(!folded));
      toggle.innerHTML=icon('down')+(folded?'<span>工具</span>':'');
    }
    const w=width(),px=clamp(w*ratio,w);
    work.style.setProperty('--side',px+'px');
    work.classList.toggle('slim-sheet',!narrow&&px<250);
    if(!narrow){
      host.get().side=open;side.hidden=!open;work.classList.toggle('wide',!open);
      grip.setAttribute('aria-expanded',String(open));
      grip.title=open?'左右拖动调整方笺宽度，点按收起':'点按或向左拖动展开方笺';
      grip.setAttribute('aria-label',grip.title);
    }
  }
  const reveal=()=>{if(hidden&&!narrow){hidden=false;sync();store()}};
  const flip=()=>{hidden=!hidden;sync();store()};
  function rotate(next){if(drag)end(null,true);narrow=next;sync()}
  toggle.onclick=()=>setTools(!expanded);
  grip.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();const w=width();
    if(e.key==='End')hidden=true;
    else{hidden=false;ratio=e.key==='Home'?.255:clamp(w*ratio+(e.key==='ArrowLeft'?24:-24),w)/w}
    sync();store();
  };
  grip.onclick=e=>{if(e.detail===0)flip()};
  grip.onpointerdown=e=>{
    if(drag||e.button!==0||!e.isPrimary)return;
    e.preventDefault();host.cancel();grip.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,w:width(),start:hidden?0:side.getBoundingClientRect().width,active:false};
  };
  grip.onpointermove=e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const dx=drag.x-e.clientX;
    if(!drag.active&&Math.abs(dx)<5)return;
    drag.active=true;
    const raw=drag.start+dx;
    drag.target=raw<(hidden?30:125)?0:clamp(raw,drag.w);
    // 移动中只跟手移动分隔线，松手后让三个绘图引擎各重排一次。
    grip.style.setProperty('--shift',(drag.start-drag.target+(drag.target?0:-22)+(hidden?22:0))+'px');
    grip.dataset.preview=drag.target?`方笺 ${Math.round(drag.target/drag.w*100)}%`:'收起方笺';
    grip.classList.add('resizing');
  };
  function end(e,cancel){
    if(!drag||e&&e.pointerId!==drag.id)return;
    const last=drag;drag=null;
    grip.classList.remove('resizing');grip.style.removeProperty('--shift');delete grip.dataset.preview;
    if(grip.hasPointerCapture(last.id))grip.releasePointerCapture(last.id);
    if(cancel)return;
    if(!last.active){flip();return}
    hidden=!last.target;if(!hidden)ratio=last.target/last.w;
    sync();store();
  }
  grip.onpointerup=e=>end(e,false);
  grip.onpointercancel=grip.onlostpointercapture=e=>end(e,true);
  return {sync,flip,rotate,reveal,collapse(){if(narrow||!expanded)return false;setTools(false);return true},
    openTools(){if(!narrow&&!expanded)setTools(true)}};
}
