import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../domain/project.mjs';

const base = { revision: '分图', nodes: [205, 2, 3].map(n => ({ n, name: `方${n}` })), ids: [205, 2], edges: [] };
const blank = { revision: 'jf-free-v1', nodes: [], ids: [], edges: [] };
const board = 'group:205';
const pin = { type: 'labelPin', look: 'A', n: 205, offset: [10.5, -25] };
const layout = { positions: {}, zones: [] };

test('未调整方名的旧档原样往返，空映射省略，恢复自动不占空步', () => {
  const p = createProject(base);
  const old = { ...p.dump(), boards: { [board]: { ...layout, autoZones: [] } } };
  p.load(p.inspect(old).data);
  assert.deepEqual(p.view().labelPins, {});
  assert.ok(!Object.hasOwn(p.view().boards[board], 'labelPins'));
  for (const scope of [{}, { board }, { board: 'library' }]) p.apply({ ...pin, ...scope, offset: null });
  assert.equal(JSON.stringify(p.dump()), JSON.stringify(old));
  assert.ok(!p.canUndo());
  const empty = { ...old, labelPins: {}, boards: {
    [board]: { ...old.boards[board], labelPins: {} }, library: { ...layout, labelPins: {} },
  } };
  assert.equal(p.restore(empty), false);
  assert.deepEqual(p.dump(), old);
  assert.deepEqual(empty.boards[board].labelPins, {});
});

test('工作区和同号各分图的 A、B 方名独立，仅含方名的分图可重开、撤销、清空', () => {
  const p = createProject(base), entry = { id: 'group:205', label: '自建', ids: [205], deleted: false };
  p.apply({ type: 'setGroups', settings: { entries: [entry], order: [] } });
  const before = p.dump(), keys = [board, 'root:205', 'user:205', 'library'];
  const offset = [...pin.offset];
  p.apply({ ...pin, offset });
  offset.pop();
  p.apply({ ...pin, look: 'B', offset: [0, 0] });
  const expected = {};
  for (const [i, key] of keys.entries()) {
    const xy = [i, -4.25];
    p.apply({ ...pin, board: key, offset: xy });
    p.apply({ ...pin, board: key, look: 'B', offset: [1_000_000, -1_000_000] });
    expected[key] = { ...layout, labelPins: { 'A-205': [...xy], 'B-205': [1_000_000, -1_000_000] } };
    xy[0] = 77;
  }
  const saved = p.dump();
  assert.deepEqual(saved.workspace, before.workspace);
  assert.deepEqual(saved.labelPins, { 'A-205': pin.offset, 'B-205': [0, 0] });
  assert.deepEqual(saved.boards, expected);
  const q = createProject(base), data = q.inspect(saved).data;
  assert.ok(q.restore(data));
  data.labelPins['A-205'][0] = 11;
  data.boards[board].labelPins['A-205'][0] = 12;
  q.view().labelPins['A-205'][0] = 13;
  q.view().boards[board].labelPins['A-205'][0] = 14;
  assert.deepEqual(q.view(), p.view());
  assert.ok(q.undo());
  assert.deepEqual(q.view().boards, {});
  assert.ok(q.redo());
  assert.deepEqual(q.dump(), saved);
  q.load(saved);
  for (const scope of [{}, ...keys.map(board => ({ board }))]) {
    for (const look of ['A', 'B']) q.apply({ ...pin, ...scope, look, offset: null });
  }
  assert.ok(!Object.hasOwn(q.dump(), 'labelPins') && !Object.hasOwn(q.dump(), 'boards'));
  assert.ok(q.undo());
  assert.deepEqual(q.view().boards.library.labelPins, { 'B-205': [1_000_000, -1_000_000] });
  assert.ok(q.redo());
  assert.deepEqual(q.view().boards, {});
});

test('拖点、重置点位、分区增改和移出重入不改方名，清除方名不改分区', () => {
  const p = createProject(base);
  for (const scope of [{}, { board }]) {
    p.apply({ ...pin, ...scope });
    p.apply({ type: 'move', ...scope, look: 'A', n: 205, x: 12, y: -8 });
    p.apply({ type: 'moveMany', ...scope, look: 'A', coords: { 205: [30, -5] } });
    const id = p.apply({ type: 'zoneCreate', ...scope, ids: [205], name: '甲', color: 'ink' });
    p.apply({ type: 'zoneUpdate', ...scope, id, patch: { name: '乙' } });
    if (scope.board) p.apply({ type: 'setAutoZones', board, zones: [] });
    p.apply({ type: 'reset', ...scope, look: 'A' });
    const current = () => scope.board ? p.view().boards[board] : p.view();
    assert.deepEqual(current().positions, {});
    assert.deepEqual(current().labelPins, { 'A-205': pin.offset });
    const before = p.dump();
    p.apply({ ...pin, ...scope });
    p.apply({ ...pin, ...scope, offset: null });
    assert.equal(current().zones[0].name, '乙');
    if (scope.board) {
      assert.ok(!Object.hasOwn(current(), 'labelPins'));
      assert.deepEqual(current().autoZones, []);
    }
    assert.ok(p.undo());
    assert.deepEqual(p.dump(), before);
    assert.ok(p.canRedo());
  }
  p.apply({ type: 'remove', n: 205 });
  p.load(p.dump());
  p.apply({ type: 'include', n: 205 });
  assert.deepEqual(p.view().labelPins, { 'A-205': pin.offset });
  assert.deepEqual(p.view().boards[board].labelPins, p.view().labelPins);
});

test('空白库禁用内部占位号，自建方移出至空图仍保留工作区和分图方名', () => {
  const p = createProject(blank);
  assert.throws(() => p.apply({ ...pin, n: 1 }));
  assert.throws(() => p.apply({ ...pin, board: 'library', n: 1 }));
  const n = p.apply({ type: 'create', node: { name: '自建' } });
  p.apply({ ...pin, n });
  p.apply({ ...pin, n, board: 'library' });
  p.apply({ type: 'removeMany', ids: [n] });
  const q = createProject(blank);
  q.load(p.dump());
  assert.deepEqual(q.view().nodes, []);
  assert.deepEqual(q.view().labelPins, { [`A-${n}`]: pin.offset });
  assert.deepEqual(q.view().boards.library.labelPins, q.view().labelPins);
});

test('非法方号、视图、偏移和访问器在命令及读档边界被拒绝，历史和快照不变', () => {
  const p = createProject(base);
  p.apply(pin);
  p.apply({ ...pin, board });
  p.undo();
  const saved = p.dump();
  let calls = 0;
  const trap = () => { calls++; return 1; };
  const bad = [undefined, 1, {}, [1], Array(2), [1, 2, 3], [0, '0'], [null, 0], [0, Infinity], [NaN, 1],
    [0, -1_000_001], Object.defineProperty([1, 2], 0, { get: trap }), Object.assign([1, 2], { toJSON: trap })];
  for (const key of ['__proto__', 'group:99', 'user:205', 'workspace', undefined, null]) {
    assert.throws(() => p.apply({ ...pin, board: key }));
  }
  for (const scope of [{}, { board }]) {
    for (const patch of [{ look: 'C' }, { look: { toString: trap } }, { n: '205' }, { n: 99, offset: null },
      { n: { toString: trap } }, { x: 2 }, ...bad.map(offset => ({ offset }))]) {
      assert.throws(() => p.apply({ ...pin, ...scope, ...patch }));
    }
    for (const labelPins of [null, [], { get 'A-205'() { return trap(); } }, { toJSON: trap },
      ...['C-205', 'B-0205', 'A-99', '__proto__'].map(key => ({ [key]: [0, 0] })),
      ...[null, ...bad].map(xy => ({ 'A-205': xy }))]) {
      const file = scope.board ? { ...saved, boards: { [board]: { ...layout, labelPins } } } : { ...saved, labelPins };
      for (const fn of [p.inspect, p.load, p.restore]) assert.throws(() => fn(file));
    }
  }
  assert.equal(calls, 0);
  assert.deepEqual(p.dump(), saved);
  assert.ok(p.canUndo() && p.canRedo());
});
