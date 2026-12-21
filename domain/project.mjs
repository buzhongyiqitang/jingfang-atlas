import { createWorkspace, migrateBackup, EDGE_TYPES } from './workspace.mjs';
import { effectiveEdges } from '../audit/core/relations.mjs';
import { keyOf } from '../lenses/generation.mjs';
export { EDGE_TYPES };

const SCHEMA = 3;
const MAX_HISTORY = 100;
const MAX_HISTORY_CHARS = 24_000_000;
const MAX_LOGS = 100;
const CORE_FIELDS = ['schema', 'revision', 'workspace', 'zones', 'reviewed', 'notes', 'logs'];
const SHEET_FIELDS = ['name', 'aliases', 'comp', 'original', 'root', 'analysis', 'pattern', 'force', 'method', 'eye'];
const EDGE_FIELDS = ['a', 'b', 't', 'quote', 'src'];
const PERSONAL_FIELDS = [...EDGE_FIELDS, 'tag'];
const COLORS = ['jade', 'red', 'blue', 'gold', 'ink'];
const ZONE_FIELDS = ['id', 'name', 'color', 'members', 'collapsed'];
const LABELS = {
  include: '加入方剂', includeMany: '批量加入方剂', create: '新建方剂', update: '校订方剂',
  remove: '移出方剂', link: '添加关系', unlink: '移除关系', move: '移动方剂', reset: '重置布局',
  place: '新建并定位方剂', includeAt: '加入并定位方剂', quickLink: '从详情建立关系',
  restoreLink: '恢复内置关系', moveMany: '批量移动方剂', removeMany: '批量移出方剂',
  zoneCreate: '新建分区', zoneUpdate: '编辑分区', zoneAssign: '调整分区归属', zoneRemove: '解散分区',
  setAutoZones: '调整自动分区',
  review: '更新复核记录', note: '编辑笔记', editSheet: '编辑方笺',
  setGroups: '整理方群', pointOffset: '调整方剂位置', labelPin: '调整方名位置',
  editRelation: '编辑关系', resetRelation: '恢复关系', createLinked: '新建方剂并关联',
  editComparison: '编辑对照', resetComparison: '恢复对照', convertRelation: '改判关系',
};
const copy = value => JSON.parse(JSON.stringify(value));

function check(ok, message) {
  if (!ok) throw Error(message);
}

// 与旧引擎相同，验证前不展开对象或序列化，避免读取访问器和 toJSON。
function fields(obj, label, allowed, required = allowed, max = allowed?.length) {
  check(obj && typeof obj === 'object' && Object.getPrototypeOf(obj) === Object.prototype,
    `${label}须为普通对象`);
  const keys = Reflect.ownKeys(obj);
  check(keys.length <= max, `${label}字段过多`);
  for (const key of keys) {
    const prop = Object.getOwnPropertyDescriptor(obj, key);
    check(typeof key === 'string' && prop.enumerable && 'value' in prop && (!allowed || allowed.includes(key)),
      `${label}包含无效字段`);
  }
  check(required.every(k => Object.hasOwn(obj, k)), `${label}缺少字段`);
  return keys;
}

function list(arr, label, max) {
  check(Array.isArray(arr) && Object.getPrototypeOf(arr) === Array.prototype && arr.length <= max &&
    Reflect.ownKeys(arr).length === arr.length + 1, `${label}应为数组且不超过 ${max} 项`);
  for (let i = 0; i < arr.length; i++) {
    const prop = Object.getOwnPropertyDescriptor(arr, i);
    check(prop?.enumerable && 'value' in prop, `${label}数组格式不正确`);
  }
}

function text(value, label, max, required = true) {
  check(typeof value === 'string' && value.length <= max && (!required || value.trim()),
    `${label}应为${required ? '非空' : ''}文本且不超过 ${max} 字符`);
}

function idsIn(ids, scope, label) {
  list(ids, label, scope.size);
  check(new Set(ids).size === ids.length && ids.every(n => scope.has(n)), `${label}包含重复或无效的方剂编号`);
}

function singleLine(value, label, max, required = true) {
  text(value, label, max, required);
  check(!/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(value), `${label}须为单行文本`);
  return value.trim();
}

function groupSettings(value, catalog) {
  if (value === null) return null;
  fields(value, '方群目录', ['entries', 'order']);
  const { entries, order } = value;
  list(entries, '方群记录', catalog.size + 1000);
  list(order, '方群顺序', catalog.size + 1000);
  if (!entries.length && !order.length) return null;
  const known = new Set();
  function groupId(id) {
    const match = typeof id === 'string' && /^(root|group):([1-9]\d{0,15})$/.exec(id);
    check(match && Number.isSafeInteger(Number(match[2])), '方群编号无效');
    // 自动入口可能因改线消失，原方号仍须在库中。
    if (match[1] === 'root') check(catalog.has(Number(match[2])), '方群起点不存在');
    return match[1];
  }
  let members = 0, custom = 0;
  const snapshots = entries.map(entry => {
    fields(entry, '方群', ['id', 'label', 'ids', 'deleted']);
    const { id, ids, deleted } = entry;
    if (groupId(id) === 'group') check(++custom <= 1000, '自建方群不能超过 1000 个');
    check(!known.has(id), '方群编号重复');
    known.add(id);
    const label = singleLine(entry.label, '方群名', 128);
    check(typeof deleted === 'boolean', '方群删除状态无效');
    idsIn(ids, catalog, '方群成员');
    check(ids.length, '方群至少须有一首方剂');
    members += ids.length;
    check(members <= 200000, '方群成员合计不能超过 20 万项');
    return { id, label, ids: [...ids], deleted };
  });
  for (const id of order) {
    check(groupId(id) === 'root' || known.has(id), '方群顺序引用了未知方群');
  }
  check(new Set(order).size === order.length, '方群顺序有重复编号');
  return { entries: snapshots, order: [...order] };
}

function checkZones(zones, scope) {
  list(zones, '分区', 1000);
  const known = new Set(), assigned = new Set();
  for (const zone of zones) {
    fields(zone, '分区', [...ZONE_FIELDS, 'padding'], ZONE_FIELDS);
    const { id, name, color, members, collapsed } = zone;
    check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id) && !known.has(id), '分区编号无效或重复');
    known.add(id);
    text(name, '分区名', 64);
    check(COLORS.includes(color), '分区颜色无效');
    check(typeof collapsed === 'boolean', '分区折叠状态无效');
    if (Object.hasOwn(zone, 'padding')) {
      check(Number.isInteger(zone.padding) && zone.padding >= 0 && zone.padding <= 200, '分区外扩量须为 0 到 200 的整数');
    }
    idsIn(members, scope, '分区成员');
    for (const n of members) {
      check(!assigned.has(n), `方剂 ${n} 不能同时属于多个分区`);
      assigned.add(n);
    }
  }
}

// 目录中的 group:N 是自建记录；策划群与自然分支的 N 始终是原方号。
function userBoards(settings) {
  return new Set(settings?.entries.filter(g => g.id.startsWith('group:')).map(g => `user:${g.id.slice(6)}`));
}

function checkBoardId(key, catalog, users) {
  if (key === 'library' || users.has(key)) return;
  const match = typeof key === 'string' && /^(?:group|root):([1-9]\d{0,15})$/.exec(key);
  check(match && catalog.has(Number(match[1])), '分图编号无效或方群不存在');
}

function checkAutoBoardId(key, catalog, users) {
  check(typeof key === 'string' && /^(?:group|root|user):[1-9]\d{0,15}$/.test(key),
    '自动分区仅支持 group、root 或 user 分图');
  checkBoardId(key, catalog, users);
}

function checkCoordinate(xy, label) {
  list(xy, label, 2);
  check(xy.length === 2 && xy.every(v => Number.isFinite(v) && Math.abs(v) <= 1_000_000),
    `${label}应为两个绝对值不超过一百万的有限数字`);
}

function checkCoordinates(values, catalog, label) {
  for (const key of fields(values, label, null, [], catalog.size * 2)) {
    const match = /^[AB]-([1-9]\d{0,15})$/.exec(key);
    check(match && catalog.has(Number(match[1])), `${label}所属视图或方剂无效`);
    checkCoordinate(values[key], label);
  }
}

function checkedLabelPins(layout, catalog) {
  if (!Object.hasOwn(layout, 'labelPins')) return layout;
  checkCoordinates(layout.labelPins, catalog, '方名偏移');
  if (Object.keys(layout.labelPins).length) return layout;
  const cleaned = { ...layout };
  delete cleaned.labelPins;
  return cleaned;
}

function editLabelPin(layout, cmd, catalog) {
  fields(cmd, '调整方名位置', ['type', 'look', 'n', 'offset']);
  const { look, n, offset } = cmd;
  check(look === 'A' || look === 'B', '方名视图无效');
  check(catalog.has(n), '方名所属方剂编号无效');
  if (offset !== null) checkCoordinate(offset, '方名偏移');
  setEntry(layout, 'labelPins', `${look}-${n}`, offset === null ? null : [...offset]);
}

function checkBoard(layout, catalog) {
  fields(layout, '分图', ['positions', 'zones', 'autoZones', 'labelPins'], ['positions', 'zones']);
  checkZones(layout.zones, catalog);
  if (Object.hasOwn(layout, 'autoZones')) checkAutoZones(layout.autoZones, catalog);
  checkCoordinates(layout.positions, catalog, '分图坐标');
  return checkedLabelPins(layout, catalog);
}

function checkAutoZones(zones, catalog) {
  checkZones(zones, catalog);
  check(new Set(zones.map(zone => zone.id)).size === zones.length, '自动分区编号重复');
  for (const zone of zones) {
    const match = /^auto-([1-9]\d{0,15})$/.exec(zone.id);
    check(match && Number.isSafeInteger(Number(match[1])), '自动分区编号无效');
    check(zone.collapsed === false, '自动分区不能折叠');
  }
}

function setBoards(next, boards) {
  let count = 0;
  let hasBoard = false;
  for (const [key, { positions, zones, autoZones, labelPins }] of Object.entries(boards)) {
    const size = Object.keys(positions).length + zones.length + (labelPins ? Object.keys(labelPins).length : 0);
    const hasAutoZones = Object.hasOwn(boards[key], 'autoZones');
    if (!size && !hasAutoZones) delete boards[key];
    else hasBoard = true;
    count += size + zones.reduce((sum, z) => sum + z.members.length, 0) +
      (autoZones === undefined ? 0 : autoZones.length + autoZones.reduce((sum, z) => sum + z.members.length, 0));
  }
  check(count <= 200000, '分图坐标、方名偏移、分区及成员合计不能超过 20 万项');
  if (hasBoard) next.boards = boards;
  else delete next.boards;
}

function checkLevel(level) {
  check(Number.isInteger(level) && level >= 0 && level <= 11, '层级编号须为 0 到 11 的整数');
}

function checkOffsets(offsets, catalog) {
  for (const kind of fields(offsets, '位置偏移', ['flat', 'space'])) {
    const values = offsets[kind];
    for (const key of fields(values, '位置偏移', null, [], catalog.size)) {
      check(String(Number(key)) === key && catalog.has(Number(key)), '位置偏移方剂编号无效');
      const pair = values[key];
      list(pair, '位置偏移', 2);
      check(pair.length === 2 && pair.every(x => Number.isFinite(x) && Math.abs(x) <= 100000),
        '位置偏移应为两个绝对值不超过 10 万的有限数字');
    }
  }
}

function pointOffset(next, cmd, ws) {
  fields(cmd, '调整位置', ['type', 'kind', 'n', 'x', 'y']);
  const { kind, n, x, y } = cmd;
  check(kind === 'flat' || kind === 'space', '位置偏移视图无效');
  check(ws.source(n), '位置偏移方剂编号无效');
  const offsets = { flat: {}, space: {}, ...next.offsets };
  const values = offsets[kind] = { ...offsets[kind] };
  if (x === 0 && y === 0) delete values[n];
  else values[n] = [x, y];
  if (Object.keys(offsets.flat).length || Object.keys(offsets.space).length) next.offsets = offsets;
  else delete next.offsets;
}

function checkExtras(data, catalog) {
  const { workspace, zones, reviewed, logs } = data;
  checkZones(zones, new Set(workspace.ids));
  idsIn(reviewed, catalog, '复核记录');
  if (Object.hasOwn(data, 'offsets')) checkOffsets(data.offsets, catalog);
  for (const [field, label] of [['notes', '笔记'], ['eyes', '方眼'], ['levels', '层级']]) {
    if (!Object.hasOwn(data, field)) continue;
    const values = data[field];
    let chars = 0;
    for (const key of fields(values, label, null, [], catalog.size)) {
      check(String(Number(key)) === key && catalog.has(Number(key)), `${label}方剂编号无效`);
      if (field === 'levels') checkLevel(values[key]);
      else {
        text(values[key], label, 20000, false);
        chars += values[key].length;
      }
    }
    check(chars <= 1_000_000, `工程${label}总长度不能超过 100 万字符`);
  }
  list(logs, '操作记录', MAX_LOGS);
  for (const log of logs) {
    fields(log, '操作记录', ['time', 'label']);
    text(log.time, '操作时间', 64);
    text(log.label, '操作说明', 512);
  }
}

// 旧工程不写入空扩展字段；空字符串能覆盖底本方眼，只有 null 表示移除覆盖。
function setEntry(next, field, n, value) {
  const entries = { ...next[field] };
  if (value === null) delete entries[n];
  else entries[n] = value;
  if (field === 'notes' || Object.keys(entries).length) next[field] = entries;
  else delete next[field];
}

function editSheet(next, draft, cmd) {
  const required = ['type', 'n', 'patch', 'note', 'level'];
  fields(cmd, '方笺', [...required, 'where'], required);
  const { patch, note, level, where } = cmd;
  fields(patch, '方笺修改', SHEET_FIELDS, cmd.n === null ? ['name'] : []);
  text(note, '笔记', 20000, false);
  if (level !== null) checkLevel(level);
  const { eye, ...node } = patch;
  let n = cmd.n;
  if (n === null) {
    n = draft.apply({ type: 'create', node });
    if (where !== undefined) {
      fields(where, '新方位置', ['look', 'x', 'y']);
      draft.apply({ type: 'move', n, ...where });
    }
  } else {
    check(where === undefined && draft.source(n), '方剂编号无效或指定了非新建方的位置');
    if (Object.keys(node).length) draft.apply({ type: 'update', n, patch: node });
  }
  if (Object.hasOwn(patch, 'eye')) {
    text(eye, '方眼', 20000, false);
    setEntry(next, 'eyes', n, eye === (draft.source(n).eye ?? '') ? null : eye);
  }
  setEntry(next, 'levels', n, level);
  setEntry(next, 'notes', n, note || null);
  return n;
}

const samePair = (x, y) => x && y && x.a === y.a && x.b === y.b;

function checkPair(pair, ids, full = false, comparison = false) {
  if (full) fields(pair, '关系', PERSONAL_FIELDS, EDGE_FIELDS);
  else fields(pair, '关系', ['a', 'b']);
  check(ids.has(pair.a) && ids.has(pair.b), '关系两端的方剂编号无效');
  check(pair.a !== pair.b, '不能将方剂连向自身');
  if (full) {
    check(comparison ? pair.t === '对照' : EDGE_TYPES.includes(pair.t), '请选择有效的关系类型');
    text(pair.quote, '关系依据', 20000, false);
    text(pair.src, '关系出处', 1024, false);
    if (Object.hasOwn(pair, 'tag')) singleLine(pair.tag, '关系标签', 24, false);
  }
  // 无向对只在输入边界排序，底本、命令及读档使用同一键，绝不反转有向关系。
  return comparison && pair.a > pair.b ? { ...pair, a: pair.b, b: pair.a } : pair;
}

function baseComparisons(rows, ids) {
  list(rows, '底本对照', 10000);
  const pairs = new Map();
  for (const row of rows) {
    const edge = checkPair(row, ids, true, true);
    const key = keyOf(edge), prior = pairs.get(key);
    check(!prior || (prior.quote === edge.quote && prior.src === edge.src && prior.tag === edge.tag),
      `底本对照 ${edge.a}、${edge.b} 的内容冲突`);
    if (!prior) pairs.set(key, { ...edge });
  }
  return [...pairs.values()];
}

function personalEdge(edge, original) {
  const proof = { ...edge, user: true, custom: true };
  // 只校订依据不改变并证类型。改判后旧证留作对照，但不能再决定线型或被移给别的方。
  const proofs = original ? (original.proofs?.length ? original.proofs : [original]) : [];
  const types = original?.t === edge.t && original.types ? [...original.types] : [edge.t];
  return { ...proof, types, proofs: [proof, ...proofs], partial: edge.t !== '方干' && edge.t.endsWith('方干') };
}

// before 固定指向校订后的原对；保留原对的键供重置，避免两条改线争用同一个键。
export function applyRelationEdits(effective, relationEdits = []) {
  return mergeEdits(effective, relationEdits, false);
}

function mergeEdits(effective, edits, comparison) {
  if (!edits.length) return [...effective];
  const original = new Map(effective.map(e => [keyOf(e), e]));
  const result = new Map(original), changed = new Set();
  for (const { before, edge } of edits) {
    if (before) {
      const key = keyOf(before);
      check(original.has(key) && !changed.has(key), '待编辑的原关系不存在或已被修改');
      changed.add(key);
      if (!samePair(before, edge)) result.delete(key);
    }
    if (!edge) continue;
    const key = keyOf(edge);
    check(samePair(before, edge) || (!original.has(key) && !result.has(key)),
      comparison ? `对照 ${edge.a}、${edge.b} 已存在或已改到另一对方剂，请先恢复原对照` :
        `相同方向的关系 ${edge.a}→${edge.b} 已存在或已改到另一对方剂，请先恢复原关系`);
    result.set(key, comparison ? { ...edge, user: true, custom: true } : personalEdge(edge, original.get(key)));
  }
  return [...result.values()];
}

function checkEdits(edits, ids, comparison) {
  list(edits, '关系修改', 10000);
  let chars = 0;
  return edits.map(item => {
    fields(item, '关系修改', ['before', 'edge']);
    const before = item.before === null ? null : checkPair(item.before, ids, false, comparison);
    const edge = item.edge === null ? null : checkPair(item.edge, ids, true, comparison);
    check(before !== null || edge !== null, '请指定要编辑的关系');
    if (edge !== null) {
      chars += edge.quote.length + edge.src.length;
      check(chars <= 2_000_000, '个人关系依据与出处合计不能超过 200 万字符');
    }
    return comparison ? { before, edge } : item;
  });
}

function checkComparisons(edits, ids, comparisons) {
  const normalized = checkEdits(edits, ids, true);
  mergeEdits(comparisons, normalized, true);
  return normalized;
}

function checkRelations(edits, ids, draft, base, removing = false) {
  checkEdits(edits, ids, false);
  if (!edits.length) return edits;
  const effective = effectiveEdges(draft.view().catalog, draft.allEdges(), base);
  if (removing) {
    // 旧工作区移出节点时会删去相连的旧人工线；保留已校订的个人内容，取消失效的隐藏标记。
    const keys = new Set(effective.map(keyOf));
    edits = edits.map(({ before, edge }) => ({ before: before && keys.has(keyOf(before)) ? before : null, edge }))
      .filter(e => e.before || e.edge);
  }
  const edges = applyRelationEdits(effective, edits);
  // 连同未入图的方剂和校订新增线一起核对，不能仅检查当前分区。
  const outgoing = new Map(), incoming = new Map();
  for (const n of ids) { outgoing.set(n, []); incoming.set(n, 0); }
  for (const { a, b } of edges) {
    outgoing.get(a).push(b);
    incoming.set(b, incoming.get(b) + 1);
  }
  const queue = [...ids].filter(n => !incoming.get(n));
  for (const a of queue) for (const b of outgoing.get(a)) {
    incoming.set(b, incoming.get(b) - 1);
    if (!incoming.get(b)) queue.push(b);
  }
  check(queue.length === ids.size, '该关系会形成回环，请检查上下游方向');
  return edits;
}

function editRelation(next, cmd, ids) {
  const comparison = cmd.type === 'editComparison' || cmd.type === 'resetComparison';
  const field = comparison ? 'comparisonEdits' : 'relationEdits';
  const edits = [...(next[field] || [])];
  if (cmd.type === 'resetRelation' || cmd.type === 'resetComparison') {
    fields(cmd, '恢复关系', ['type', 'a', 'b']);
    const pair = checkPair({ a: cmd.a, b: cmd.b }, ids, false, comparison);
    const i = edits.findIndex(e => samePair(e.before, pair) || samePair(e.edge, pair));
    check(i >= 0, '该关系没有可恢复的修改');
    edits.splice(i, 1);
  } else {
    fields(cmd, '编辑关系', ['type', 'before', 'edge']);
    const before = cmd.before === null ? null : checkPair(cmd.before, ids, false, comparison);
    const edge = cmd.edge === null ? null : checkPair(cmd.edge, ids, true, comparison);
    check(before !== null || edge !== null, '请指定要编辑的关系');
    // 连续改向仍只存一笔。已隐藏的原对再次手填时，沿用原对而不是建立同向副本。
    const i = edits.findIndex(e => before ? samePair(e.edge, before) : !e.edge && samePair(e.before, edge));
    const original = i < 0 ? before : edits[i].before;
    if (!original && !edge) edits.splice(i, 1);
    else {
      const saved = edge && { ...edge };
      if (saved) {
        const tag = Object.hasOwn(saved, 'tag') ? saved.tag.trim() : edits[i]?.edge?.tag;
        if (tag) saved.tag = tag;
        else delete saved.tag;
      }
      edits[i < 0 ? edits.length : i] = { before: original && { ...original }, edge: saved };
    }
  }
  if (edits.length) next[field] = edits;
  else delete next[field];
}

function restrictZones(zones, ids) {
  const visible = new Set(ids);
  return zones.map(z => ({ ...z, members: z.members.filter(n => visible.has(n)) }));
}

function linkFromDetail(draft, ids, cmd) {
  const restore = cmd.type === 'restoreLink';
  if (restore) {
    fields(cmd, '恢复内置关系', ['type', 'a', 'b', 'look', 'x', 'y']);
  } else {
    const required = ['type', 'edge', 'look', 'x', 'y'];
    fields(cmd, '详情连线', [...required, 'node'], required);
    fields(cmd.edge, '关系', EDGE_FIELDS);
  }
  const edge = restore ? cmd : cmd.edge;
  const { node, look, x, y } = cmd;
  const ends = [edge.a, edge.b];
  const placeholders = ends.filter(n => n === 0).length;
  check(placeholders === (node === undefined ? 0 : 1), '新建方须且仅须将关系一端的编号设为 0');
  const missing = ends.filter(n => n !== 0 && !ids.includes(n));
  if (missing.length) draft.apply({ type: 'includeMany', ids: missing });
  // 从库外详情发起时两端都可能尚未入图，只给新建方或最后选入的一端指定位置。
  const added = placeholders ? draft.apply({ type: 'create', node }) : missing.at(-1);
  if (added !== undefined) draft.apply({ type: 'move', n: added, look, x, y });
  const a = edge.a === 0 ? added : edge.a;
  const b = edge.b === 0 ? added : edge.b;
  if (restore) {
    const data = draft.dump();
    const index = data.removed.indexOf(`${a}-${b}`);
    check(index >= 0, '没有已移除的对应内置关系');
    data.removed.splice(index, 1);
    draft.restore(data);
  } else {
    draft.apply({ type: 'link', edge: { ...edge, a, b } });
  }
  return added;
}

function assign(zones, id, ids) {
  check(id === null || zones.some(z => z.id === id), '分区不存在');
  const selected = new Set(ids);
  return zones.map(z => ({
    ...z, members: z.id === id ? [...new Set([...z.members, ...ids])] : z.members.filter(n => !selected.has(n)),
  }));
}

function editZones(next, cmd, scope) {
  const { type, ids, name, color, id, patch } = cmd;
  const has = key => next.zones.some(z => z.id === key);
  if (type === 'zoneCreate') {
    const required = ['type', 'name', 'color', 'ids'];
    fields(cmd, '新建分区', [...required, 'padding'], required);
    idsIn(ids, scope, '分区成员');
    let i = next.zones.length + 1;
    while (has(`zone-${i}`)) i++;
    const key = `zone-${i}`;
    const empty = { id: key, name, color, members: [], collapsed: false };
    if (Object.hasOwn(cmd, 'padding')) empty.padding = cmd.padding;
    next.zones = assign([...next.zones, empty], key, ids);
    return key;
  }
  if (type === 'zoneAssign') {
    fields(cmd, '调整分区', ['type', 'id', 'ids']);
    idsIn(ids, scope, '分区成员');
    next.zones = assign(next.zones, id, ids);
    return;
  }
  check(has(id), '分区不存在');
  if (type === 'zoneRemove') {
    fields(cmd, '解散分区', ['type', 'id']);
    next.zones = next.zones.filter(z => z.id !== id);
  } else {
    fields(cmd, '修改分区', ['type', 'id', 'patch']);
    fields(patch, '分区修改', ['name', 'color', 'collapsed', 'members', 'padding'], []);
    const changes = { ...patch };
    if (Object.hasOwn(patch, 'members')) {
      idsIn(patch.members, scope, '分区成员');
      changes.members = [...patch.members];
      next.zones = assign(next.zones, null, changes.members);
    }
    next.zones = next.zones.map(z => z.id === id ? { ...z, ...changes } : z);
  }
}

function editBatch(next, cmd, allowEmpty) {
  const { workspace } = next;
  const scope = new Set(workspace.ids);
  const positions = { ...workspace.positions };
  if (cmd.type === 'removeMany') {
    fields(cmd, '批量移出', ['type', 'ids']);
    idsIn(cmd.ids, scope, '移出方剂');
    check(allowEmpty || cmd.ids.length < scope.size, '图中至少要保留一个方剂');
    const removed = new Set(cmd.ids);
    for (const n of removed) {
      delete positions[`A-${n}`];
      delete positions[`B-${n}`];
    }
    const ids = workspace.ids.filter(n => !removed.has(n));
    const edges = workspace.edges.filter(e => !removed.has(e.a) && !removed.has(e.b));
    next.workspace = { ...workspace, ids, edges, positions };
    next.zones = restrictZones(next.zones, ids);
    return;
  }
  moveMany(next, cmd, scope, positions);
  next.workspace = { ...workspace, positions };
}

function moveMany(next, cmd, scope, positions) {
  fields(cmd, '批量移动', ['type', 'look', 'coords', 'drop'], ['type', 'look', 'coords']);
  const { look, coords, drop } = cmd;
  check(look === 'A' || look === 'B', '坐标视图无效');
  const keys = fields(coords, '移动坐标', null, [], scope.size);
  for (const key of keys) {
    check(String(Number(key)) === key && scope.has(Number(key)), '移动方剂编号无效');
    positions[`${look}-${key}`] = coords[key];
  }
  if (drop !== undefined) {
    fields(drop, '移动归属', ['ids', 'zoneId']);
    idsIn(drop.ids, new Set(keys.map(Number)), '移动归属');
    next.zones = assign(next.zones, drop.zoneId, drop.ids);
  }
}

function editBoard(next, { board, ...cmd }, catalog) {
  checkBoardId(board, catalog, userBoards(next.groupSettings));
  const current = next.boards?.[board];
  const layout = current ? { ...current, positions: { ...current.positions } } : { positions: {}, zones: [] };
  const { type, look, n } = cmd;
  let result;
  switch (type) {
    case 'labelPin':
      editLabelPin(layout, cmd, catalog);
      break;
    case 'setAutoZones': {
      checkAutoBoardId(board, catalog, userBoards(next.groupSettings));
      fields(cmd, '自动分区', ['type', 'zones']);
      if (cmd.zones === null) delete layout.autoZones;
      else {
        checkAutoZones(cmd.zones, catalog);
        layout.autoZones = copy(cmd.zones);
      }
      break;
    }
    case 'move':
      fields(cmd, '移动方剂', ['type', 'look', 'n', 'x', 'y']);
      check(catalog.has(n), '移动方剂编号无效');
      moveMany(layout, { type: 'moveMany', look, coords: { [n]: [cmd.x, cmd.y] } }, catalog, layout.positions);
      break;
    case 'moveMany':
      moveMany(layout, cmd, catalog, layout.positions);
      break;
    case 'reset':
      fields(cmd, '重置分图布局', ['type', 'look']);
      check(look === 'A' || look === 'B', '坐标视图无效');
      for (const key of Object.keys(layout.positions)) if (key[0] === look) delete layout.positions[key];
      break;
    case 'zoneCreate': case 'zoneUpdate': case 'zoneRemove': case 'zoneAssign':
      result = editZones(layout, cmd, catalog);
      break;
    default: throw Error('分图仅可修改布局和分区');
  }
  setBoards(next, { ...next.boards, [board]: copy(checkBoard(layout, catalog)) });
  return result;
}

// 旧工作区强制至少有一方。空库只在旧引擎内部保留 1 号，个人方仍从 10000 开始。
// 所有对外查询和文件都排除内部编号，读档或命令也不能借它建立引用。
function emptyWorkspace(base) {
  const slot = 1;
  check(!base.ids.length && !base.edges.length, '空白库不能含初始方剂或关系');
  const inner = createWorkspace({ ...base, nodes: [{ n: slot, name: '' }], ids: [slot] });
  const keys = Object.keys(inner.dump());
  function dump() {
    const data = inner.dump();
    check(data.ids.shift() === slot && !Object.hasOwn(data.patches, slot) &&
      !data.positions[`A-${slot}`] && !data.positions[`B-${slot}`] &&
      !data.edges.some(e => e.a === slot || e.b === slot), '空白库引用了无效方号');
    return data;
  }
  return {
    dump, allEdges: inner.allEdges, source: n => n === slot ? undefined : inner.source(n),
    view() {
      const v = inner.view();
      v.nodes.shift();
      v.catalog.shift();
      return v;
    },
    restore(data) {
      fields(data, '工作区备份', keys);
      list(data.ids, '工作集', 1000);
      inner.restore({ ...data, ids: [slot, ...data.ids] });
      dump();
    },
    apply(cmd) {
      check(cmd.n !== slot, '方剂编号不存在');
      const result = inner.apply(cmd);
      if (cmd.type === 'includeMany') check(!cmd.ids.includes(slot), '待加入的方剂编号不存在');
      return result;
    },
  };
}

export function createProject(inputBase, initialZones = []) {
  // 后续事务、旧版预检和历史还原必须使用创建工程时的同一份底本。
  const descriptor = Object.getOwnPropertyDescriptor(inputBase, 'comparisons');
  check(!descriptor || (descriptor.enumerable && 'value' in descriptor), '底本对照格式无效');
  const { comparisons: rows, ...source } = inputBase;
  const base = copy(source);
  const catalogIds = base.nodes.map(node => node.n);
  const comparisons = baseComparisons(descriptor ? rows : [], new Set(catalogIds));
  const catalogOf = workspace => new Set([...catalogIds, ...workspace.created.map(node => node.n)]);
  const blank = !catalogIds.length;
  const workspaceEngine = blank ? emptyWorkspace : createWorkspace;
  let ws = workspaceEngine(base);
  checkZones(initialZones, new Set(catalogIds));
  const seeds = copy(initialZones);
  const wrap = workspace => ({
    schema: SCHEMA, revision: base.revision, workspace,
    zones: restrictZones(seeds, workspace.ids), reviewed: [], notes: {}, logs: [],
  });
  let state = wrap(ws.dump());
  let serialized = JSON.stringify(state);
  const before = [], after = [];

  function engine(workspace) {
    const draft = workspaceEngine(base);
    draft.restore(workspace);
    return draft;
  }

  function checked(data) {
    fields(data, '工程', [...CORE_FIELDS, 'eyes', 'levels', 'relationEdits', 'comparisonEdits', 'groupSettings', 'offsets', 'labelPins', 'boards'], CORE_FIELDS);
    check(data.schema === SCHEMA, '工程格式不匹配，早期备份须先预检');
    check(data.revision === base.revision, '工程底本版本不匹配');
    const draft = engine(data.workspace);
    const ids = catalogOf(data.workspace);
    checkExtras(data, ids);
    data = checkedLabelPins(data, ids);
    if (Object.hasOwn(data, 'relationEdits')) checkRelations(data.relationEdits, ids, draft, base);
    if (Object.hasOwn(data, 'comparisonEdits')) {
      const edits = checkComparisons(data.comparisonEdits, ids, comparisons);
      data = { ...data };
      if (edits.length) data.comparisonEdits = edits;
      else delete data.comparisonEdits;
    }
    if (Object.hasOwn(data, 'groupSettings')) {
      const settings = groupSettings(data.groupSettings, ids);
      data = { ...data };
      if (settings) data.groupSettings = settings;
      else delete data.groupSettings;
    }
    if (Object.hasOwn(data, 'boards')) {
      const users = userBoards(data.groupSettings);
      const boards = {};
      for (const key of fields(data.boards, '分图目录', null, [], ids.size * 2 + users.size + 1)) {
        checkBoardId(key, ids, users);
        boards[key] = checkBoard(data.boards[key], ids);
      }
      data = { ...data };
      setBoards(data, boards);
    }
    return { draft, data: copy(data) };
  }

  function inspect(input) {
    const schema = Object.getOwnPropertyDescriptor(input ?? {}, 'schema')?.value;
    if (schema === SCHEMA) return { data: checked(input).data, changes: [], legacy: '' };
    const { data, changes } = migrateBackup(base, input);
    const legacy = schema === 1 ? 'V0.1' : input.revision === base.revision ? 'V0.2.1' : 'V0.2';
    return { data: wrap(data), changes, legacy };
  }

  function load(input) {
    const { draft, data } = checked(input);
    state = data;
    serialized = JSON.stringify(data);
    ws = draft;
    before.length = after.length = 0;
  }

  function commit(next, draft, label) {
    let json = JSON.stringify(next);
    if (json === serialized) return false;
    if (label !== undefined) {
      next.logs = [...state.logs.slice(1 - MAX_LOGS), { time: new Date().toISOString(), label }];
      json = JSON.stringify(next);
    }
    before.push(serialized);
    let total = before.reduce((sum, item) => sum + item.length, 0);
    while (before.length > MAX_HISTORY || total > MAX_HISTORY_CHARS) total -= before.shift().length;
    after.length = 0;
    state = next;
    serialized = json;
    ws = draft;
    return true;
  }

  function restore(input) {
    const { draft, data } = checked(input);
    return commit(data, draft);
  }

  function travel(from, to) {
    if (!from.length) return false;
    const next = JSON.parse(from.at(-1));
    const draft = engine(next.workspace);
    to.push(serialized);
    serialized = from.pop();
    state = next;
    ws = draft;
    return true;
  }

  function apply(cmd, label) {
    fields(cmd, '操作', null, ['type'], 6);
    const { type } = cmd;
    check(typeof type === 'string' && Object.hasOwn(LABELS, type), '未知的工程操作');
    if (label !== undefined) text(label, '操作说明', 512);
    const next = { ...state };
    let draft = ws, result;
    if (Object.hasOwn(cmd, 'board')) {
      result = editBoard(next, cmd, catalogOf(state.workspace));
    } else switch (type) {
      case 'zoneCreate': case 'zoneUpdate': case 'zoneRemove': case 'zoneAssign':
        result = editZones(next, cmd, new Set(state.workspace.ids));
        break;
      case 'pointOffset':
        pointOffset(next, cmd, ws);
        break;
      case 'labelPin':
        editLabelPin(next, cmd, catalogOf(state.workspace));
        break;
      case 'setGroups': {
        fields(cmd, '整理方群', ['type', 'settings']);
        const settings = groupSettings(cmd.settings, catalogOf(state.workspace));
        if (settings) next.groupSettings = settings;
        else delete next.groupSettings;
        // 软删与合并可恢复；只有自建记录消失时才释放对应布局，以免新群复用编号。
        if (state.boards) {
          const users = userBoards(settings);
          setBoards(next, Object.fromEntries(Object.entries(state.boards)
            .filter(([key]) => !key.startsWith('user:') || users.has(key))));
        }
        break;
      }
      case 'editSheet':
        draft = engine(state.workspace);
        result = editSheet(next, draft, cmd);
        break;
      case 'createLinked': {
        fields(cmd, '新建并关联', ['type', 'node', 'edge', 'look', 'x', 'y']);
        const { node, edge, look, x, y } = cmd;
        fields(edge, '关系', PERSONAL_FIELDS, EDGE_FIELDS);
        check((edge.a === 0) !== (edge.b === 0), '新建方须且仅须将关系一端的编号设为 0');
        draft = engine(state.workspace);
        const comparison = edge.t === '对照';
        if (!comparison) draft.apply({ type: 'includeMany', ids: [edge.a === 0 ? edge.b : edge.a] });
        result = editSheet(next, draft, { type: 'editSheet', n: null, patch: node, note: '', level: null,
          where: { look, x, y } });
        const linked = { ...edge, a: edge.a === 0 ? result : edge.a, b: edge.b === 0 ? result : edge.b };
        editRelation(next, { type: comparison ? 'editComparison' : 'editRelation', before: null, edge: linked },
          catalogOf(draft.dump()));
        break;
      }
      case 'convertRelation': {
        // 仅在用户确认改判后调用。校验原边仍然有效，两处变动共用同一次提交和撤销。
        fields(cmd, '改判关系', ['type', 'before', 'edge']);
        fields(cmd.edge, '关系', PERSONAL_FIELDS, EDGE_FIELDS);
        const toComparison = cmd.edge.t === '对照', ids = catalogOf(state.workspace);
        const before = checkPair(cmd.before, ids, false, !toComparison);
        const current = toComparison
          ? applyRelationEdits(effectiveEdges(ws.view().catalog, ws.allEdges(), base), state.relationEdits)
          : mergeEdits(comparisons, state.comparisonEdits ?? [], true);
        const old = current.find(e => samePair(e, before));
        check(old, '待改判的原关系不存在或已被修改');
        const edge = old.tag && !Object.hasOwn(cmd.edge, 'tag') ? { ...cmd.edge, tag: old.tag } : cmd.edge;
        editRelation(next, { type: toComparison ? 'editRelation' : 'editComparison', before, edge: null }, ids);
        editRelation(next, { type: toComparison ? 'editComparison' : 'editRelation', before: null, edge }, ids);
        break;
      }
      case 'editComparison': case 'resetComparison':
      case 'editRelation': case 'resetRelation': {
        editRelation(next, cmd, catalogOf(state.workspace));
        if (type === 'editRelation' && !cmd.before) {
          const missing = [cmd.edge.a, cmd.edge.b].filter(n => !state.workspace.ids.includes(n));
          if (missing.length) {
            draft = engine(state.workspace);
            draft.apply({ type: 'includeMany', ids: missing });
          }
        }
        break;
      }
      case 'note': {
        fields(cmd, '笔记', ['type', 'n', 'text']);
        check(ws.source(cmd.n), '笔记方剂编号无效');
        text(cmd.text, '笔记', 20000, false);
        setEntry(next, 'notes', cmd.n, cmd.text || null);
        break;
      }
      case 'review': {
        fields(cmd, '复核', ['type', 'ids', 'value']);
        idsIn(cmd.ids, catalogOf(state.workspace), '复核方剂');
        check(typeof cmd.value === 'boolean', '复核状态无效');
        const reviewed = new Set(state.reviewed);
        for (const n of cmd.ids) cmd.value ? reviewed.add(n) : reviewed.delete(n);
        next.reviewed = [...reviewed];
        break;
      }
      case 'moveMany': case 'removeMany':
        // 直接构建一份批量变更，旧引擎只需对整批坐标和关系做一次完整检查。
        editBatch(next, cmd, blank);
        draft = engine(next.workspace);
        break;
      default: {
        // 旧引擎的单步历史不对外暴露。复合操作全部在临时实例完成后才替换当前工程。
        draft = engine(state.workspace);
        if (type === 'quickLink' || type === 'restoreLink') {
          result = linkFromDetail(draft, state.workspace.ids, cmd);
        } else if (type === 'place' || type === 'includeAt') {
          const create = type === 'place';
          fields(cmd, '定位操作', ['type', create ? 'node' : 'n', 'look', 'x', 'y']);
          const { look, x, y } = cmd;
          if (create) result = draft.apply({ type: 'create', node: cmd.node });
          else draft.apply({ type: 'include', n: cmd.n });
          draft.apply({ type: 'move', n: create ? result : cmd.n, look, x, y });
        } else {
          result = draft.apply(cmd);
        }
      }
    }
    if (draft !== ws) next.workspace = draft.dump();
    if (type === 'remove') next.zones = restrictZones(state.zones, next.workspace.ids);
    const ids = catalogOf(next.workspace);
    checkExtras(next, ids);
    if (next.comparisonEdits && next.comparisonEdits !== state.comparisonEdits) {
      checkComparisons(next.comparisonEdits, ids, comparisons);
    }
    const removing = type === 'remove' || type === 'removeMany';
    if (next.relationEdits && (next.relationEdits !== state.relationEdits || removing ||
      ['link', 'unlink', 'quickLink', 'restoreLink'].includes(type))) {
      const edits = checkRelations(next.relationEdits, ids, draft, base, removing);
      if (edits.length) next.relationEdits = edits;
      else delete next.relationEdits;
    }
    commit(next, draft, label ?? LABELS[type]);
    return result;
  }

  function view() {
    const { zones, reviewed, notes, logs, eyes = {}, levels = {}, relationEdits = [], comparisonEdits = [] } = state;
    const current = ws.view();
    // 工作区快照中的 nodes 与 catalog 共享同一批方笺，不能改写 source 底本。
    for (const row of current.catalog) {
      const edited = Object.keys(state.workspace.patches[row.n] || {});
      if (Object.hasOwn(eyes, row.n)) {
        row.eye = eyes[row.n];
        edited.push('eye');
      }
      if (edited.length) row.editedFields = edited;
    }
    return { ...current, allEdges: ws.allEdges(), ...copy({ zones, reviewed, notes, logs, levels, relationEdits,
      comparisons: mergeEdits(comparisons, comparisonEdits, true), comparisonEdits,
      groupSettings: state.groupSettings ?? null, offsets: state.offsets ?? { flat: {}, space: {} },
      labelPins: state.labelPins ?? {}, boards: state.boards ?? {} }) };
  }

  return {
    view, source: n => ws.source(n), apply, dump: () => JSON.parse(serialized), inspect, load, restore,
    undo: () => travel(before, after), redo: () => travel(after, before),
    canUndo: () => before.length > 0, canRedo: () => after.length > 0,
  };
}
