import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRelationEdits, createProject } from '../domain/project.mjs';

const base = { revision: 'jf-free-v1', nodes: [], edges: [], ids: [] };
const fresh = () => createProject(base, []);
const sheet = (n, name) => ({ type: 'editSheet', n, patch: { name, eye: '录入' }, note: '笔记', level: 1 });
const offset = (kind, n, x, y) => ({ type: 'pointOffset', kind, n, x, y });

test('空库不借用任何底本方号，初始空档和建方后都可保存、预检、撤销与重开', () => {
  const p = fresh(), initial = p.dump();
  assert.deepEqual(initial.workspace, { schema: 2, revision: base.revision, ids: [], created: [],
    patches: {}, removed: [], edges: [], positions: {} });
  assert.deepEqual(p.view().catalog, []);
  assert.deepEqual(p.view().nodes, []);
  assert.deepEqual(p.view().allEdges, []);
  assert.equal(p.source(1), undefined);
  p.load(p.inspect(JSON.parse(JSON.stringify(initial))).data);
  const a = p.apply(sheet(null, '甲'));
  assert.equal(a, 10000);
  assert.ok(p.undo());
  assert.deepEqual(p.dump(), initial);
  assert.ok(p.redo());
  p.apply(sheet(a, '甲改'));
  const b = p.apply({ type: 'createLinked', node: { name: '乙' }, look: 'A', x: 1, y: -1,
    edge: { a, b: 0, t: '减量', tag: '酌减', src: '', quote: '' } });
  assert.equal(b, 10001);
  p.apply({ type: 'editRelation', before: { a, b }, edge: { a, b, t: '减味', src: '', quote: '' } });
  p.apply(offset('flat', b, 1, 2));
  p.apply(offset('space', b, -7, 0.5));
  p.apply({ type: 'setGroups', settings: { entries: [
    { id: 'group:1', label: '同读', ids: [b, a], deleted: false },
  ], order: ['group:1'] } });
  const edited = p.view();
  assert.deepEqual(edited.nodes.map(r => r.name), ['甲改', '乙']);
  assert.deepEqual(edited.nodes, edited.catalog);
  assert.deepEqual(p.dump().workspace.ids, [a, b]);
  assert.equal(applyRelationEdits(edited.allEdges, edited.relationEdits)[0].tag, '酌减');
  const q = fresh(), json = JSON.stringify(p.dump());
  q.restore(q.inspect(JSON.parse(json)).data);
  assert.deepEqual(q.view(), edited);
  assert.ok(q.undo());
  assert.deepEqual(q.dump(), initial);
  assert.ok(q.redo());
  assert.equal(JSON.stringify(q.dump()), json);
  for (const single of [true, false]) {
    q.load(JSON.parse(json));
    if (single) {
      q.apply({ type: 'remove', n: a });
      q.apply({ type: 'remove', n: b });
    } else q.apply({ type: 'removeMany', ids: [a, b] });
    q.load(q.dump());
    const v = q.view();
    assert.deepEqual(v.nodes, []);
    assert.deepEqual(v.catalog, edited.catalog);
    assert.deepEqual(v.positions, {});
    for (const field of ['offsets', 'relationEdits', 'groupSettings']) assert.deepEqual(v[field], edited[field]);
    q.apply({ type: 'includeMany', ids: [b, a] });
    assert.deepEqual(q.dump().workspace.ids, [b, a]);
  }
});

test('空库在命令和导入边界均拒绝虚构的方剂、位置、修改和连线', () => {
  const p = fresh();
  const n = p.apply({ type: 'create', node: { name: '测试方', original: '引文' } });
  p.apply(offset('flat', n, 1, 2)); p.undo();
  const saved = p.dump(), edge = { a: 1, b: n, t: '加味', quote: '引文', src: '笔记' };
  for (const cmd of [sheet(1, '伪造'), offset('flat', 1, 1, 2), { type: 'includeMany', ids: [1] },
    { type: 'remove', n: 1 }, { type: 'move', n: 1, look: 'A', x: 0, y: 0 }, { type: 'link', edge },
    { type: 'editRelation', before: null, edge }, { type: 'note', n: 1, text: '伪造' },
  ]) assert.throws(() => p.apply(cmd));
  let called = 0;
  const ids = Object.defineProperty([n], 0, { get() { called++; return n; } });
  for (const patch of [{ ids: [1] }, { ids }, { patches: { 1: { name: '未知' } } },
    { positions: { 'A-1': [0, 0] } }, { edges: [{ ...edge, user: true }] }]) {
    const workspace = { ...saved.workspace, ...patch };
    for (const fn of [p.load, p.restore, p.inspect]) assert.throws(() => fn({ ...saved, workspace }));
  }
  assert.equal(called, 0);
  assert.deepEqual(p.dump(), saved);
  assert.ok(p.canRedo());
});

test('两视图独立记偏移，图外方可调整，清零删除扩展字段，不改变旧图坐标', () => {
  const p = createProject({ ...base, revision: '位置', ids: [1], nodes: [{ n: 1 }, { n: 2 }] });
  const original = p.dump();
  p.apply(offset('flat', 2, 0, 0));
  assert.deepEqual(p.dump(), original);
  assert.ok(!p.canUndo());
  p.apply(offset('flat', 2, 100000, -100000));
  p.apply(offset('space', 2, -4.5, 0));
  const saved = p.dump();
  assert.deepEqual(saved.workspace, original.workspace);
  assert.deepEqual(saved.offsets, { flat: { 2: [100000, -100000] }, space: { 2: [-4.5, 0] } });
  p.view().offsets.flat[2][0] = 99;
  assert.deepEqual(p.dump(), saved);
  p.apply(offset('space', 2, -4.5, 0));
  assert.ok(p.undo());
  assert.deepEqual(p.view().offsets.space, {});
  p.redo();
  assert.deepEqual(p.dump(), saved);
  p.apply(offset('space', 2, 0, 0));
  p.apply(offset('flat', 2, 0, 0));
  assert.ok(!Object.hasOwn(p.dump(), 'offsets'));
  assert.deepEqual(p.view().offsets, { flat: {}, space: {} });
});

test('偏移拒绝未知视图、非法方号、坐标越界和访问器，不影响重做', () => {
  const p = fresh();
  const n = p.apply(sheet(null, '甲'));
  p.apply(offset('flat', n, 1, 2)); p.undo();
  const saved = p.dump();
  let calls = 0;
  for (const bad of [offset('xyz', n, 1, 2), offset('space', 1, 1, 2), offset('flat', n, '1', 0),
    offset('flat', n, Infinity, 0), offset('flat', n, 0, -100001), offset('flat', n, NaN, 1)]) {
    assert.throws(() => p.apply(bad));
  }
  const trap = Object.defineProperty([1, 1], 1, { get() { calls++; return 1; } });
  for (const offsets of [null, {}, { flat: {}, space: {}, extra: {} }, { flat: { 1: [1, 2] }, space: {} },
    { flat: { '010000': [1, 2] }, space: {} }, { get flat() { calls++; return {}; }, space: {} },
    ...[null, 7, [1], [1, 2, 3], [1, NaN], [1, -100001], ['1', 2], Array(2), trap]
      .map(pair => ({ flat: {}, space: { [n]: pair } })),
  ]) {
    for (const fn of [p.inspect, p.load, p.restore]) assert.throws(() => fn({ ...saved, offsets }));
  }
  assert.equal(calls, 0);
  assert.deepEqual(p.dump(), saved);
  assert.ok(p.canRedo());
});
