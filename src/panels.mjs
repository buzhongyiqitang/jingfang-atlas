import {$,esc,btn,flag,dot,icon,no,shorten} from './ink.mjs';
import {typeLabel,stemType} from '../audit/core/relations.mjs';
import {isStep} from '../lenses/generation.mjs';
import {sheetText,proofQuote,personalSource,proofEntries,doseNotice} from './clean.mjs';
import {mainType} from './relationTypes.mjs';
import './sheet-proof.css';
import './sheet-text.css';

export const colors={jade:'松青',blue:'黛蓝',red:'朱砂',gold:'赭黄',ink:'浓墨'};
export const types={base:'方干',add:'加减',mix:'合方'};
export const kind=e=>e.t==='合方'?'mix':e.partial||mainType(e.t)==='方干'?'base':'add';
export const tint={base:'jade',add:'blue',mix:'red'};
let toastTimer;
export function toast(text){
  clearTimeout(toastTimer);const el=$('#toast');el.textContent=text;el.hidden=false;
  toastTimer=setTimeout(()=>el.hidden=true,3400);
}
export function openBox(title,body,action='',extra='',validate){
  const box=$('#aux');
  if(box.open)return Promise.resolve(null);
  box.innerHTML=`<form><div class="aux-head"><h2>${esc(title)}</h2><button type="button" aria-label="关闭" data-discard>${icon('cross')}</button></div><div class="aux-body">${body}</div><p class="warning" role="alert" hidden></p><div class="aux-foot">${extra?`<button type="button" class="secondary" id="altChoice">${esc(extra)}</button>`:''}<button type="button" data-discard>${action?'取消':'关闭'}</button>${action?`<button id="accept" class="primary" type="submit">${esc(action)}</button>`:''}</div></form>`;
  return new Promise(resolve=>{
    let choice=null;
    box.querySelector('form').onsubmit=e=>{
      e.preventDefault();if(!action)return;
      try{const data=Object.fromEntries(new FormData(e.target));if(validate)validate(data);choice={data,choice:1};box.close()}
      catch(err){box.querySelector('.warning').hidden=false;box.querySelector('.warning').textContent=err.message}
    };
    box.querySelectorAll('[data-discard]').forEach(b=>b.onclick=()=>box.close());
    if(extra)$('#altChoice').onclick=()=>{choice={choice:2};box.close()};
    box.addEventListener('close',()=>resolve(choice),{once:true});box.showModal();
    if(!document.documentElement.classList.contains('phone'))box.querySelector('input:not([type=radio]),textarea')?.select();
  });
}
export const confirm=async(...params)=>(await openBox(...params))?.choice||0;
export const alert=(title,text)=>openBox(title,`<p>${esc(text)}</p>`);
export function menu(items,x,y){
  const m=$('#menu');m.hidden=false;
  m.innerHTML=items.map((item,i)=>item==null?'<hr>':typeof item==='string'?`<div class="menuTitle">${esc(item)}</div>`:`<button role="menuitem" data-action-idx="${i}" ${item[4]?'disabled':''} title="${esc(item[5]||item[0])}">${item[2]?icon(item[2]):'<i class="ico"></i>'}<span>${esc(item[0])}</span><kbd>${esc(item[3]||'')}</kbd></button>`).join('');
  m.style.left=Math.max(6,Math.min(x,innerWidth-m.offsetWidth-8))+'px';m.style.top=Math.max(6,Math.min(y,innerHeight-m.offsetHeight-8))+'px';
  m.onclick=e=>{const el=e.target.closest('[data-action-idx]');if(!el||el.disabled)return;const anchor=el.getBoundingClientRect();m.hidden=true;items[+el.dataset.actionIdx][1]({getBoundingClientRect:()=>anchor})};
  m.onkeydown=e=>{if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();e.stopPropagation();const buttons=[...m.querySelectorAll('button:enabled')];buttons.at((buttons.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1))%buttons.length)?.focus()}};
  m.scrollTop=0;
}
const edgeTag=e=>e.tag?`<span class="edge-tag">${esc(e.tag)}</span>`:'';
export function evidence(e,showTag=true){
  const rows=proofEntries(e);
  if(!rows.length)return '';
  return (showTag?edgeTag(e):'')+rows.map((row,i)=>{
    const quote=row.quote,note=row.note,src=row.src;
     return `<div class="proof-entry" data-proof-index="${i}">${row.kind?`<small class="proof-kind">${esc(row.kind)}</small>`:''}${quote?`<blockquote>${esc(quote)}</blockquote>`:''}`+
      (note&&note!==quote?`<p class="explain">${esc(note)}</p>`:'')+(src?`<div class="source">${esc(src)}</div>`:'')+'</div>';
  }).join('');
}

export function comparisonSection(n,lib,items,hidden,reader){
  const heading=reader?'h4':'h3';
  const add=reader&&!reader.compare?'':btn('compare','add','添加对照','添加对照',reader?'data-reader-action="compare"':'');
  const attrs=(key,{a,b})=>`data-${key}-comparison="${a}/${b}"`+
    (reader?` data-reader-action="${key}Comparison" data-a="${a}" data-b="${b}"`:'');
  const other=e=>e.a===n?e.b:e.a;
  const rows=items.map(e=>{
    const id=other(e),name=esc(lib.get(id).name);
    const summary=shorten(proofQuote(e).replace(/\s+/g,' '),reader?108:68);
    const text=`<span>${esc(e.tag||'对照')}</span>${summary&&summary!==e.tag?` ${esc(summary)}`:''}`;
    const view=reader&&!reader.viewComparison?`<div class="comparison-note">${text}</div>`:
      `<button type="button" class="comparison-note" ${attrs('view',e)} title="查看两方异同">${text}</button>`;
    const tool=(key,label,symbol)=>reader&&!reader[key+'Comparison']?'':
      `<button type="button" ${attrs(key,e)} aria-label="${label}：${name}" title="${label}">${icon(symbol)}</button>`;
    return `<div class="${reader?'rd-comparison':'sheet-comparison'}" data-comparison="${e.a}/${e.b}">
      <button type="button" class="comparison-jump" ${reader?'data-reader-jump':'data-jump'}="${id}" title="转到${name}"><small>${no(id)}</small><span>${name}</span></button>
      ${view}${tool('edit','编辑对照','edit')}${tool('remove','删除对照','delete')}
    </div>`;
  }).join('');
  const restore=hidden.length&&(!reader||reader.restoreComparison)?`<details class="comparison-restore"><summary>已隐藏的对照 · ${hidden.length}</summary>
    ${hidden.map(e=>`<button type="button" ${attrs('restore',e)}>${icon('undo')}恢复与${esc(lib.get(other(e))?.name)}的对照</button>`).join('')}</details>`:'';
  return `<section class="comparison-section" ${reader?'data-reader-group="compare"':''}>
    <${heading}>并列对照<small>${items.length}</small>${add}</${heading}>${rows}${restore}</section>`;
}

export function inspection(state,v,lib){
  const r=lib.get(state.active);if(!r)return '';
  const workspace=state.view==='map'&&state.scope==='workspace';
  const both=workspace?v.edges:v.allEdges,up=both.filter(e=>e.b===r.n),down=both.filter(e=>e.a===r.n);
  const all=v.allEdges.filter(e=>e.a===r.n||e.b===r.n).length;
  const done=v.reviewed.includes(r.n),memo=v.notes[r.n]||'',zone=v.zones.find(z=>z.members.includes(r.n));
  const edit=btn('update','edit','编辑','编辑方笺与星轨层级  F2');
  const level=v.tiers.ranks.get(r.n).level;
  const tier=level<0?'未定层':`第 ${level+1} 层`;
  const title=`<section class="sheet-head"><div class="folio"><b></b>第 ${no(r.n)} 方${zone?`<small> / ${esc(shorten(zone.name,10))}</small>`:''}${done?' · 已复核':''}<button data-act="level" title="调整星轨层级">${icon('orbit')} ${v.levels[r.n]!=null?'手动 · ':''}${tier}</button></div><div class="title-row"><h1 class="${r.name.length>9?'long':''}">${esc(r.name)}</h1>${edit}</div></section>`;
  const touches=e=>e.a===r.n||e.b===r.n;
  const comparisons=(v.comparisons||[]).filter(touches);
  const hint=comparisons.length?`<small class="compare-shortcut">对照 ${comparisons.length}</small>`:'';
  const explanation=sheetText(r,'analysis');
  const tabs=`<div class="sheet-tabs">${['方笺','方解','关系','依据','批注'].map(k=>`<button data-tab="${k}" ${flag(state.tab===k)}>${k==='关系'?`<span>关系 <small>${up.length+down.length}</small></span>${hint}`:k==='批注'&&memo?'批注 ·':k}</button>`).join('')}</div>`;
  const titleLine=`<button class="citation" data-act="catalog">全库关系 · ${all}${icon('next')}</button>`;
  const section=(key,t,text)=>text?`<section class="entry" data-field="${key}"><h3>${t}</h3><div class="prose">${esc(text)}</div></section>`:'';
  const editEdge=e=>`<button data-edit-edge="${e.a}/${e.b}" title="编辑关系与依据" aria-label="编辑关系与依据">${icon('edit')}</button>`;
  const rows=(arr,back,label)=>arr.length?`<section class="entry"><h3>${label} · ${arr.length}</h3>${arr.map(e=>`<div class="relation-row" data-pair="${e.a}/${e.b}"><button data-jump="${back?e.a:e.b}" class="neighbor">${dot(tint[kind(e)])}<span>${esc(lib.get(back?e.a:e.b).name)}${edgeTag(e)}</span><small>${esc(typeLabel(e))}</small>${icon('next')}</button>${editEdge(e)}</div>`).join('')}</section>`:'';
  let body='';
  if(state.tab==='方笺'){
    const comp=sheetText(r,'comp'),root=sheetText(r,'root');
    const doses=comp.match(/[^\d\s，、]+\s*\d+(?:\.\d+)?(?:[mM][lL]|g)?/gu)||[];
    const show=doses.join('').replace(/\s/g,'')===comp.replace(/\s/g,'');
    if(comp){
      const content=show&&doses.length?`<div class="doses">${doses.map(x=>`<span>${esc(x).replace(/(\d+(?:\.\d+)?(?:[mM][lL]|g)?)$/,'<b>$1</b>')}</span>`).join('')}</div>`:`<div class="prose">${esc(comp)}</div>`;
      body+=`<section class="entry" data-field="comp"><h3>组成</h3>${content}${r.user?'':`<p class="quiet dose-notice">${doseNotice}</p>`}</section>`;
    }
    body+=section('original','原文',sheetText(r,'original'));
    const stems=v.allEdges.filter(e=>e.b===r.n&&stemType(e));
    if(stems.length){
      const buttons=stems.map(e=>`<button data-stem="${e.a}" data-origin="${r.n}">${esc(lib.get(e.a).name)}${stemType(e)==='方干'?'':`<small>${esc(stemType(e))}</small>`}</button>`).join('');
      body+=`<section class="entry stem-evidence" data-field="root"><h3>方干</h3>${buttons}${root?`<div class="prose">${esc(root)}</div>`:''}</section>`;
    }else body+=section('root','方干',root);
    for(const [k,label] of [['eye','方眼'],['force','方势'],['method','法度'],['pattern','病属'],['analysis','方解']])body+=section(k,label,sheetText(r,k));
    if(!body)body='<p class="empty">方笺待填</p>';
  }else if(state.tab==='方解'){
    const custom=r.user||r.editedFields?.includes('analysis');
    body+=explanation?`<section class="entry commentary" data-field="analysis"><h3>${custom?'个人方解':'方解'}</h3>${explanation.split(/\n\s*\n/).map(t=>`<p class="prose">${esc(t)}</p>`).join('')}</section>`:'<p class="empty">此方暂未收录方解。可在个人工程中补写。</p>';
    body+=btn('explain','edit',explanation?'编辑方解':'补写方解');
    if(explanation&&v.publicEdition&&!custom)body+='<p class="quiet commentary-note">本栏为配伍与方证研读资料，并非古籍原文或用药建议。</p>';
  }else if(state.tab==='关系'){
    body+=rows(up.filter(isStep),true,'演化上游')+rows(up.filter(e=>!isStep(e)),true,'方干参照')+rows(down.filter(isStep),false,'直接衍方')+rows(down.filter(e=>!isStep(e)),false,'以本方为方干');
    if(!body&&!comparisons.length)body='<p class="empty">暂无直接关系</p>';
    const hidden=v.relationEdits.filter(row=>row.before&&!row.edge&&[row.before.a,row.before.b].includes(r.n));
    if(hidden.length)body+=`<details class="proof"><summary>已隐藏的关系 · ${hidden.length}</summary>${hidden.map(({before:{a,b}})=>`<button class="restore-edge" data-restore-edge="${a}/${b}">${icon('undo')} 恢复 ${esc(lib.get(a)?.name)} 与 ${esc(lib.get(b)?.name)}</button>`).join('')}</details>`;
  }else if(state.tab==='依据'){
    body+=[...up,...down].map((e,i)=>{
      const pair=`${e.a}/${e.b}`,text=evidence(e,false);
      const label=`${esc(lib.get(e.a).name)} ${isStep(e)?'→':'—'} ${esc(lib.get(e.b).name)}<small>${esc(typeLabel(e))}</small>${edgeTag(e)}`;
      const actions=`<div class="proof-tools"><button data-edit-edge="${pair}">${icon('edit')} 编辑关系与依据</button><button class="danger" data-unlink="${e.a}-${e.b}">移除关系</button></div>`;
      return text?`<details ${i?'':'open'} class="proof" data-pair="${pair}"><summary>${label}</summary>${text}${actions}</details>`:
        `<section class="proof" data-pair="${pair}"><h3>${label}</h3>${actions}</section>`;
    }).join('')||'<p class="empty">暂无关系依据</p>';
  }else body+=`${memo?`<div class="prose memo">${esc(memo)}</div>`:''}${btn('note','note',memo?'修改批注':'添加批注')}`;
  const quickRow=state.tab==='关系'?`<div class="quick-row">${btn('up','link','添加上游','添加上游  Alt+↑')}${btn('down','link','添加下游','添加下游  Alt+↓')}</div>`:'';
  const review=state.tab==='依据'?`<div class="proof-actions">${titleLine}${btn('reviewOne','check',done?'已复核':'标为已核',done?'取消本方复核':'标记本方已复核',flag(done))}</div>`:'';
  const parallel=state.tab==='关系'?comparisonSection(r.n,lib,comparisons,
    (v.comparisonEdits||[]).filter(x=>x.before&&!x.edge&&touches(x.before)).map(x=>x.before)):'';
  return title+tabs+`<div class="sheet-content">${parallel}${quickRow}${review}${body}</div>`;
}
