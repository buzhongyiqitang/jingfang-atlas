import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject } from '../domain/project.mjs';

const base = {
  revision: '旧档部分工作区', nodes: [205, 2, 3, 4].map(n => ({ n, name: `方${n}`, original: '出处' })),
  ids: [205, 2], edges: [{ a: 205, b: 3, t: '加味', quote: '出处', src: '卷一' }],
};
const project = () => createProject(base);
const entry = { id: 'group:205', label: '自建', ids: [205, 3], deleted: false };
const groups = (...entries) => ({ type: 'setGroups', settings: { entries, order: [] } });
const zone = { type: 'zoneCreate', name: '本方', color: 'jade', ids: [205] };
const move = { type: 'moveMany', look: 'A', coords: { 3: [12.25, -7] } };
const board = 'group:205';

test('旧档无分图字段，空操作不写入，清空最后一张板后可撤销', () => {
  const p = project(), old = p.dump();
  assert.deepEqual(p.view().boards, {});
  assert.ok(!Object.hasOwn(old, 'boards'));
  p.load(p.inspect(old).data);
  p.apply({ type: 'reset', board, look: 'A' });
  p.apply({ ...move, board, coords: {} });
  assert.deepEqual(p.dump(), old);
  assert.ok(!p.canUndo());
  p.apply({ ...move, board });
  const saved = p.dump();
  p.apply({ type: 'reset', board, look: 'A' });
  assert.ok(!Object.hasOwn(p.dump(), 'boards'));
  assert.ok(p.undo());
  assert.deepEqual(p.dump(), saved);
  assert.ok(p.undo());
  assert.deepEqual(p.dump(), old);
});

test('同一方号在原工作区、策划群、衍方群、自建群和全库的布局与分区互不影响', () => {
  const p = project();
  p.apply(groups(entry));
  p.apply({ type: 'move', n: 205, look: 'A', x: 12, y: 15 });
  p.apply(zone);
  p.apply({ type: 'editSheet', n: 3, patch: { name: '校订' }, note: '图外方', level: 4 });
  const before = p.view(), ws = p.dump().workspace;
  const expected = {};
  for (const [i, key] of [board, 'root:205', 'user:205', 'library'].entries()) {
    const id = p.apply({ ...zone, board: key, ids: [205, 3], name: key });
    p.apply({ ...move, board: key, coords: { 205: [0, i], 3: [i, -1] } });
    expected[key] = { positions: { 'A-205': [0, i], 'A-3': [i, -1] },
      zones: [{ id, name: key, color: 'jade', collapsed: false, members: [205, 3] }] };
    assert.deepEqual(p.view().boards, expected);
  }
  assert.deepEqual({ ...p.view(), logs: before.logs, boards: {} }, before);
  assert.deepEqual(p.dump().workspace, ws);
  p.view().boards[board].zones[0].members.pop();
  p.dump().boards.library.positions['A-3'][0] = 222;
  assert.deepEqual(p.view().boards, expected);
  const q = project(), data = q.inspect(JSON.parse(JSON.stringify(p.dump()))).data;
  q.restore(data);
  assert.deepEqual(q.view(), p.view());
  assert.ok(q.undo());
  assert.deepEqual(q.view().boards, {});
  assert.ok(q.redo());
  q.load(data);
  data.boards[board].zones.length = 0;
  assert.deepEqual(q.view().boards, expected);
  assert.ok(!q.canUndo());
});

test('分图跨区拖动只占一次撤销，按视图重置时不删分区和另一套位置', () => {
  const p = project();
  const a = p.apply({ ...zone, board, padding: 200 });
  const b = p.apply({ ...zone, board, ids: [3, 4] });
  p.apply({ type: 'move', board, n: 3, look: 'B', x: -1_000_000, y: 1_000_000 });
  const before = p.dump(), coords = { 3: [12, 1], 4: [22, 3] }, drop = { ids: [3, 4], zoneId: a };
  p.apply({ ...move, board, coords, drop });
  coords[3].pop(); drop.ids.pop();
  const after = p.dump();
  assert.deepEqual(after.boards[board].zones.map(z => z.members), [[205, 3, 4], []]);
  assert.deepEqual(after.boards[board].positions['A-3'], [12, 1]);
  assert.ok(p.undo());
  assert.deepEqual(p.dump(), before);
  assert.ok(p.redo());
  assert.deepEqual(p.dump(), after);
  p.apply({ type: 'reset', board, look: 'A' });
  assert.deepEqual(p.view().boards[board], { positions: { 'B-3': [-1_000_000, 1_000_000] }, zones: after.boards[board].zones });
  p.apply({ type: 'zoneAssign', board, id: b, ids: [4] });
  p.apply({ type: 'zoneAssign', board, id: null, ids: [3] });
  assert.deepEqual(p.view().boards[board].zones.map(z => z.members), [[205], [4]]);
  p.apply({ type: 'zoneRemove', board, id: a });
  assert.deepEqual(p.view().boards[board].zones.map(z => z.id), [b]);
  assert.ok(p.undo());
  assert.equal(p.view().boards[board].zones[0].padding, 200);
});

test('分区修改同步替换成员、改名换色、调整外扩量与折叠，分图和工作区各自互斥', () => {
  const p = project();
  for (const scope of [{}, { board }]) {
    const first = p.apply({ ...zone, ...scope, padding: 30 });
    const other = p.apply({ ...zone, ...scope, ids: [2] });
    const before = p.dump(), members = [2];
    const patch = { name: '更名', color: 'gold', collapsed: true, members, padding: 15 };
    p.apply({ type: 'zoneUpdate', ...scope, id: first, patch });
    members.push(205);
    const zones = () => scope.board ? p.view().boards[board].zones : p.view().zones;
    assert.deepEqual(zones()[0], { ...patch, id: first, members: [2] });
    assert.deepEqual(zones()[1].members, []);
    assert.ok(p.undo());
    assert.deepEqual(p.dump(), before);
    assert.ok(p.redo());
    p.apply({ type: 'zoneUpdate', ...scope, id: first, patch: { members: [], padding: 0 } });
    assert.deepEqual(zones()[0].members, []);
    assert.equal(zones()[0].padding ?? 0, 0);
    assert.equal(zones()[1].id, other);
  }
  const q = project();
  q.load(p.dump());
  assert.deepEqual(q.view(), p.view());
});

test('移出、合并、软删与恢复保留原板，重置全部或移除自建记录后复用编号从空板开始', () => {
  const p = project(), user = 'user:205';
  p.apply(groups(entry));
  for (const key of [board, 'root:205', user]) {
    p.apply({ ...zone, board: key, name: key, ids: [205, 3] });
    p.apply({ ...move, board: key });
  }
  const before = p.dump();
  p.apply(groups({ ...entry, ids: [205] }));
  assert.deepEqual(p.view().boards, before.boards);
  assert.ok(p.undo());
  assert.deepEqual(p.dump(), before);
  const merged = { id: 'root:205', label: '合并目标', ids: [2, 3], deleted: false };
  p.apply(groups({ ...entry, deleted: true }, merged));
  const q = project();
  q.load(p.dump());
  q.apply(groups(entry, merged));
  assert.deepEqual(q.view().boards, before.boards);
  q.apply({ type: 'remove', n: 205 });
  assert.deepEqual(q.view().boards, before.boards);
  q.apply({ type: 'include', n: 205 });
  assert.deepEqual(q.view().boards, before.boards);
  for (const reset of [groups(merged), { type: 'setGroups', settings: null }]) {
    q.apply(reset);
    assert.deepEqual(q.view().boards, { [board]: before.boards[board], 'root:205': before.boards['root:205'] });
    q.apply(groups({ ...entry, label: '复用编号', ids: [2] }));
    assert.equal(q.view().boards[user], undefined);
    assert.ok(q.undo() && q.undo());
    assert.deepEqual(q.view().boards, before.boards);
  }
});

test('损坏的分图、坐标、归属和访问器在编辑与读档边界均被拒绝，不改变工程和历史', () => {
  const p = project(), id = p.apply({ ...zone, board });
  p.apply({ ...move, board });
  p.undo();
  const saved = p.dump(), layout = saved.boards[board];
  let calls = 0;
  const trap = () => { calls++; return 1; };
  const xy = Object.defineProperty([0, 1], 0, { get: trap });
  const invalidKeys = ['__proto__', 'constructor', 'workspace', 'library:1', 'group:0205', 'root:0', 'root:99',
    'group:99', 'user:205', 'root:-1', 'group:9007199254740992'];
  const badPadding = [-1, 201, 0.5, '4', null, undefined];
  for (const cmd of [
    ...[...invalidKeys, 1, null, undefined, { toString: trap }].map(key => ({ ...move, board: key })),
    { type: 'removeMany', board, ids: [205] }, { type: 'reset', board, look: 'C' },
    { ...move, board, coords: { 3: xy } }, { ...move, board, coords: { '03': [1, 2] } },
    { ...move, board, coords: { 3: [0, Infinity] } }, { ...move, board, coords: { 99: [0, 0] } },
    { ...move, board, drop: { ids: [205], zoneId: id } }, { ...move, board, drop: { ids: [3], zoneId: 'absent' } },
    ...badPadding.map(padding => ({ ...zone, board, padding })),
    ...[...badPadding.map(padding => ({ padding })), { members: [3, 3] }, { members: [0] }, { members: [99] },
      { members: xy }, { members: ['205'] }, { get members() { return trap(); } }]
      .map(patch => ({ type: 'zoneUpdate', board, id, patch })),
  ]) assert.throws(() => p.apply(cmd));
  for (const boards of [null, [], { get library() { return trap(); } }, ...invalidKeys.map(key => ({ [key]: layout })),
    ...[{ positions: {} }, { ...layout, edges: [] }, { ...layout, toJSON: trap },
      ...[{ 'A-3': xy }, { 'A-03': [1, 2] }, { 'B-3': [1, 1_000_001] }, { 'A-99': [0, 0] }, { 'C-3': [1, 2] }]
        .map(positions => ({ ...layout, positions })),
      { ...layout, zones: [...layout.zones, { ...layout.zones[0], id: 'another' }] },
      { ...layout, zones: [{ ...layout.zones[0], padding: 201 }] },
    ].map(value => ({ [board]: value })),
  ]) for (const fn of [p.inspect, p.load, p.restore]) assert.throws(() => fn({ ...saved, boards }));
  assert.equal(calls, 0);
  assert.deepEqual(p.dump(), saved);
  assert.ok(p.canUndo() && p.canRedo());
});

test('自动分区默认省略、空数组表示取消，用户分区可独立编辑，null 恢复默认且可撤销', () => {
  const p = project(), key = 'root:205';
  const manual = p.apply({ ...zone, board: key });
  const automatic = [{ id: 'auto-1', name: '自动一', color: 'blue', members: [2, 3], collapsed: false, padding: 8 }];
  p.apply({ type: 'setAutoZones', board: key, zones: automatic });
  assert.deepEqual(p.view().boards[key].zones, [p.view().boards[key].zones[0]]);
  assert.deepEqual(p.view().boards[key].autoZones, automatic);
  assert.equal(p.view().boards[key].zones[0].id, manual);
  const saved = p.dump();
  p.apply({ type: 'setAutoZones', board: key, zones: [] });
  assert.deepEqual(p.view().boards[key].autoZones, []);
  assert.ok(Object.hasOwn(p.dump().boards[key], 'autoZones'));
  p.apply({ type: 'setAutoZones', board: key, zones: null });
  assert.ok(!Object.hasOwn(p.dump().boards[key], 'autoZones'));
  assert.ok(p.undo());
  assert.deepEqual(p.view().boards[key].autoZones, []);
  assert.ok(p.undo());
  assert.deepEqual(p.view().boards[key].autoZones, automatic);
  assert.ok(p.undo());
  assert.ok(!Object.hasOwn(p.dump().boards[key], 'autoZones'));
});

test('自动分区只允许 group/root/user 分图，id 必须 auto-正整数且不可折叠，坏档不修改状态', () => {
  const p = project(), key = 'group:205';
  const good = [{ id: 'auto-1', name: '自动', color: 'jade', members: [2], collapsed: false }];
  p.apply({ type: 'setAutoZones', board: key, zones: good });
  const saved = p.dump();
  const bad = [
    { type: 'setAutoZones', board: 'library', zones: good },
    { type: 'setAutoZones', board: 'user:205', zones: good },
    { type: 'setAutoZones', board: key, zones: [{ ...good[0], id: 'zone-1' }] },
    { type: 'setAutoZones', board: key, zones: [{ ...good[0], id: 'auto-0' }] },
    { type: 'setAutoZones', board: key, zones: [{ ...good[0], id: 'auto-x' }] },
    { type: 'setAutoZones', board: key, zones: [{ ...good[0], collapsed: true }] },
    { type: 'setAutoZones', board: key, zones: [{ ...good[0], members: [99] }] },
    { type: 'setAutoZones', board: key, zones: [{ ...good[0], members: [2, 2] }] },
    { type: 'setAutoZones', board: key, zones: [{ ...good[0], padding: 201 }] },
    { type: 'setAutoZones', board: key, zones: good, extra: true },
  ];
  for (const cmd of bad) {
    const canUndo = p.canUndo();
    assert.throws(() => p.apply(cmd));
    assert.deepEqual(p.dump(), saved);
    assert.equal(p.canUndo(), canUndo);
  }
  for (const boards of [
    { [key]: { positions: {}, zones: [], autoZones: null } },
    { [key]: { positions: {}, zones: [], autoZones: {} } },
    { [key]: { positions: {}, zones: [], autoZones: [{ ...good[0], id: 'auto-1' }, { ...good[0], id: 'auto-1' }] } },
    { [key]: { positions: {}, zones: [], autoZones: [{ ...good[0], id: 'auto-1', collapsed: true }] } },
  ]) {
    const file = { ...saved, boards };
    for (const fn of [p.inspect, p.load, p.restore]) {
      assert.throws(() => fn(file));
      assert.deepEqual(p.dump(), saved);
    }
  }
});
