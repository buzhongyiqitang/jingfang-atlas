import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classic as catalog } from '../scripts/seed.mjs';
import { effectiveEdges } from '../audit/core/relations.mjs';
import { generations } from '../lenses/generation.mjs';
import { buildFamilies } from '../families/index.mjs';
import { arrange } from '../layout/layout.mjs';
import { atlasLabels } from '../canvas/labels.mjs';

const { collections } = catalog;
const lib = new Map(catalog.nodes.map(node => [node.n, node]));
const edges = effectiveEdges(catalog.nodes, catalog.edges, catalog);
const levels = generations(catalog.nodes, edges);
const families = buildFamilies(catalog.nodes, edges, levels);
const portals = new Set(buildFamilies(catalog.nodes, edges, levels, [], edges, true)
  .filter(g => g.ids.length >= 5).map(g => g.root));
const desktop = { w: 1066, h: 700 }; // 1440×900 扣去侧栏与工具条

// 记录 SVG 指令；不模拟排版或浏览器字体度量。
function draw(parent, tag, attrs = {}, value) {
  const classes = new Set((attrs.class || '').split(' '));
  const el = {
    tag, value, attrs, style: {}, children: [],
    classList: {
      contains: c => classes.has(c), add: c => classes.add(c),
      toggle: (c, on) => on ? classes.add(c) : classes.delete(c),
    },
    setAttribute: (k,v) => { attrs[k] = String(v); },
    querySelectorAll: name => el.children.filter(c => c.tag === name),
    remove: () => parent.children.splice(parent.children.indexOf(el), 1),
  };
  parent?.children.push(el);
  return el;
}

function graph(group, changes = {}, view = desktop) {
  const ids = group?.ids ?? [...lib.keys()], root = group?.ids[0] ?? null;
  const layoutEdges = edges.filter(e => ids.includes(e.a) && ids.includes(e.b));
  const model = { nodes:ids.map(n => lib.get(n)), atlas:true, freeBoard:true, scope:group?.id ?? 'library',
    layoutEdges, familyRoot:root, families, panorama:!root, portals:root ? null : portals,
    active:root, mode:'A', positions:{}, ...changes };
  const all = arrange(model.nodes, model.positions, model.mode, model);
  const portrait = view.h > view.w*1.2;
  if (portrait) for (const p of all.values()) [p.x, p.y] = [-p.y, p.x];
  const nodes = new Map([...all].map(([n,p]) => [n, {p, g: draw(null, 'g', {class:p.root ? 'seal' : ''})}]));
  const names = new Map(model.nodes.map(n => [n.n,n.name]));
  const scene = { all, nodes, names, portrait, selected:new Set([model.active]), districts:new Map() };
  const render = atlasLabels(scene, model, draw);
  const centre = all.get(root) ?? { x:0, y:0 }, {w,h} = view;
  const radius = axis => Math.max(...[...all.values()].map(p => Math.abs(p[axis]-centre[axis]) + p.r));
  const margin = root ? Math.min(52,w*.09,h*.09) : 16;
  const extent = axis => {
    const min = Math.min(...[...all.values()].map(p => p[axis]-p.r));
    const max = Math.max(...[...all.values()].map(p => p[axis]+p.r));
    return {span:max-min, mid:(min+max)/2};
  };
  const x = extent('x'), y = extent('y');
  const s = root ? Math.min(1.48, (w/2-margin)/radius('x'), (h/2-margin)/radius('y'))
    : Math.min(1.65, (w-2*margin)/x.span, (h-2*margin)/y.span);
  const camera = { x:w/2-(root ? centre.x : x.mid)*s, y:h/2-(root ? centre.y : y.mid)*s, s };
  const project = delta => render({...camera,...delta}, view);
  project();
  return { nodes, camera, project, root };
}

const text = node => node.g.querySelectorAll('text')[0];
const lines = node => text(node).querySelectorAll('tspan').map(c => c.value);
const alpha = node => text(node).style.display === 'none' ? 0 : Number(text(node).style.opacity ?? 1);
const pose = node => [node.label, text(node).attrs.transform, text(node).attrs['font-size'], lines(node), alpha(node)];
const anchor = node => [node.labelAnchor, lines(node)];
const countShown = nodes => [...nodes.values()].filter(node => alpha(node) >= .9).length;

test('麻黄类：平移数像素、越过边界、返回均不换侧、重排或闪隐', () => {
  const { nodes, camera, project } = graph(collections.find(g => g.ids[0] === 205));
  const before = new Map([...nodes].map(([n,node]) => [n,pose(node)]));
  for (const dx of [3, 7, 29.25, -291, 1300, -8000, 0]) {
    project({x:camera.x+dx, y:camera.y-dx*.75});
    for (const [n,node] of nodes) assert.deepEqual(pose(node), before.get(n), `${n} 方，平移 ${dx}`);
  }
});

test('桂枝类：放大至 402% 仍靠近原点、沿原方向连续收近，放大后平移不改变偏移', () => {
  const {nodes,project} = graph(collections[0]);
  project({s:4.02});
  const before = new Map([...nodes].map(([n,node]) => [n,pose(node)]));
  for (const {p,label:l,labelAnchor:a} of nodes.values()) {
    assert.ok(l);
    assert.ok(Math.abs(l.x*a.y-l.y*a.x)<1e-6);
    if (p.root) continue;
    assert.ok(l.x*a.x+l.y*a.y>0);
    const gap = Math.hypot(Math.max(0,Math.abs(l.x)-l.rx),Math.max(0,Math.abs(l.y)-l.ry))-p.r;
    assert.ok(gap*4.02 < 30,`${p.n} 方离点 ${gap*4.02}px`);
  }
  project({s:4.02,x:-2160.3,y:720});
  for (const [n,node] of nodes) {
    assert.deepEqual(pose(node),before.get(n));
    assert.deepEqual([+text(node).attrs['data-label-dx'],+text(node).attrs['data-label-dy']],[node.label.x,node.label.y]);
  }
});

test('18 个真实方群：桌面首屏保留可读方名，主方名称完整', () => {
  let count = 0, shown = 0;
  for (const group of collections) {
    const {nodes, root, camera} = graph(group);
    count += nodes.size;
    const seal = nodes.get(root);
    assert.equal(lines(seal).join(''), lib.get(root).name);
    assert.equal(alpha(seal), 1);
    for (const node of nodes.values()) {
      if (alpha(node) < .9) continue;
      assert.ok(Number(text(node).attrs['font-size'])*camera.s >= 11.99);
      shown++;
    }
  }
  console.log(`初始可读：${shown}/${count}`);
  assert.equal(count, 543);
  assert.ok(shown >= 535);
});

test('625 方全景：主方入口可点，缩放只改变字号和渐显，不换位或折行', () => {
  const { nodes, camera, project } = graph(null);
  assert.equal(nodes.size,625);
  const anchors = new Map([...nodes].map(([n,node]) => [n,anchor(node)]));
  const initial = countShown(nodes);
  for (const n of [3,205]) {
    const node = nodes.get(n);
    assert.ok(text(node).classList.contains('portal'));
    assert.ok(alpha(node) >= .9);
    assert.notEqual(text(node).style.pointerEvents,'none');
  }
  let faded = false;
  const opacities = new Map([...nodes.keys()].map(n => [n,0]));
  for (const s of [.06,.2,.4,.52,.68,.74,.9,1,1.4,2,3,5]) {
    project({s});
    for (const [n,node] of nodes) {
      assert.deepEqual(anchor(node), anchors.get(n));
      if (node.label) {
        const l=node.label,a=node.labelAnchor;
        assert.ok(Math.abs(l.x*a.y-l.y*a.x)<1e-6 && l.x*a.x+l.y*a.y>=0);
        assert.equal(text(node).attrs.transform,`translate(${l.x} ${l.y})`);
      }
      assert.ok(alpha(node) >= opacities.get(n));
      if (alpha(node)>0 && alpha(node)<1) faded = true;
      opacities.set(n,alpha(node));
      if (!alpha(node)) assert.equal(text(node).style.display,'none');
    }
  }
  assert.ok(faded);
  assert.ok(initial>=3 && countShown(nodes)>initial);
  assert.equal(countShown(nodes),625);
  console.log(`全景：${initial}（${camera.s.toFixed(3)} 倍）至 ${countShown(nodes)}（5 倍）`);
});

test('手调偏移按 A/B 与库隔离；零偏移、窄屏、极小缩放和拖点后仍保留', () => {
  const group = collections.find(g => g.ids[0]===205);
  const member = group.ids[1];
  const labelPins = {'A-205':[0,0], [`A-${member}`]:[-135.5,60], [`B-${member}`]:[0,91]};
  for (const mode of ['A','B']) {
    const {nodes,project} = graph(group,{mode,labelPins,positions:{[`${mode}-${member}`]:[600,-100]}},{w:390,h:720});
    for (const s of [.06,.5,1,5]) {
      project({s,x:2358,y:-961});
      const node = nodes.get(member), [dx,dy] = labelPins[`${mode}-${member}`];
      assert.equal(text(node).attrs['data-label-pinned'],'true');
      assert.deepEqual([node.label.x,node.label.y],[dx,dy]);
      assert.deepEqual([+text(node).attrs['data-label-dx'],+text(node).attrs['data-label-dy']],[dx,dy]);
      assert.equal(text(node).attrs.transform,`translate(${dx} ${dy})`);
      assert.equal(alpha(node),1);
      if (mode==='A') assert.equal(text(nodes.get(205)).attrs['data-label-pinned'],'true');
      if (s===1) assert.equal(node.g.querySelectorAll('line')[0].style.display,'');
    }
  }
  const first = graph(group,{libraryId:'one',labelPins});
  const other = graph(group,{libraryId:'two',active:member, nodes:group.ids.map(n => n===member ? {n,name:'同号方'} : lib.get(n))});
  assert.equal(text(other.nodes.get(member)).attrs['data-label-pinned'],undefined);
  assert.equal(lines(other.nodes.get(member)).join(''),'同号方');
  assert.equal(first.nodes.get(member).label.x,-135.5);
  const panorama = graph(null,{labelPins});
  panorama.project({s:.06});
  const pinned = panorama.nodes.get(member);
  assert.equal(alpha(pinned),1);
  assert.deepEqual([pinned.label.x,pinned.label.y],labelPins[`A-${member}`]);
});

test('拖点或切换选中不改变全图自动锚点；窄屏主方保持可读', () => {
  const group = collections[0], member = group.ids[1], view = {w:390,h:610};
  const first = graph(group,{},view);
  const second = graph(group,{active:member,positions:{[`A-${member}`]:[490,-730]}},view);
  second.project({s:first.camera.s});
  for (const [n,node] of first.nodes) {
    assert.deepEqual(anchor(second.nodes.get(n)),anchor(node));
    assert.equal(text(second.nodes.get(n)).attrs.transform,text(node).attrs.transform);
  }
  const seal = first.nodes.get(first.root);
  for (const s of [.06,.2,.47,.9,2.1,5]) {
    first.project({s});
    assert.equal(alpha(seal),1);
    assert.ok(Number(text(seal).attrs['font-size'])*s>=12);
  }
});
