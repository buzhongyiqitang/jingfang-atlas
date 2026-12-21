import test from 'node:test';
import assert from 'node:assert/strict';
import * as generation from '../lenses/generation.mjs';
import { buildOrbit, withFlatOffsets } from '../lenses/diagrams.mjs';
import { stack } from '../strata/projection.mjs';

const { generations, withLevels, explain, ancestry, summary, filterLinks } = generation;
const nodes = [1, 3, 5, 12, 15, 16].map(n => ({ n, name: `方${n}` }));
const edges = [
  { a: 1, b: 3, t: '方干' }, { a: 3, b: 5, t: '加味' },
  { a: 5, b: 12, t: '加味' }, { a: 3, b: 15, t: '方干' },
];
const auto = generations(nodes, edges);

test('独立库不套用预设方号，演化从第一层起，纯方干及孤立方不计层', () => {
  const data = generations(nodes, edges, { generic:true });
  assert.equal(data.generic, true);
  assert.deepEqual([...data.ranks.values()].map(r => r.level), [-2, 0, 1, 2, -2, -1]);
  assert.equal(data.references.length, 0);
  assert.equal(data.roles.get('1/3'), '拆方');
  for (const r of data.ranks.values()) {
    const labels = [generation.rankTitle(r), generation.shortLevel(r.level, true), explain(r, data.ranks, String)];
    assert.doesNotMatch(labels.join(' '), /基础方干|成方|底本|示例|补校/);
  }
  assert.equal(generation.rankTitle(data.ranks.get(3)), '自动 · 第 1 层');
  const star = buildOrbit(nodes, edges, data);
  assert.equal(star.rings[0].label, '第 1 层');
  const space = stack({ star, edges, visible:new Set(star.points.keys()) });
  for (const { n } of nodes) {
    assert.equal(space.points.get(n).visible, true);
    assert.equal(generation.rankTitle(star.points.get(n)), generation.rankTitle(space.points.get(n)));
    assert.equal(generation.rankTitle(star.points.get(n)), generation.rankTitle(data.ranks.get(n)));
  }
});

test('手动位置不改自动排版或层级，平面与立体偏移独立生效', () => {
  const star = buildOrbit(nodes, edges, auto), before = structuredClone(star);
  const offsets = { flat:{ 3:[23,-34] }, space:{ 3:[-11,22] } };
  const moved = withFlatOffsets(star, offsets.flat);
  const p = star.points.get(3), q = moved.points.get(3);
  assert.deepEqual([q.x, q.y, q.labelX, q.labelY], [p.x+23, p.y-34, p.labelX+23, p.labelY-34]);
  const model = { star, edges, visible:new Set(star.points.keys()) };
  const normal = stack(model), shifted = stack({ ...model, star:moved, offsets });
  const a = normal.points.get(3), b = shifted.points.get(3);
  assert.deepEqual([b.x,b.y,b.z], [a.x-11,a.y,a.z+22]);
  assert.deepEqual(normal.points.get(5), shifted.points.get(5));
  assert.deepEqual(shifted.links, edges);
  assert.deepEqual(star, before);
});

test('无设定或无有效方号、层号时复用原数据；手动设到原层仍标识为手动', () => {
  for (const levels of [undefined, null, {}, { 404: 2 }, { 1: -1, 3: 12, 5: 1.5, 12: '3', 15: null }, Object.create({ 1: 2 })]) {
    assert.equal(withLevels(auto, levels), auto);
  }
  const same = withLevels(auto, { 1: 0 });
  assert.equal(same.ranks.get(1).manual, true);
  assert.equal(same.ranks.get(1).autoLevel, 0);
  assert.equal(same.ranks.get(1).level, 0);
  assert.equal(same.ranks.get(5), auto.ranks.get(5));
});

test('同层、逆层不倒转母子，不折叠自动路径，不把手动首层解释成基础方干', () => {
  const original = structuredClone(auto);
  const view = withLevels(auto, { 3: 11, 5: 0, 12: 0 });
  assert.deepEqual(auto, original);
  for (const key of ['roles', 'references', 'main']) assert.equal(view[key], auto[key]);
  assert.deepEqual(ancestry(view, 12), ancestry(auto, 12));
  const child = view.ranks.get(5);
  assert.equal(child.basis, auto.ranks.get(5).basis);
  assert.equal(child.autoLevel, 2);
  assert.equal(child.level, 0);
  const explanation = explain(child, view.ranks, String);
  assert.match(explanation, /自动.*第 3 层/);
  assert.match(explanation, /3（加味）/);
  assert.doesNotMatch(explanation, /基础方干/);
});

test('跳层、拆方与未连线方手动入层，平面和立体均按显示层筛选，保留真实连线', () => {
  const view = withLevels(auto, { 1: 11, 5: 1, 12: 6, 15: 6, 16: 11 });
  assert.deepEqual(summary(view).map(t => [t.level, t.number]), [[1, 2], [6, 2], [11, 2]]);
  const star = buildOrbit(nodes, edges, view);
  assert.deepEqual(star.rings.map(r => r.level), [1, 6, 11]);
  assert.deepEqual(star.trays, []);
  const model = { star, edges, visible: new Set(star.points.keys()) };
  const scene = stack(model, 1, 11);
  assert.deepEqual(scene.layers.map(l => [l.level, l.count]), [[1, 2], [6, 2], [11, 2]]);
  for (const { n } of nodes) {
    const rank = view.ranks.get(n);
    for (const point of [star.points.get(n), scene.points.get(n)]) {
      assert.equal(point.level, rank.level);
      assert.equal(!!point.manual, !!rank.manual);
      assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
    }
  }
  assert.deepEqual(scene.links, edges);
  assert.deepEqual(filterLinks(edges, view.roles, 'main'), edges.slice(0, 3));
  const partial = stack({ ...model, level: '6' });
  assert.deepEqual(partial.links, edges.slice(1));
  assert.deepEqual(partial.layers.map(l => l.level), [1, 6]);
  assert.equal(partial.points.get(16).visible, false);
});
