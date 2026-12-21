import { createWorkspace, EDGE_TYPES, migrateLegacy as upgradeV1 } from './engine.mjs';

export { createWorkspace, EDGE_TYPES };

const FIELD_NAMES = {
  name: '方名', comp: '组成', root: '方干', original: '原文', analysis: '方解', pattern: '病证',
  force: '病势', method: '治法', supplement: '补录出处', aliases: '别名',
};
const pair = ({ a, b }) => `${a}-${b}`;
const direction = ({ a, b }) => `${a}→${b}`;

// 旧库未收的正文不能倒作旧人工线的依据。只用缺文字段标记，不打包已撤回的旧文。
function priorNodes(nodes, texts) {
  if (!texts) return nodes;
  return nodes.map(node => {
    if (!Object.hasOwn(texts, node.n)) return node;
    const prior = { ...node };
    for (const [field, value] of Object.entries(texts[node.n])) {
      if (!Object.hasOwn(FIELD_NAMES, field) || value !== '') throw Error('旧版缺文字段标记无效');
      prior[field] = '';
    }
    return prior;
  });
}

export function migrateLegacy(base, dump) {
  const preview = upgradeV1(base, dump);
  const { legacy } = base;
  if (legacy.texts && preview.data.edges.some(e => Object.hasOwn(legacy.texts, e.b))) {
    // 旧引擎共用两代节点；复核旧引文时只遮去新补正文，不能改变新库的冲突报告。
    const nodes = priorNodes(base.nodes, legacy.texts);
    upgradeV1({ ...legacy, nodes, legacy }, dump);
  }
  return preview;
}

function previousBase(base) {
  const prev = base.previous;
  if (!Array.isArray(prev.nodeIds) || !Array.isArray(prev.ids) || !Array.isArray(prev.edges)) {
    throw Error('缺少 V0.2 底本信息');
  }
  const ids = new Set(prev.nodeIds);
  const nodes = base.nodes.filter(node => ids.has(node.n));
  if (ids.size !== prev.nodeIds.length || nodes.length !== ids.size) throw Error('V0.2 方剂编号缺失或重复');
  return { ...prev, nodes: priorNodes(nodes, prev.texts) };
}

// 长文本只展示首处差异及上下文，避免截掉段尾的校订。
function difference(before, after) {
  const left = JSON.stringify(before) ?? '（空）';
  const right = JSON.stringify(after) ?? '（空）';
  if (left === right) return '';
  let i = 0;
  while (left[i] === right[i]) i++;
  const start = Math.max(0, i - 12);
  const excerpt = s => (start ? '…' : '') + s.slice(start, start + 56) + (s.length > start + 56 ? '…' : '');
  return `新底本 ${excerpt(left)} → 个人记录 ${excerpt(right)}`;
}

function rebase(base, data) {
  const next = createWorkspace(base);
  const current = new Map(base.edges.map(e => [pair(e), e]));
  const previous = new Map(base.previous.edges.map(e => [pair(e), e]));
  const oldRemoved = new Set(data.removed);
  const hidden = new Set(data.removed.filter(key => current.has(key)));
  const changes = [];
  if (hidden.size) {
    const pairs = [...hidden].map(key => direction(current.get(key)));
    changes.push(`保留旧版移除标记：${pairs.join('、')}。重新加入仍不显示这些内置线。`);
  }
  for (const edge of data.edges) {
    const key = pair(edge);
    const builtin = current.get(key);
    if (!builtin) continue;
    hidden.add(key);
    const detail = e => [e.t, e.quote, e.src];
    const diff = difference(detail(builtin), detail(edge));
    changes.push(`${direction(edge)} 同向关系冲突，保留人工线并隐藏内置线。${diff || '类型、引文、出处相同，保留人工标记。'}`);
  }
  data.removed = [...hidden];
  data.revision = base.revision;
  next.restore(data);

  for (const [n, patch] of Object.entries(data.patches)) {
    const source = next.source(Number(n));
    if (source.user) continue;
    for (const [field, value] of Object.entries(patch)) {
      const diff = difference(source[field], value);
      if (diff) changes.push(`${n} ${FIELD_NAMES[field]}：个人校订覆盖${diff}`);
    }
  }
  for (const [key, edge] of previous) {
    const builtin = current.get(key);
    if (!builtin) {
      const note = oldRemoved.has(key) ? '旧移除标记已无对应内置线。' : '';
      changes.push(`${direction(edge)} 新版不再收录此内置关系。${note}`);
    } else if (!hidden.has(key)) {
      if (builtin.t !== edge.t) changes.push(`${direction(edge)} 内置关系改为${builtin.t}（原${edge.t}）。`);
      else if (builtin.quote !== edge.quote || builtin.src !== edge.src) changes.push(`${direction(edge)} 内置引文或出处已更新。`);
    }
  }
  const ids = new Set(data.ids);
  const added = base.edges.filter(e => ids.has(e.a) && ids.has(e.b) && !previous.has(pair(e)) && !hidden.has(pair(e)));
  if (added.length) changes.push(`工作集新增内置关系 ${added.length} 条：${added.map(direction).join('、')}。`);
  return { data, changes };
}

// 预检只使用临时实例。调用方展示 changes，用户确认后才在目标实例 restore(data)。
export function migrateBackup(base, dump) {
  // 在引擎校验 JSON 结构前，不读取访问器或序列化备份。
  const schema = Object.getOwnPropertyDescriptor(dump ?? {}, 'schema')?.value;
  if (schema === 1) return migrateLegacy(base, dump);
  let phase = '核对备份版本';
  try {
    if (schema !== 2) throw Error('不支持此工作区备份格式版本');
    const revision = Object.getOwnPropertyDescriptor(dump, 'revision')?.value;
    if (revision === base.revision) {
      phase = '核对当前底本备份';
      const preview = createWorkspace(base);
      preview.restore(dump);
      return { data: preview.dump(), changes: [] };
    }
    if (!revision || revision !== base.previous?.revision) throw Error('备份与当前及 V0.2 底本版本均不匹配');
    phase = '核对 V0.2 结构、关系及引文';
    const old = createWorkspace(previousBase(base));
    old.restore(dump);
    phase = '核对 V0.2.1 全库关系及引文';
    return rebase(base, old.dump());
  } catch (error) {
    throw Error(`备份迁移冲突（${phase}）：${error.message}。未改动工作区。`);
  }
}
