import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, applyRelationEdits, EDGE_TYPES } from '../domain/project.mjs';
import { generations } from '../lenses/generation.mjs';

const pair = (a, b) => ({ a, b });
const edge = (a, b, t = '对照') => ({ a, b, t, quote: '', src: '' });
const edit = (before, edge) => ({ type: 'editComparison', before, edge });
const reset = (a, b) => ({ type: 'resetComparison', a, b });
const convert = (before, edge) => ({ type: 'convertRelation', before, edge });
const base = {
  revision: '对照测试', ids: [2], rules: { decisions: [], readings: [] },
  nodes: [2, 10, 11, 12].map(n => ({ n, name: `方${n}`, original: `原文${n}` })),
  edges: [edge(11, 10, '加味'), edge(10, 2, '方干')].map(e => ({ ...e, quote: `原文${e.b}`, src: '底本' })),
  comparisons: [{ ...edge(10, 2), tag: '异药' }],
};
const directed = v => applyRelationEdits(v.allEdges, v.relationEdits);

function roundTrip(p, source = base) {
  const raw = JSON.stringify(p.dump()), q = createProject(source), start = q.dump();
  const checked = q.inspect(JSON.parse(raw));
  assert.deepEqual(q.dump(), start);
  assert.ok(q.restore(checked.data));
  assert.deepEqual(q.view(), p.view());
  assert.ok(q.undo());
  assert.deepEqual(q.dump(), start);
  assert.ok(q.redo());
  q.load(q.dump());
  assert.equal(JSON.stringify(q.dump()), raw);
  assert.deepEqual(q.view(), p.view());
  assert.ok(!q.canUndo());
}

test('对照按数字排序，正反只记一次；不改底本、旧档、工作集、结构线、演化线或代次', () => {
  const input = structuredClone(base);
  input.comparisons.push({ ...edge(2, 10), tag: '异药' });
  const p = createProject(input), start = p.dump();
  const legacy = createProject({ ...base, comparisons: [] }).dump();
  assert.deepEqual(start, legacy);
  p.load(legacy);
  assert.equal(JSON.stringify(p.dump()), JSON.stringify(legacy));
  assert.ok(!EDGE_TYPES.includes('对照'));
  assert.equal(input.comparisons[0].a, 10);
  input.comparisons[0].tag = '外部改写';
  const initial = p.view();
  assert.deepEqual(initial.comparisons, [{ ...edge(2, 10), tag: '异药' }]);
  initial.comparisons[0].tag = '视图改写';
  assert.throws(() => p.apply(edit(null, edge(10, 2))), /已存在/);
  assert.throws(() => p.apply({ type: 'editRelation', before: null, edge: edge(2, 11) }));
  p.apply(edit(null, edge(11, 10)));
  p.apply(edit(null, edge(11, 2)));
  assert.throws(() => p.apply(edit(null, edge(2, 11))), /已存在/);
  const v = p.view();
  assert.equal(v.comparisons[0].tag, '异药');
  assert.deepEqual(v.comparisons.slice(1), [edge(10, 11), edge(2, 11)].map(e => ({ ...e, user: true, custom: true })));
  assert.deepEqual(v.allEdges, base.edges);
  assert.deepEqual(v.relationEdits, []);
  assert.deepEqual(v.edges, initial.edges);
  assert.deepEqual(p.dump().workspace, start.workspace);
  assert.deepEqual(generations(v.catalog, directed(v)), generations(initial.catalog, directed(initial)));
  roundTrip(p);
});

test('对照保留原对、位置和标签，改端点或隐藏后能从两端恢复，删除纯个人对照不留空字段', () => {
  const p = createProject(base), original = p.view().comparisons;
  p.apply({ type: 'pointOffset', kind: 'space', n: 10, x: 1, y: -3 });
  const start = p.dump(), user = { ...edge(12, 11), tag: '  互参  ', quote: '依据', src: '读书笔记' };
  p.apply(edit(pair(10, 2), user));
  user.tag = '外部改写';
  const v = p.view();
  assert.equal(v.comparisons[0].tag, '互参');
  assert.deepEqual(v.comparisonEdits[0].before, pair(2, 10));
  v.comparisonEdits[0].edge.src = '视图改写';
  assert.equal(p.view().comparisons[0].src, '读书笔记');
  p.apply(edit(pair(11, 12), edge(12, 2)));
  assert.deepEqual(p.view().comparisonEdits, [{ before: pair(2, 10), edge: { ...edge(2, 12), tag: '互参' } }]);
  assert.throws(() => p.apply(edit(null, edge(2, 10))), /已存在/);
  p.apply(reset(12, 2));
  assert.deepEqual(p.view().comparisons, original);
  assert.ok(p.undo());
  p.apply(edit(pair(12, 2), { ...edge(2, 12), tag: ' ' }));
  assert.ok(!Object.hasOwn(p.view().comparisons[0], 'tag'));
  p.apply(edit(pair(12, 2), null));
  assert.deepEqual(p.view().comparisons, []);
  assert.deepEqual(p.view().comparisonEdits, [{ before: pair(2, 10), edge: null }]);
  roundTrip(p);
  p.apply(edit(null, edge(10, 2)));
  assert.equal(p.view().comparisons.length, 1);
  p.apply(reset(10, 2));
  p.apply(edit(null, edge(11, 2)));
  p.apply(edit(pair(2, 11), null));
  assert.deepEqual(p.view().comparisons, original);
  assert.ok(!Object.hasOwn(p.dump(), 'comparisonEdits'));
  assert.deepEqual(p.dump().offsets, start.offsets);
  assert.deepEqual(p.dump().workspace, start.workspace);
});

test('对照命令、导入和底本拒绝坏数据，不调用访问器、不改变重做，逆序档案规范为无序对', () => {
  const p = createProject(base), start = p.dump();
  p.apply(edit(null, edge(11, 12))); p.undo();
  let reads = 0;
  const invalid = [edge(10, 10), edge('2', 10), edge(2, 999), edge(2, 11, '加味'),
    { ...edge(2, 11), user: true }, { ...edge(2, 11), quote: null }, { ...edge(2, 11), src: '字'.repeat(1025) },
    { ...edge(2, 11), tag: '字'.repeat(25) }, { ...edge(2, 11), tag: '甲\n乙' },
    { ...edge(2, 11), get t() { reads++; return '对照'; } }];
  const add = edge => ({ before: null, edge });
  for (const bad of invalid) {
    assert.throws(() => p.apply(edit(null, bad)));
    assert.throws(() => createProject({ ...base, comparisons: [bad] }));
  }
  for (const comparisonEdits of [null, {}, Array(2), [add(null)], ...invalid.map(e => [add(e)]),
    [add(edge(10, 2))], [add(edge(11, 2)), add(edge(2, 11))], [{ before: pair(2, 11), edge: null }],
    [{ before: pair(10, 2), edge: null }, { before: pair(2, 10), edge: null }]]) {
    for (const fn of [p.load, p.inspect, p.restore]) assert.throws(() => fn({ ...start, comparisonEdits }));
  }
  assert.equal(reads, 0);
  assert.deepEqual(p.dump(), start);
  assert.ok(p.redo());
  p.load({ ...start, comparisonEdits: [{ before: pair(10, 2), edge: edge(11, 2) }] });
  assert.deepEqual(p.dump().comparisonEdits, [{ before: pair(2, 10), edge: edge(2, 11) }]);
});

test('新建并对照只加入新方，空库和图外端点均可用，移出后不删对照，失败不占号', () => {
  const blank = { revision: '空库', ids: [], nodes: [], edges: [] };
  for (const source of [base, blank]) {
    const p = createProject(source);
    const a = source === base ? 11 : p.apply({ type: 'create', node: { name: '甲' } });
    const initial = p.dump();
    const link = { type: 'createLinked', node: { name: '乙', eye: '新眼' }, look: 'B', x: 1, y: -5,
      edge: { ...edge(0, a), tag: '  同法  ' } };
    for (const bad of [edge(0, 0), edge(a, a), edge(999, 0), { ...edge(a, 0), tag: '错\n误' }]) {
      assert.throws(() => p.apply({ ...link, edge: bad }));
    }
    const b = p.apply(link);
    assert.equal(b, source === base ? 10000 : 10001);
    assert.deepEqual(p.dump().workspace.ids, [...initial.workspace.ids, b]);
    assert.deepEqual(p.view().positions, { [`B-${b}`]: [1, -5] });
    assert.equal(p.view().nodes.at(-1).eye, '新眼');
    assert.deepEqual(p.view().comparisonEdits, [{ before: null, edge: { ...edge(a, b), tag: '同法' } }]);
    assert.deepEqual(p.view().relationEdits, []);
    assert.ok(p.undo());
    assert.deepEqual(p.dump(), initial);
    assert.ok(p.redo());
    const active = p.view().comparisons;
    p.apply({ type: 'removeMany', ids: source === base ? [b] : [a, b] });
    assert.deepEqual(p.view().comparisons, active);
    roundTrip(p, source);
  }
});

test('确认后改判一次撤销，保留两类个人标签，底本修改可恢复，不加入图外方', () => {
  const p = createProject(base), start = p.dump();
  p.apply(convert(pair(11, 10), { ...edge(11, 10), tag: '比读' }));
  const first = p.view();
  assert.deepEqual(first.relationEdits, [{ before: pair(11, 10), edge: null }]);
  assert.deepEqual(directed(first), [base.edges[1]]);
  assert.deepEqual(first.comparisonEdits, [{ before: null, edge: { ...edge(10, 11), tag: '比读' } }]);
  assert.equal(first.logs.length, 1);
  assert.ok(p.undo());
  assert.deepEqual(p.dump(), start);
  assert.ok(p.redo());
  roundTrip(p);
  p.apply(convert(pair(11, 10), edge(11, 10, '减味')));
  assert.equal(directed(p.view())[0].tag, '比读');
  assert.deepEqual(p.view().comparisonEdits, []);
  p.apply(convert(pair(11, 10), edge(12, 11)));
  assert.equal(p.view().comparisons.at(-1).tag, '比读');
  p.apply({ type: 'resetRelation', a: 11, b: 10 });
  assert.deepEqual(directed(p.view()), base.edges);
  p.apply(convert(pair(10, 2), edge(12, 10, '合方')));
  assert.deepEqual(p.view().comparisonEdits.at(-1), { before: pair(2, 10), edge: null });
  assert.equal(directed(p.view()).at(-1).tag, '异药');
  assert.deepEqual(p.dump().workspace, start.workspace);
  p.apply(reset(2, 10));
  assert.equal(p.view().comparisons.length, 2);
  roundTrip(p);
});

test('改判冲突、回环、无效原对、伪造命令都不能删掉原线或破坏历史', () => {
  const p = createProject(base);
  p.apply(edit(null, edge(2, 11)));
  const saved = p.dump();
  p.apply(edit(null, edge(12, 10))); p.undo();
  assert.throws(() => p.apply(convert(pair(11, 2), edge(2, 11, '加味'))), /回环/);
  assert.throws(() => p.apply(convert(pair(10, 2), edge(2, 10))), /已存在/);
  assert.throws(() => p.apply(convert(pair(2, 10), edge(10, 2, '衍化'))), /已存在/);
  let reads = 0;
  for (const bad of [convert(null, edge(2, 12)), convert(pair(10, 2), null),
    convert(pair(2, 10), edge(2, 12)), convert(pair(11, 10), edge(12, 2, '加味')),
    convert(pair(11, 10), { ...edge(11, 12), get t() { reads++; return '对照'; } }),
    convert(pair(10, 2), edge(12, 2, '错判')), convert(pair(10, 2), edge(2, 2))]) {
    assert.throws(() => p.apply(bad));
  }
  assert.equal(reads, 0);
  assert.deepEqual(p.dump(), saved);
  assert.ok(p.redo());
  assert.equal(p.view().comparisons.length, 3);
});
