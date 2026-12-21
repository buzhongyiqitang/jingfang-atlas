import {ancestry,levelTitle,rankTitle,summary,keyOf} from '../lenses/generation.mjs';
import {esc,icon} from './ink.mjs';
import './tierPanel.css';

export function rankPanel(data,n,name){
  const r=data.ranks.get(n);if(!r)return '';
  const jump=i=>`<button data-jump="${i}" title="在星轨查看 ${esc(name(i))}">${esc(name(i))}</button>`;
  const rows=ancestry(data,n);
  const pathItem=({id})=>{
    const rank=data.ranks.get(id),label=id===n?`<strong>${esc(name(id))}</strong>`:jump(id);
    return rank.manual?`${label}<small>（手动第 ${rank.level+1} 层）</small>`:label;
  };
  const path=rows.length>1?`<div class="rank-path" aria-label="自动分层路径">${rows.map(({level,rows})=>`<div><b>${level+1}</b><span>${rows.map(pathItem).join('、')}</span></div>`).join('')}</div>`:'';
  const more=(role,label)=>{
    const links=r.incoming.filter(e=>data.roles.get(keyOf(e))?.split(' · ')[0]===role);
    if(!links.length)return '';
    return `<details class="rank-more"><summary>${links.length} 条${label}</summary>${links.map(e=>`<div>${jump(e.a)}<small>${esc(e.types?.join('、')||e.t)}</small></div>`).join('')}</details>`;
  };
  return `<section class="rank-panel" data-tier="${r.level}" data-manual="${!!r.manual}" data-formula="${n}"><div class="rank-caption"><strong>${rankTitle(r)}</strong><button type="button" data-act="rules">分层依据 ${icon('help')}</button></div>${path}${more('拆方',data.generic?'结构关系':'方干拆解')}${more('另解','其他来路')}</section>`;
}

export function rankGuide(data,name){
  const tiers=summary(data);
  const first=data.generic?[]:[...data.ranks.values()].filter(r=>(r.autoLevel??r.level)===0);
  const start=data.generic?'有衍方而没有演化上游的方，从第一层起排。':'第一层为基础方干。其他有衍方而没有演化上游的方，从第二层起排。';
  const roots=first.length?`<details class="rank-more"><summary>基础方干 · ${first.length}</summary><p>${first.map(r=>esc(name(r.n))+(r.provisional?'（候选）':'')).join('、')}</p></details>`:'';
  const table=tiers.length?`<details class="rank-more"><summary>各层方数与组成</summary><table><thead><tr><th>显示层</th><th>方数</th><th>手动</th><th>可计</th><th>中位数</th><th>范围</th></tr></thead><tbody>${tiers.map(t=>`<tr><td>${t.manual?`第 ${t.level+1} 层`:levelTitle(t.level,data.generic)}</td><td>${t.number}</td><td>${t.manual}</td><td>${t.parsed}</td><td>${t.median??'—'}</td><td>${t.range.join('–')||'—'}</td></tr>`).join('')}</tbody></table><p class="rank-hint">组成项数只作对照，不决定层级。</p></details>`:'';
  return `<article class="rank-guide"><p>${start}加减、改量、衍化和合方各进一层。有多个上游时，从最深一层算起。方干不计代次。</p><p>手动设层只移动本方，不改变关系和其他方的层级。</p>${roots}${table}</article>`;
}
