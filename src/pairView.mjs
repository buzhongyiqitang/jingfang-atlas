import {esc,icon,no} from './ink.mjs';
import {sheetText,proofEntries,doseNotice} from './clean.mjs';
import {stemType} from '../audit/core/relations.mjs';
import './pairView.css';

// 仅在能完整切分两方组成时标记不同药味，不把剂量或炮制差异归一化。
function doses(text){
  const names=text.split('、').map(s=>s.trim());
  if(names.every(name=>/^\p{Script=Han}+(?:（\p{Script=Han}+）)?$/u.test(name)))return names.map(name=>({name}));
  const rows=[...text.matchAll(/([\u3400-\u9fff]+(?:（[\u3400-\u9fff]+）)?)\s*(\d+(?:\.\d+)?(?:\s*(?:g|mL|ml))?)/gu)];
  const flat=s=>s.replace(/[\s、，,]/gu,'');
  if(!rows.length||flat(rows.map(m=>m[0]).join(''))!==flat(text))return null;
  return rows.map(([,name,dose])=>({name,dose:dose.trim()}));
}

export function pairView(edge,lib,edges,{edit,remove,jump,done}){
  const box=document.createElement('dialog');box.id='pairView';box.setAttribute('aria-labelledby','pairTitle');
  const sides=[lib.get(edge.a),lib.get(edge.b)];
  const stems=sides.map(r=>new Set(edges.filter(e=>e.b===r.n&&stemType(e)==='方干').map(e=>e.a)));
  const shared=[...stems[0]].filter(n=>stems[1].has(n)).map(n=>lib.get(n).name);
  const lists=sides.map(r=>doses(sheetText(r,'comp')));
  const columns=sides.map((r,i)=>{
    const comp=sheetText(r,'comp'),original=sheetText(r,'original');
    const parts=lists[0]&&lists[1]?lists[i].map(({name,dose})=>{
      const common=lists[1-i].some(s=>s.name===name);
      return `<span class="pair-dose${common?'':' distinct'}" data-name="${esc(name)}">${esc(name)}${dose?`<b>${esc(dose)}</b>`:''}</span>`;
    }).join(''):esc(comp);
    const fields=[['root','方干'],['eye','方眼'],['force','方势'],['method','法度'],['pattern','病属'],['analysis','方解']];
    const extra=fields.map(([key,label])=>{
      const text=sheetText(r,key);if(!text)return '';
      const body=key==='analysis'?text.split(/\n\s*\n/).map(part=>`<p class="prose">${esc(part)}</p>`).join(''):`<div class="prose">${esc(text)}</div>`;
      return `<section class="pair-field${key==='analysis'?' commentary':''}" data-field="${key}"><h4>${label}</h4>${body}</section>`;
    }).join('');
    return `<article><small>第 ${no(r.n)} 方</small><h3>${esc(r.name)}</h3>
      ${comp?`<div class="pair-ingredients" data-field="comp">${parts}</div><p class="quiet dose-notice">${doseNotice}</p>`:''}
      ${original?`<div class="pair-original" data-field="original">${esc(original)}</div>`:''}
      ${extra}
      <button data-locate="${r.n}">${icon('focus')}定位此方</button></article>`;
  }).join('');
  const proofs=proofEntries(edge);
   const proofHtml=proofs.map(row=>`${row.kind?`<small class="proof-kind">${esc(row.kind)}</small>`:''}${row.quote?`<p>${esc(row.quote)}</p>`:''}${row.note&&row.note!==row.quote?`<p>${esc(row.note)}</p>`:''}${row.src?`<small>${esc(row.src)}</small>`:''}`).join('');
  box.innerHTML=`<header><h2 id="pairTitle">并列对照</h2>${edge.tag?`<span>${esc(edge.tag)}</span>`:''}<button type="button" aria-label="关闭对照" data-close>${icon('cross')}</button></header>
    <div class="pair-body">${shared.length?`<p class="pair-stem">共同方干　<strong>${esc(shared.join('、'))}</strong></p>`:''}
      <div class="pair-columns">${columns}</div>
      ${proofHtml?`<section class="pair-proofs">${proofHtml}</section>`:''}</div>
    <footer><button data-pair-remove class="danger">${icon('delete')}移除对照</button><button data-close>关闭</button><button class="primary" data-pair-edit>${icon('edit')}编辑对照</button></footer>`;
  let after=done;
  box.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.hasAttribute('data-pair-edit'))after=edit;
    if(b.hasAttribute('data-pair-remove'))after=remove;
    if(b.dataset.locate)after=()=>jump(+b.dataset.locate);
    box.close();
  };
  box.onclose=()=>{box.remove();after?.()};
  document.body.append(box);box.showModal();
}
