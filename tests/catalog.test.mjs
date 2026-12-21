import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classic, seedProject, v100Catalog, v110Catalog} from '../scripts/seed.mjs';
import {applyRelationEdits, createProject} from '../domain/project.mjs';
import {effectiveEdges} from '../audit/core/relations.mjs';
import {buildChain, indexEdges} from '../lenses/diagrams.mjs';
import {isStep, keyOf} from '../lenses/generation.mjs';

const {nodes, edges, comparisons, collections, collectionSections} = classic;
const names = new Map(nodes.map(r => [r.n, r.name]));
const numeric = (a,b) => a-b;

test('1.1.0 按方号补入方解；留空方及其余底本内容与 1.0.0 逐字一致', () => {
  const analyses = JSON.parse(readFileSync(new URL('../data/explanations.json', import.meta.url), 'utf8'));
  assert.ok(Object.keys(analyses).length > 0);
  assert.equal(v110Catalog.nodes.filter(r => r.analysis).length, Object.keys(analyses).length);
  for (const {n,analysis} of v110Catalog.nodes) assert.equal(analysis, analyses[n]?.trim() ?? '', `方解 ${n}`);
  const original = {...v110Catalog, nodes:v110Catalog.nodes.map(r => ({...r, analysis:''}))};
  assert.equal(JSON.stringify(original), JSON.stringify(v100Catalog));
  assert.ok(v110Catalog.edges.every(e=>!e.quote&&!e.src));
  assert.doesNotMatch(JSON.stringify(v110Catalog), /"(?:file|line|reason|proofs|legacy|previous)":/);
});

test('1.2.0 按原方号装入八栏全文和多条关系依据，未录字段不以短摘替代', () => {
  const fields=['comp','original','root','eye','force','method','pattern','analysis'];
  assert.deepEqual(nodes,JSON.parse(readFileSync(new URL('../data/sheets.json',import.meta.url),'utf8')));
  assert.deepEqual(fields.map(k=>nodes.filter(row=>row[k]).length),[625,569,200,41,86,126,123,469]);
  assert.deepEqual(nodes.map(r=>[r.n,r.name]),v110Catalog.nodes.map(r=>[r.n,r.name]));
  assert.equal(nodes.filter(r=>fields.every(k=>r[k])).length,17);
  assert.equal(nodes.filter(r=>r.variants?.length).length,6);
  const gui=nodes.find(n=>n.n===3);
  assert.equal(gui.analysis.length,1776);
  assert.ok(gui.analysis.endsWith('则人身不过表里，气血不过阴阳耳！'));
  assert.equal(nodes.find(n=>n.n===201).method,'甘温法+辛温法');
  assert.equal(nodes.find(n=>n.n===205).comp,'麻黄18桂枝12杏仁24炒甘草6');
  assert.equal(edges.reduce((total,e)=>total+(e.proofs?.length||1),0),1240);
  for(const [i,r] of v110Catalog.nodes.entries())for(const k of ['analysis','original']){
    assert.ok(nodes[i][k].includes(r[k])||classic.citationTexts[r.n]?.includes(r[k]),`旧引文 ${r.n} ${k}`);
  }
});

test('公开底本直接给出有效关系，无重复、悬空、内部定位或待叠加规则', () => {
  assert.deepEqual([nodes.length,names.size,edges.length,comparisons.length,collections.length], [625,625,1074,39,18]);
  assert.deepEqual([...seedProject.workspace.ids].sort(numeric), [...names.keys()].sort(numeric));
  assert.deepEqual([162,205,329].map(n => names.get(n)), ['大青龙汤','麻黄汤','麻黄杏仁甘草石膏汤']);
  assert.ok(!/"(?:file|line|legacy|previous)":|\.md\b|\.xlsx?\b|\.txt\b|\.docx?\b|[a-z]:[\\/]|内部查询表|撰写区|知识库/i.test(JSON.stringify(classic)),'底本不得带文件定位或非公开编辑记录');
  assert.deepEqual(classic.rules, {decisions:[],readings:[]});
  assert.deepEqual(effectiveEdges(nodes,edges,classic), edges);
  for (const list of [edges,comparisons]) {
    assert.equal(new Set(list.map(keyOf)).size, list.length);
    for (const {a,b} of list) assert.ok(a!==b && names.has(a) && names.has(b), `${a}/${b}`);
  }
  assert.ok(edges.every(e => e.t!=='对照' && e.types.includes(e.t)));
  assert.deepEqual(edges.map(({a,b,t,types})=>[a,b,t,types]),v110Catalog.edges.map(({a,b,t,types})=>[a,b,t,types]));
  assert.equal(edges.filter(e => e.types.length > 1).length, 88);
  assert.ok(comparisons.every(e => e.t==='对照' && e.a<e.b));
  assert.ok(comparisons.some(e => e.a===205 && e.b===329));
});

test('18 群各自分区恰好覆盖成员；群内连线和对照按双端归属计数', () => {
  const roots = new Set();
  let members=0, links=0, pairs=0;
  for (const {id,ids} of collections) {
    const root = id.slice(5), group = new Set(ids);
    assert.equal(ids[0], Number(root));
    roots.add(root);
    assert.equal(group.size, ids.length);
    assert.ok(ids.every(n => names.has(n)));
    assert.deepEqual(collectionSections[root].flatMap(s => s.members).sort(numeric), [...ids].sort(numeric));
    const inside = e => group.has(e.a) && group.has(e.b);
    members+=group.size; links+=edges.filter(inside).length; pairs+=comparisons.filter(inside).length;
  }
  assert.equal(roots.size,18);
  assert.deepEqual(new Set(Object.keys(collectionSections)),roots);
  assert.deepEqual([members,links,pairs], [543,692,38]);
});

test('麻黄汤链的点读状态不更换中心、改变代次或增减旁线', () => {
  const graph = indexEdges(edges);
  const state = {up:1,down:3,expanded:new Set([2]),skip:true,locked:true};
  const initial = buildChain(graph,names,205,state);
  assert.equal(initial.points.get(205).k,0);
  for (const preview of [162,159,27]) {
    assert.equal(initial.points.get(preview).k,preview===27 ? -1 : 1);
    for (const locked of [true,false]) {
      assert.deepEqual(buildChain(graph,names,205,{...state,locked,preview}),initial);
    }
  }
});

test('结构底本可留空依据，旧工作区人工连线仍须有出处并逐字核对引文', () => {
  const p = createProject(classic);
  const b = p.apply({type:'create',node:{name:'乙',original:'测试引文'}});
  const edge = {a:205,b,t:'加味',quote:'测试引文',src:'手记'};
  const before = p.dump();
  p.apply({type:'link',edge});
  const linked = p.dump();
  assert.ok(p.undo());
  for (const patch of [{quote:''},{src:''},{quote:'另一段文字'}]) {
    const bad = {...edge,...patch};
    assert.throws(() => p.apply({type:'link',edge:bad}),/引文|出处/);
    const workspace = {...before.workspace,edges:[{...bad,user:true}]};
    assert.throws(() => p.inspect({...before,workspace}),/引文|出处/);
    assert.deepEqual(p.dump(),before);
  }
  assert.ok(p.redo());
  assert.deepEqual(p.dump(),linked);
});

test('改依据保留并列类型，改判只按新类型，撤销、重开、恢复均不改底本', () => {
  const p = createProject(classic);
  const links = () => {
    const v = p.view();
    return applyRelationEdits(effectiveEdges(v.catalog,v.allEdges,classic),v.relationEdits);
  };
  const edit = (a,b,t) => p.apply({type:'editRelation',before:{a,b},edge:t ? {a,b,t,quote:'自拟依据',src:'手记'} : null});
  const original = links(), raw = p.view();
  const mixed = original.find(e => e.a===1 && e.b===2);
  const stem = original.find(e => e.a===27 && e.b===205);
  assert.deepEqual(mixed.types,['方干','加味']);
  assert.equal(stem.t,'方干');
  edit(1,2,mixed.t);
  const changed = links().find(e => e.a===1 && e.b===2);
  assert.ok(changed.user && changed.custom);
  assert.deepEqual(changed.types,mixed.types);
  assert.deepEqual(changed.proofs,[{a:1,b:2,t:mixed.t,quote:'自拟依据',src:'手记',user:true,custom:true},...(mixed.proofs?.length?mixed.proofs:[mixed])]);
  assert.equal(changed.file,undefined);
  edit(1,2,'方干'); edit(27,205,'合方');
  const current = links();
  assert.ok(!isStep(current.find(e => e.a===1 && e.b===2)));
  assert.ok(isStep(current.find(e => e.a===27 && e.b===205)));
  assert.deepEqual(current.filter(e => !e.custom),original.filter(e => e!==mixed && e!==stem));
  assert.deepEqual(p.view().allEdges,raw.allEdges);
  assert.deepEqual(p.view().edges,raw.edges);
  edit(27,205,null);
  assert.equal(links().length,1073);
  const q=createProject(classic), empty=q.dump(), saved=JSON.stringify(p.dump());
  const preview=q.inspect(JSON.parse(saved));
  assert.deepEqual(q.dump(),empty);
  q.restore(preview.data);
  assert.deepEqual(q.view(),p.view());
  assert.ok(q.undo()); assert.deepEqual(q.dump(),empty);
  assert.ok(q.redo()); assert.equal(JSON.stringify(q.dump()),saved);
  q.load(JSON.parse(saved));
  assert.ok(!q.canUndo()); assert.equal(JSON.stringify(q.dump()),saved);
  assert.deepEqual(q.view(),p.view());
  for (const [a,b] of [[1,2],[27,205]]) p.apply({type:'resetRelation',a,b});
  assert.deepEqual(links(),original);
  assert.ok(!Object.hasOwn(p.dump(),'relationEdits'));
});
