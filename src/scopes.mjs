import {esc,icon,no} from './ink.mjs';
import {bindSearch,groupSearch,typing} from './match.mjs';
import './scopes.css';

export function scopeBar(scope,group,projectCount,total,hand='',separate=projectCount<total){
  const title=group?.category?`${group.label}方阵`:group?.kind==='lineage'?`${group.label} · 衍方`:group?.label;
  return `<div class="scope-switch" role="group" aria-label="图面范围">
    <button data-scope="library" aria-pressed="${scope==='library'}" title="回到全库总图">全景</button>
    ${separate?`<button data-scope="workspace" aria-pressed="${scope==='workspace'}" title="本工程 ${projectCount} 方">本工程</button>`:''}
    <button data-act="families" aria-haspopup="dialog" aria-pressed="${!!group}" title="选择方群"><span>${esc(title||'选方群')}</span>${icon('down')}</button>${hand}
  </div>`;
}

export function overview(v,groups,recent,map,hasClassic){
  if(!v.catalog.length)return `<div class="atlas-book start-library">
    <header><h1>空白方库</h1></header>
    <button data-act="create" class="primary">${icon('add')} 新建第一首方剂</button>
    <button data-act="openLibrary">${icon('file')} 打开已有方库</button>
    ${hasClassic?`<button data-act="classic">${icon('book')} 打开经典经方库</button>`:''}
    <p>${document.documentElement.classList.contains('phone')?'点选方剂后，从「关系」页添加上游、下游或对照。':'右键从一方拖向另一方即可连线。'}演化链和星轨会随关系生成。</p></div>`;
  const linked=new Set([...v.allEdges,...v.comparisons].flatMap(e=>[e.a,e.b]));
  const byId=new Map(v.catalog.map(n=>[n.n,n]));
  const recentIds=recent.filter(n=>byId.has(n));
  return `<div class="atlas-book">
    <header><div class="leaf">${document.querySelector('#branch').innerHTML}</div><div class="folio"><b></b>方剂图谱</div>
      <h1>全库总图</h1><div class="atlas-totals"><span><strong>${v.catalog.length}</strong> 方剂</span><span><strong>${v.allEdges.length}</strong> 关系</span>${v.comparisons.length?`<span><strong>${v.comparisons.length}</strong> 对照</span>`:`<span><strong>${v.catalog.length-linked.size}</strong> 未连线</span>`}</div>
    </header>
    ${map?`<div class="library-tools"><button data-act="${v.tiers.generic?'create':'blank'}">${icon('add')}${v.tiers.generic?'新建方剂':'新建空白库'}</button><button data-act="openLibrary">${icon('file')}打开方库</button></div>`:''}
    ${map&&groups.length?`<section><div class="atlas-heading"><h2>方群</h2><button data-act="families">全部 ${groups.length} 群 ${icon('next')}</button></div><div class="reading-list">${groups.slice(0,8).map(g=>`<button data-scope="${esc(g.id)}"><span>${esc(g.label)}</span><small>${g.ids.length} 方</small>${icon('next')}</button>`).join('')}</div></section>`:''}
    ${recentIds.length?`<section><h2>最近查阅</h2><div class="reading-list">${recentIds.map(n=>`<button data-member="${n}"><small>${no(n)}</small><span>${esc(byId.get(n).name)}</span>${icon('next')}</button>`).join('')}</div></section>`:''}
  </div>`;
}

export function depthPicker(g,limit){
  if(!g||g.depth<2)return '';
  const options=Array.from({length:g.depth-1},(_,i)=>`<option value="${i+1}" ${limit===i+1?'selected':''}>${i===0?'仅直接衍方':`向外 ${i+1} 级`}</option>`).join('');
  return `<select data-extent aria-label="主方向外展开范围"><option value="0">全部 ${g.depth} 级</option>${options}</select>`;
}

export function membership(groups,group,n,lib,main){
  const own=groups.find(g=>g.root===n);
  const routes=groups.filter(g=>g.root!==n&&g.levels.has(n));
  const branch=group?.kind==='lineage'&&group.root!==n?group:routes[0];
  const path=branch?.path(n)||[],parents=branch?.incoming(n)||[];
  const labels=main.filter(g=>g.ids.includes(n));
  const facts=[parents.length&&`上游 ${parents.length}`,own&&`直衍 ${own.direct}`,own&&`下游 ${own.ids.length-1}`].filter(Boolean);
  if(!facts.length&&!labels.length)return '';
  const links=[...new Set([...path,...parents])];
  return `<details class="lineage-summary"><summary>${esc(facts.length?facts.join(' · '):`方群 ${labels.length}`)}</summary>
    ${labels.map(g=>`<button data-scope="${esc(g.id)}" data-target="${n}">${esc(g.label)}</button>`).join('')}
    ${links.map(e=>`<button class="proof-link" data-proof="${e.a}/${e.b}">${esc(lib.get(e.a).name)} → ${esc(lib.get(e.b).name)} · ${esc(e.t)}</button>`).join('')}
    ${own?`<button class="proof-link" data-act="chain">查看完整演化链 ${icon('next')}</button>`:''}</details>`;
}

export function openFamilies(categories,groups,lib,scope,choose,organize){
  const dialog=document.querySelector('#families');
  if(dialog.open)return;
  dialog.innerHTML=`<header><h2 id="group-title">选择方群</h2><button data-manage-groups>${icon('edit')}整理方群</button><button aria-label="关闭" data-close>${icon('cross')}</button></header>
    <label class="family-search">${icon('search')}<input type="search" aria-label="搜索方群、方名或方号" placeholder="查方群、方名或方号" autocomplete="off"></label>
    <div class="family-list"></div>`;
  const input=dialog.querySelector('input'),list=dialog.querySelector('.family-list');
  const lookup=groupSearch([...lib.values()]);
  const render=()=>{
    const term=input.value.trim();
    const item=(id,label,ids,subtitle,target)=>`<button data-scope="${esc(id)}" ${target?`data-target="${target}"`:''} aria-pressed="${scope===id}"><span>${esc(label)}${subtitle?`<small>${esc(subtitle)}</small>`:''}</span><b>${ids.length} 方</b>${icon('next')}</button>`;
    const section=(heading,items)=>items.length?`<h3>${heading}</h3>${items.join('')}`:'';
    const hits=lookup(groups,term);
    const items=hits.map(({g,n})=>item(g.id,g.label,g.ids,n===g.root?'':`含 ${lib.get(n).name}`,n));
    const classes=lookup(categories,term).map(({g})=>item(g.id,g.label,g.ids));
    list.classList.add('main-groups');
    list.innerHTML=section(`方群 · ${items.length}`,items)+section('方阵',classes)||`<p class="empty">${term?'没有匹配的方群':'暂无方群，可从「整理方群」新建。'}</p>`;
    list.scrollTop=0;
  };
  const live=bindSearch(input,render);
  input.onkeydown=e=>{
    if(typing(e))return;
    if(e.key==='Escape'){e.preventDefault();dialog.close()}
    if(e.key==='Enter'){e.preventDefault();if(!e.repeat)list.querySelector('button')?.click()}
  };
  dialog.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.scope&&live.sync())return;
    dialog.close();if(b.hasAttribute('data-manage-groups'))organize(groups.find(g=>g.id===scope)?.editId);
    else if(b.dataset.scope)choose(b.dataset.scope,b.dataset.target?Number(b.dataset.target):undefined);
  };
  dialog.oncontextmenu=e=>{const b=e.target.closest('[data-scope]');if(!b||b.dataset.scope.startsWith('class:'))return;e.preventDefault();dialog.close();organize(groups.find(g=>g.id===b.dataset.scope)?.editId)};
  dialog.onclose=()=>{if(!dialog.open){dialog.replaceChildren();dialog.onclick=null;dialog.oncontextmenu=null}};
  render();dialog.showModal();if(!document.documentElement.classList.contains('phone'))input.focus();
}
