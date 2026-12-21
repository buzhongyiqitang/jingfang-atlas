import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {classic as db} from './seed.mjs';
import {sheetText,doseNotice} from '../src/clean.mjs';
import {esc,no} from '../src/ink.mjs';
import assert from 'node:assert/strict';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const refs=new Map(JSON.parse(read('../data/excerpts.json')).map(({n,source,text})=>[n,{source,text}]));
const seeds=new Map(db.nodes.map(n=>[n.n,n]));
const names=n=>esc(seeds.get(n).name),members=n=>db.collections.filter(g=>g.ids.includes(n));
const rows=db.comparisons;assert(rows.every(e=>refs.has(e.a)&&refs.has(e.b)));assert.equal(rows.length,39);
const key=r=>`${r.a}-${r.b}`;
const leads=['205-329','205-330','329-330','113-115','113-116','113-117','115-117','116-117','116-585','28-29','28-30','4-5','242-341','307-311','201-579'];
const order=r=>leads.includes(key(r))?leads.indexOf(key(r)):1000+r.a;
const pairs=[...rows].sort((a,b)=>order(a)-order(b));
const line=n=>`<span><i>${no(n)}</i>${names(n)}</span>`;
const fieldRows=[['comp','组成'],['original','原文'],['root','方干'],['eye','方眼'],['force','方势'],['method','法度'],['pattern','病属'],['analysis','方解']];
const fields=(row,includeNotice=true)=>fieldRows.map(([key,label])=>{
  const text=sheetText(row,key);if(!text)return '';
  return `<section class="book-field" data-field="${key}"><h4>${label}</h4><p>${esc(text)}</p>${includeNotice&&key==='comp'?`<small>${doseNotice}</small>`:''}</section>`;
}).join('');
const extract=n=>{const {source,text}=refs.get(n);const row=seeds.get(n);return `<article><h3>${line(n)}</h3>${fields(row)}<p class="excerpt">${esc(text)}</p><small>${esc(source)}节选</small></article>`};
const pairHtml=pairs.map(r=>`<details id="p${key(r)}" data-row data-id="${r.a} ${r.b}"><summary>${line(r.a)}${line(r.b)}<em>${esc(r.tag)}</em></summary><div class="read"><p class="note">${esc(r.quote)}</p><div class="sides">${extract(r.a)}${extract(r.b)}</div></div></details>`).join('');
const descriptions=[
  '以桂枝汤、桂枝甘草汤诸支合读。桂麻合方仍可从麻黄类查到，不另定主从。',
  '以麻黄法为线索。麻黄汤、麻杏甘石汤、麻杏薏甘汤取还魂汤三味，分别配桂枝、石膏、薏苡仁。越婢汤一支另看风水、里水。',
  '小柴胡与小前胡并读，大柴胡与大前胡并读。另辨桂枝、芍药、生姜的有无和分量。',
  '甘草干姜汤与干姜附子汤两路在四逆汤相会。四逆散的配伍不同，列在柴胡与前胡。',
  '以栀子、香豉配伍为主，分少气与呕。葱豉另列一支，不以栀豉为母方。',
  '黄芩汤由合病下利读起，另看兼呕、配桂枝、配前胡诸方。',
  '同辨心下痞，分读大黄黄连泻心汤的苦寒与半夏泻心汤的辛开苦降。',
  '苓、桂、甘同用，分配白术、大枣、生姜、五味子。五苓散与茯苓甘草汤见于同条，可从汗出后渴否对读。',
  '从桂姜饴与椒姜饴两路读建中。小建中汤仍可从桂枝类展开。',
  '从小半夏汤、生姜半夏汤读姜夏的剂量和煮法，再看橘皮、茯苓等配伍。',
  '白虎汤支辨加桂、加参；竹叶石膏汤支从气逆欲吐、胃津受损对读。',
  '以芍药甘草汤为一端，合读黄芪、芍药相配的和营诸方。',
  '人参汤与理中丸同用人参、干姜、甘草、白术，仍保留各自方名、剂型和方号。',
  '调胃承气汤与小承气汤两支合读。厚朴三物汤和小承气汤同用朴、枳、黄，厚朴与大黄的配比相反。',
  '归、芍、芎及归、芍、甘分别合读，不把全组限定为妊娠方。',
  '按百合病初起以及汗、吐、下后分读。用栝蒌牡蛎散等作方证参照，并非各方都有百合。',
  '按少腹急结、硬满、经水不利、产后腹痛等对读，另辨痈脓。',
  '以胸痹同条并举为线索。枳实薤白桂枝汤与人参汤、茯苓杏仁甘草汤与橘枳姜汤各用不同药味。',
];
assert.equal(descriptions.length,db.collections.length);
const groupHtml=db.collections.map((g,i)=>{
  const root=g.ids[0],sections=db.collectionSections[root];
  return `<details data-row data-id="${g.ids.join(' ')}"><summary><b>${esc(g.label)}</b><span>${g.ids.length} 方</span><em>${sections.length} 个研读小节</em></summary><div class="read"><p class="note">${descriptions[i]}</p>${sections.map(d=>`<h3>${esc(d.name)} · ${d.members.length} 方</h3><p class="list">${d.members.map(line).join('')}</p>`).join('')}</div></details>`;
}).join('');
const indexHtml=[...seeds.values()].sort((a,b)=>a.n-b.n).map(r=>{
  const groups=members(r.n),links=pairs.filter(e=>e.a===r.n||e.b===r.n);
  const locs=groups.map(g=>`${esc(g.label)} · ${esc(db.collectionSections[g.ids[0]].find(s=>s.members.includes(r.n)).name)}`);
  const related=links.map(e=>`<a href="#p${key(e)}">与${names(e.a===r.n?e.b:e.a)}对照</a>`).join('　');
  return `<details data-row data-id="${r.n}"><summary>${line(r.n)}<span>${groups.map(g=>esc(g.label)).join('、')||'未归群'}</span><em>${links.length?links.length+' 对照':''}</em></summary><div class="read">${fields(r)}<small>${locs.join('　')}</small>${related?`<p>${related}</p>`:''}</div></details>`;
}).join('');
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>经方对读 · 方群与方证</title>
<style>
:root{--paper:#f8f7f0;--white:#fffef9;--ink:#203c36;--jade:#176857;--red:#a43e26;--line:#d8ddd0;--song:'Noto Serif SC','Source Han Serif SC',SimSun,serif}
*{box-sizing:border-box}body{background:var(--paper);color:var(--ink);font:16px/1.8 'Microsoft YaHei',sans-serif;margin:0}main{max-width:1000px;margin:auto;padding:36px 28px 72px}h1,h2,h3{font-family:var(--song)}h1{font-size:36px;letter-spacing:4px;line-height:1.4;margin:0}h1 small{font:16px 'Microsoft YaHei';letter-spacing:1px;color:var(--jade)}h3{font-size:20px;margin:16px 0 8px}p{margin:8px 0 12px;white-space:pre-line}i,small{font-size:14px;color:#53665d;font-style:normal}i{padding-right:10px;font-variant-numeric:tabular-nums}em{font:14px 'Microsoft YaHei';color:var(--jade)}nav{position:sticky;top:0;display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-top:16px;background:var(--paper);padding:8px 0;border-bottom:1px solid var(--jade)}button,input{min-height:44px;border:0;color:var(--ink);background:transparent;font:inherit}button{padding:4px;cursor:pointer;border-bottom:3px solid transparent}button[aria-pressed=true]{color:var(--red);border-color:var(--red);font-weight:bold}input{margin-left:auto;max-width:100%;width:320px;border:1px solid var(--line);padding:6px 12px;background:var(--white);border-radius:6px}button:focus-visible,summary:focus-visible,input:focus-visible{outline:2px solid var(--jade)}details{background:var(--white);border-bottom:1px solid var(--line);scroll-margin-top:145px}summary{display:grid;grid-template-columns:1fr 1fr 10em 1em;align-items:center;gap:8px;min-height:58px;padding:12px 20px;cursor:pointer}summary:after{content:'＋';color:var(--jade)}details[open] summary:after{content:'−'}summary:hover,details[open] summary{background:#e6efe7}summary span:first-child{font-weight:600}.read{padding:8px 24px 16px}.note{margin:10px 0 12px;padding:4px 0 4px 16px;border-left:3px solid var(--red)}.sides{display:grid;grid-template-columns:1fr 1fr;gap:32px}.sides article+article{border-left:1px solid var(--line);padding-left:24px}.comp{color:var(--jade)}a{color:var(--jade)}.list{display:flex;flex-wrap:wrap;gap:6px 20px}.list span{max-width:100%}.intro{font-size:15px;margin:14px 0;color:#425950}#count{margin:12px 0;font-size:14px;color:var(--jade)}@media(max-width:680px){main{padding:20px 12px}h1{font-size:28px}nav{gap:4px 10px}nav button{font-size:15px}input{width:100%}.sides{grid-template-columns:1fr;gap:4px}.sides article+article{padding-left:0;border:none}summary{grid-template-columns:1fr 1em;padding:12px;gap:0}summary:after{grid-column:2;grid-row:1}summary>*{grid-column:1}summary em{line-height:1.9}.read{padding:8px 12px 12px}}
.book-field{margin:12px 0;padding:8px 14px;border-left:3px solid var(--jade);background:#f5f5ed}.book-field h4{margin:0;color:var(--jade)}.book-field p{white-space:pre-wrap;overflow-wrap:anywhere}.excerpt{border-left:3px solid var(--red);padding-left:14px}</style><main><h1>经方对读 <small>方群与方证</small></h1><p>看同一方干怎样分用，也看同一条文怎样并举不同方剂。并列对照不表示演化先后。</p>
<nav><button data-tab="pairs" aria-pressed="true">对照 39</button><button data-tab="groups">方群 18</button><button data-tab="index">逐方 625</button><input type="search" aria-label="检索本页" placeholder="查方名、方号、药味或原文"></nav><div id="count" aria-live="polite"></div>
<section id="pairs"><p class="intro">展开可看药味、条文节选和两方的差别。仅供文献研读，不能据此诊断或用药。</p>${pairHtml}</section>
<section id="groups" hidden><p class="intro">18 群去重后共收 403 方，一方可从多个方群查阅。本册按 70 个研读小节列出各方，不指定母方。图谱中每个方群都在一张图上展开。</p>${groupHtml}</section>
<section id="index" hidden><p class="intro">全库 625 方。未归群的 222 方也可以查阅；其中有些方只有组成，没有原文。未列对照不代表不存在可对读的方。</p>${indexHtml}</section></main>
<script>const q=document.querySelector('input'),tabs=[...document.querySelectorAll('nav button')];let cur='pairs';const byId=id=>document.getElementById(id);const norm=s=>s.normalize('NFKC').replace(/\\s+/g,'').replace(/[栝瓜][楼蒌]/g,'栝蒌').toLowerCase();function filter(){const s=norm(q.value);let count=0;for(const d of byId(cur).querySelectorAll('details')){d.hidden=!(!s||(/^\\d+$/.test(s)?d.dataset.id.split(' ').includes(String(+s)):norm(d.textContent).includes(s)));if(!d.hidden)count++}byId('count').textContent=count?'共 '+count+({pairs:' 对',groups:' 群',index:' 方'})[cur]:'没有匹配项，试试方号或方名。'}function tab(name){cur=name;for(const b of tabs){const on=b.dataset.tab===name;byId(b.dataset.tab).hidden=!on;b.setAttribute('aria-pressed',on)}q.value='';filter();window.scrollTo(0,0)}tabs.forEach(b=>b.onclick=()=>tab(b.dataset.tab));q.oninput=filter;document.addEventListener('click',e=>{const a=e.target.closest('a');if(!a)return;e.preventDefault();const d=byId(a.hash.slice(1));tab('pairs');d.open=true;d.scrollIntoView()});filter();byId('p205-329').open=true;</script></html>`;
mkdirSync(new URL('../dist/',import.meta.url),{recursive:true});
writeFileSync(new URL('../dist/reader.html',import.meta.url),html);
console.log('39 对，18 群，625 方，原文栏未录 '+db.nodes.filter(n=>!sheetText(n,'original').trim()).length+' 方');
