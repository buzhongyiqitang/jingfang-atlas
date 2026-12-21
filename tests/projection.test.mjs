import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOrbit } from '../lenses/diagrams.mjs';
import { cameraFrame, project, stack } from '../strata/projection.mjs';
import { screenGrid } from '../strata/grid.mjs';

const nodes = ['甲', '乙', '甲乙合方', '衍方', '待考', '待考二'].map((name, n) => ({ name, n }));
const edges = [{ a: 0, b: 2, t: '合方' }, { a: 1, b: 2, t: '合方' }, { a: 2, b: 3, t: '半方干' }];
const model = { star: buildOrbit(nodes, edges), edges, visible: new Set(nodes.map(p => p.n)), level: 'all' };
const view = { yaw: -.9, pitch: .25, scale: 1, panX: 0, panY: 0 };

test('每个方号只出现一次，合方保留两母方，待考单列灰盘', () => {
  const initial = structuredClone(model);
  const { layers, points, links } = stack(model);
  assert.deepEqual(links, edges);
  assert.deepEqual(layers.map(l => [l.level, l.count]), [[0, 1], [1, 1], [2, 1], [-2, 1], [-1, 2]]);
  assert.equal(points.size, nodes.length);
  for (const p of points.values()) {
    assert.equal(p.level, model.star.points.get(p.n).level);
    const plate = layers.find(l => l.level === p.level);
    assert.equal(p.y, plate.y);
    assert.ok(Math.hypot(p.x, p.z) < plate.radius);
  }
  assert.equal(new Set([...points.values()].map(p => `${p.x},${p.y},${p.z}`)).size, nodes.length);
  for (const { a, b,t } of links) if(t==='合方')assert.ok(points.get(a).y > points.get(b).y);
  assert.deepEqual(layers.filter(l=>l.shelf).map(l=>l.level),[-2,-1]);
  assert.equal(layers.at(-1).y,layers.at(-2).y);
  assert.deepEqual(model, initial);
});

test('筛选不重排，隐藏方干保留合方，不跨被隐藏的方补线', () => {
  const base = stack(model);
  const filtered = stack({ ...model, masked: true, visible: new Set([0, 2, 3, 4]) });
  assert.deepEqual(filtered.links, edges.slice(0, 1));
  assert.deepEqual(filtered.layers.map(l => [l.level, l.count]), [[1, 1], [2, 1], [-2, 1], [-1, 1]]);
  assert.deepEqual(stack({ ...model, level: '1' }).layers.map(l => l.level), [0, 1]);
  assert.deepEqual(stack({ ...model, visible: new Set([0, 3]) }).links, []);
  for (const [id, p] of filtered.points) {
    for (const key of ['x', 'y', 'z', 'level']) assert.equal(p[key], base.points.get(id)[key]);
  }
});

test('层距只改高度，聚焦盘保留其他层、关系和原始夹角', () => {
  const ordinary = stack(model), wide = stack(model, 1.5), hero = stack(model, 1, 1);
  assert.ok(hero.layers[1].radius > ordinary.layers[1].radius);
  assert.ok(hero.layers[0].radius < ordinary.layers[0].radius);
  assert.deepEqual(hero.links, edges);
  for (const [n, p] of ordinary.points) {
    const q = wide.points.get(n), r = hero.points.get(n);
    assert.ok(Math.abs(q.y - p.y * 1.5) < 1e-8);
    assert.equal(q.x, p.x);
    assert.equal(q.z, p.z);
    assert.ok(Math.abs(p.x * r.z - r.x * p.z) < 1e-8);
  }
});

test('正交相机绕竖轴旋转、俯视与取景适配', () => {
  const { layers, points } = stack(model);
  const frame = options => cameraFrame(layers, 870, 540, { ...view, ...options });
  const p = points.get(1);
  assert.notEqual(project(p, frame({})).screenX, project(p, frame({ yaw: .7 })).screenX);
  const top = frame({ pitch: Math.PI / 2 });
  assert.ok(Math.abs(project(p, top).screenY - project({ ...p, y: -90 }, top).screenY) < 1e-8);
  for (const pitch of [.1, .46, 1.14, Math.PI / 2]) {
    for (const { radius, y } of layers.filter(l=>!l.shelf)) {
      for (let angle = 0; angle < 6.29; angle += .095) {
        const { screenX, screenY } = project({ x: Math.cos(angle) * radius, z: Math.sin(angle) * radius, y }, frame({ pitch }));
        assert.ok(screenX > 0 && screenY > 0 && screenX < 870 && screenY < 540);
      }
    }
  }
});

test('空图、单个待考和纯非核心图均可取景', () => {
  for (const subset of [[], nodes.slice(4, 5), [nodes[2], nodes[3]]]) {
    const { points, layers } = stack({ ...model, star: buildOrbit(subset, edges) });
    const frame = cameraFrame(layers, 390, 220, view);
    assert.ok(Number.isFinite(frame.k));
    assert.equal(points.size, subset.length);
    for (const p of points.values()) assert.ok(Number.isFinite(project(p, frame).screenX));
  }
});

test('密集区域在就近留白放置优先方名，方点和文字都能命中', () => {
  const grid = screenGrid(800, 500);
  const p = { n: 8, screenX: 400, screenY: 250, dot: 7 };
  grid.add(400, 250, 200, 135);
  grid.add(400, 250, p.dot, p.dot, p);
  assert.equal(grid.place(p, 100, 17, false), null);
  const box = grid.place(p, 100, 17, true);
  assert.ok(box && (box.x+box.w<=200 || box.x-box.w>=600 || box.y+box.h<=115 || box.y-box.h>=385));
  assert.ok(Math.hypot(box.x-p.screenX,box.y-p.screenY)<=160,'上方有留白时不应拉到屏幕边缘');
  assert.equal(grid.pick(box.x, box.y, 11), 8);
  assert.equal(grid.pick(400, 250, 11), 8);
  assert.equal(grid.pick(650, 450, 11), undefined);
});
