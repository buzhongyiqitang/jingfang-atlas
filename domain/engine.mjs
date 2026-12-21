const LEGACY_TYPES = ['方干', '半方干', '合方', '加量', '减量', '加味', '减味', '加减', '衍化'];
export const EDGE_TYPES = Object.freeze([
  '方干', '半方干', '去味方干', '大半方干', ...LEGACY_TYPES.slice(2),
]);

const SCHEMA = 2;
const MAX_CREATED = 1000;
const MAX_LINKS = 10000;
const MAX_BATCH = 10000;
const MAX_HISTORY = 100;
const MAX_JSON = 2_000_000;
const TOO_LARGE = '工作区备份超过 200 万字符，请精简内容';
const TEXT = ['name', 'comp', 'root', 'original', 'analysis', 'pattern', 'force', 'method', 'supplement'];
const EDITABLE = [...TEXT, 'aliases'];
const EMPTY = { comp: '', root: '', original: '', analysis: '', pattern: '', force: '', method: '' };
const EDGE_FIELDS = ['a', 'b', 't', 'quote', 'src'];
const MANUAL_FIELDS = [...EDGE_FIELDS, 'user'];
const COMMANDS = {
  include: ['n'], includeMany: ['ids'], create: ['node'], update: ['n', 'patch'], remove: ['n'],
  link: ['edge'], unlink: ['a', 'b'], move: ['look', 'n', 'x', 'y'], reset: ['look'],
};

function check(ok, message) {
  if (!ok) throw new Error(message);
}

// 备份和编辑命令仅接受 JSON 数据，不读取访问器，也不接受继承的字段。
function keys(value, label, allowed, required = [], max = allowed?.length) {
  check(value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype,
    `${label}须为普通对象`);
  const names = Reflect.ownKeys(value);
  if (max !== undefined) check(names.length <= max, `${label}字段过多`);
  for (const key of names) {
    const prop = Object.getOwnPropertyDescriptor(value, key);
    check(typeof key === 'string' && prop.enumerable && 'value' in prop && (!allowed || allowed.includes(key)),
      `${label}包含无效或不可编辑的字段`);
  }
  check(required.every(k => Object.hasOwn(value, k)), `${label}缺少必要字段`);
  return names;
}

function list(value, max, label) {
  check(Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype && value.length <= max,
    `${label}应为数组，数量不得超过 ${max}`);
  check(Reflect.ownKeys(value).length === value.length + 1, `${label}数组格式不正确`);
  for (let i = 0; i < value.length; i++) {
    const prop = Object.getOwnPropertyDescriptor(value, i);
    check(prop?.enumerable && 'value' in prop, `${label}数组格式不正确`);
  }
}

function text(value, label, max = 20000, required = true) {
  check(typeof value === 'string' && value.length <= max, `${label}须为不超过 ${max} 字符的文本`);
  if (required) check(value.trim(), `${label}不能为空`);
}

function fields(value, created = false) {
  const names = keys(value, '方剂资料', created ? ['n', ...EDITABLE] : EDITABLE, created ? ['n', 'name'] : []);
  check(names.length, '请填写方剂资料');
  for (const k of names) {
    if (k === 'n') continue;
    if (k === 'aliases') {
      list(value.aliases, 32, '别名');
      for (const alias of value.aliases) text(alias, '别名', 128);
    } else if (k === 'name') text(value.name, '方名', 128);
    else text(value[k], '方剂内容', 20000, false);
  }
}

function edgeFields(edge, types, requireCitation = true) {
  check(validId(edge.a) && validId(edge.b), '关系两端的方剂编号无效');
  check(types.includes(edge.t), '请选择有效的关系类型');
  text(edge.quote, '引文', 20000, requireCitation);
  text(edge.src, '出处', 1024, requireCitation);
}

const copy = value => JSON.parse(JSON.stringify(value));
const pair = ({a, b}) => `${a}-${b}`;
const validId = n => Number.isSafeInteger(n) && n > 0;
const isLook = look => look === 'A' || look === 'B';
const validCoordinate = x => Number.isFinite(x) && Math.abs(x) <= 1_000_000;

function freezeSource(node) {
  if (node.aliases) Object.freeze(node.aliases);
  if (node.variants) Object.freeze(node.variants);
  return Object.freeze(node);
}

function userSource(node) {
  return freezeSource({ ...EMPTY, ...copy(node), user: true, file: '用户录入', line: 0 });
}

// 按入度剥离后，剩余节点至少有一个剩余前驱。回溯一次即可报告实际的环，而非所有受影响的节点。
function validateGraph(ids, edges) {
  const children = new Map(ids.map(n => [n, new Set()]));
  const incoming = new Map(ids.map(n => [n, 0]));
  for (const {a, b} of edges) {
    check(children.has(a) && children.has(b), `关系 ${a}→${b} 的两端必须在当前图中`);
    check(a !== b, `不能将方剂 ${a} 连向自身`);
    check(!children.get(a).has(b), `相同方向的关系 ${a}→${b} 已存在`);
    children.get(a).add(b);
    incoming.set(b, incoming.get(b) + 1);
  }
  const roots = ids.filter(n => incoming.get(n) === 0);
  for (const n of roots) {
    for (const b of children.get(n)) {
      incoming.set(b, incoming.get(b) - 1);
      if (incoming.get(b) === 0) roots.push(b);
    }
  }
  if (roots.length === ids.length) return;
  const previous = new Map();
  for (const {a, b} of edges) if (incoming.get(a) && incoming.get(b)) previous.set(b, a);
  let n = previous.keys().next().value;
  const path = new Set();
  while (!path.has(n)) {
    path.add(n);
    n = previous.get(n);
  }
  const trace = [...path];
  const cycle = trace.slice(trace.indexOf(n)).concat(n).reverse();
  if (cycle.length > 20) cycle.splice(9, cycle.length - 18, '…');
  throw Error(`该关系会形成有向环 ${cycle.join('→')}，请检查上下游方向`);
}

export function createWorkspace(base) {
  return workspace(base, SCHEMA);
}

const FIELD_NAMES = {
  name: '方名', comp: '组成', root: '方干', original: '原文', analysis: '方解', pattern: '病证',
  force: '病势', method: '治法', supplement: '补录出处', aliases: '别名',
};
const direction = ({a, b}) => `${a}→${b}`;

// 长段文字只在差异处截取，避免两段只显示相同的开头。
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

function legacyBase(base) {
  const old = base.legacy;
  check(old && Array.isArray(old.ids) && Array.isArray(old.edges), '缺少 V0.1 底本信息');
  const missing = new Set(old.missing ?? []);
  const ids = new Set(old.nodeIds ?? base.nodes.map(n => n.n).filter(id => !missing.has(id)));
  const nodes = base.nodes.filter(n => ids.has(n.n) && !missing.has(n.n));
  check(nodes.length === ids.size && (!old.nodeIds || old.nodeIds.length === ids.size), '旧版方剂编号缺失或重复');
  return {revision: old.revision, ids: old.ids, edges: old.edges, nodes};
}

// 预检只操作两个临时实例，调用方确认 changes 后再对目标工作区 restore(data)。
export function migrateLegacy(base, oldDump) {
  let phase = '核对旧版结构、关系及引文';
  try {
    const prior = legacyBase(base);
    const old = workspace(prior, 1);
    old.restore(oldDump);
    const data = old.dump();
    const changes = [];
    phase = '核对新底本及全库关系';
    const next = createWorkspace(base);
    const builtins = new Map(base.edges.map(e => [pair(e), e]));
    const previous = new Map(prior.edges.map(e => [pair(e), e]));
    const priorRemoved = new Set(data.removed);
    const hidden = new Set(data.removed.filter(k => builtins.has(k)));
    if (hidden.size) {
      const pairs = [...hidden].map(k => direction(builtins.get(k)));
      changes.push(`保留旧版移除标记：${pairs.join('、')}。旧版无法区分移出方剂和手动断线，重新加入仍不显示这些内置线。`);
    }
    for (const edge of data.edges) {
      const key = pair(edge);
      const current = builtins.get(key);
      if (!current) continue;
      hidden.add(key);
      const detail = e => [e.t, e.quote, e.src];
      const diff = difference(detail(current), detail(edge));
      changes.push(`${direction(edge)} 同向关系冲突，保留人工线并移除内置线。${diff || '类型、引文、出处相同，保留人工标记。'}`);
    }
    data.removed = [...hidden];
    data.schema = SCHEMA;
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
      const current = builtins.get(key);
      if (!current) {
        const note = priorRemoved.has(key) ? '旧移除标记已无对应内置线。' : '';
        changes.push(`${direction(edge)} 已撤至待核，不再作为内置关系。${note}`);
      } else if (!hidden.has(key)) {
        if (current.t !== edge.t) changes.push(`${direction(edge)} 内置关系改为${current.t}（原${edge.t}）。`);
        else if (current.quote !== edge.quote || current.src !== edge.src) changes.push(`${direction(edge)} 内置引文或出处已更新。`);
      }
    }
    const ids = new Set(data.ids);
    const added = base.edges.filter(e => ids.has(e.a) && ids.has(e.b) && !previous.has(pair(e)) && !hidden.has(pair(e)));
    if (added.length) changes.push(`工作集新增内置关系 ${added.length} 条：${added.map(direction).join('、')}。`);
    return {data, changes};
  } catch (err) {
    throw new Error(`V0.1 备份迁移冲突（${phase}）：${err.message}。未改动工作区。`);
  }
}

function workspace(base, schema) {
  const {revision} = base;
  const legacy = schema === 1;
  const types = legacy ? LEGACY_TYPES : EDGE_TYPES;
  text(revision, '底本版本');
  const library = new Map();
  let start = 10000;
  for (const node of base.nodes) {
    check(validId(node.n) && !library.has(node.n), '基础库方剂编号无效或重复');
    library.set(node.n, freezeSource(copy(node)));
    start = Math.max(start, node.n + 1);
  }
  const builtin = copy(base.edges);
  const builtinKeys = new Set(builtin.map(pair));
  const quotes = new Map();
  // 随公开底本保留的旧摘句只用于逐方核对引文，不覆盖现行方笺或关系依据。
  for (const [key, texts] of Object.entries(base.citationTexts ?? {})) {
    const n = Number(key);
    check(String(n) === key && library.has(n), '旧引文方剂编号无效');
    list(texts, 2, '旧版原文和方解');
    for (const value of texts) text(value, '旧版引文');
    quotes.set(n, [...texts]);
  }
  for (const edge of builtin) {
    // 结构版底本允许空依据，旧版人工连线仍须逐字核对引文。
    edgeFields(edge, types, legacy);
    check(!edge.user, '内置关系不能标为人工录入');
    if (!quotes.has(edge.b)) quotes.set(edge.b, []);
    quotes.get(edge.b).push(edge.quote);
    if (!legacy) {
      for (const proof of edge.proofs ?? []) {
        text(proof.quote, '内置关系引文');
        quotes.get(edge.b).push(proof.quote);
      }
    }
  }

  const initial = {
    schema, revision, ids: [...base.ids],
    created: [], patches: {}, removed: [], edges: [], positions: {},
  };
  const schemaKeys = Object.keys(initial);
  const before = [], after = [];
  let state = initial;

  function record(n, delta) {
    if (validId(n)) return library.get(n) ?? delta.created[n - start];
  }

  function source(n) {
    const node = record(n, state);
    return node && !library.has(n) ? userSource(node) : node;
  }

  function effective(delta) {
    const removed = new Set(delta.removed);
    return [...builtin.filter(edge => !removed.has(pair(edge))), ...delta.edges];
  }

  function evidence(edge, delta) {
    const {a, b, quote} = edge;
    const target = record(b, delta);
    if (!library.has(b)) {
      check(target.original?.includes(quote), `人工关系 ${a}→${b} 引文失效，请逐字引用用户录入方剂创建时的原文`);
      return;
    }
    const match = [target.original, target.root, target.analysis].some(s => s?.includes(quote)) ||
      quotes.get(b)?.some(s => s.includes(quote));
    check(match, `人工关系 ${a}→${b} 引文失效：目标方底本的原文、方干、方解或已校验引文中未找到，请逐字核对`);
  }

  function validate(delta) {
    keys(delta, '工作区备份', schemaKeys, schemaKeys);
    check(delta.schema === schema, '不支持此工作区备份格式版本');
    check(delta.revision === revision, '备份与当前底本版本不匹配');
    // 对象输入可多次引用同一段长文本，不能等到全文序列化后才发现超限。
    let chars = 0;
    function budget(row) {
      for (const v of Object.values(row)) {
        if (typeof v === 'string') chars += v.length;
        else if (Array.isArray(v)) for (const s of v) chars += s.length;
      }
      check(chars <= MAX_JSON, TOO_LARGE);
    }
    list(delta.created, MAX_CREATED, '新增方剂');
    delta.created.forEach((node, i) => {
      fields(node, true);
      check(node.n === start + i && validId(node.n), '新增方剂编号无效');
      budget(node);
    });
    list(delta.ids, library.size + delta.created.length, '工作集');
    const ids = new Set(delta.ids);
    check(ids.size > 0 && ids.size === delta.ids.length, '工作集不能为空或包含重复编号');
    for (const n of ids) check(record(n, delta), '工作集含未知方剂编号');
    for (const k of keys(delta.patches, '方剂修改', null, [], library.size + delta.created.length)) {
      check(k.length <= 16 && /^[1-9]\d*$/.test(k) && record(Number(k), delta), '方剂修改编号无效');
      fields(delta.patches[k]);
      budget(delta.patches[k]);
    }
    list(delta.removed, builtin.length, '移除的内置关系');
    check(new Set(delta.removed).size === delta.removed.length && delta.removed.every(k => builtinKeys.has(k)),
      '移除的内置关系不存在或重复');
    list(delta.edges, MAX_LINKS, '人工关系');
    for (const edge of delta.edges) {
      keys(edge, '人工关系', MANUAL_FIELDS, MANUAL_FIELDS);
      check(edge.user === true, '人工关系必须注明用户录入');
      edgeFields(edge, types);
      check(ids.has(edge.a) && ids.has(edge.b), `人工关系 ${edge.a}→${edge.b} 的两端必须在当前图中`);
      budget(edge);
    }
    for (const k of keys(delta.positions, '坐标', null, [], ids.size * 2)) {
      const match = /^([AB])-([1-9]\d{0,15})$/.exec(k);
      check(match && ids.has(Number(match[2])), '坐标所属视图或方剂无效');
      const xy = delta.positions[k];
      list(xy, 2, '坐标');
      check(xy.length === 2 && xy.every(validCoordinate), '坐标应为绝对值不超过一百万的有限数字');
    }
    const json = JSON.stringify(delta);
    check(json.length <= MAX_JSON, TOO_LARGE);
    // V0.1 要求所有有效边都在画布上；V0.2 必须连画布外的路径一起检查。
    const scope = legacy ? delta.ids : [...library.keys(), ...delta.created.map(node => node.n)];
    validateGraph(scope, effective(delta));
    for (const edge of delta.edges) evidence(edge, delta);
    return json;
  }

  validate(initial);

  function displayEdges(ids) {
    const all = effective(state);
    const edges = copy(ids ? all.filter(e => ids.has(e.a) && ids.has(e.b)) : all);
    for (const edge of edges) {
      if (!library.has(edge.b) && !edge.src.startsWith('用户录入')) edge.src = `用户录入 · ${edge.src}`;
    }
    return edges;
  }

  function view() {
    const catalog = [...library.values(), ...state.created.map(userSource)].map(node => {
      const result = { ...node, ...state.patches[node.n] };
      if (result.aliases) result.aliases = [...result.aliases];
      if (result.variants) result.variants = [...result.variants];
      return result;
    });
    const byId = new Map(catalog.map(node => [node.n, node]));
    const edges = displayEdges(new Set(state.ids));
    return { nodes: state.ids.map(n => byId.get(n)), catalog, edges, positions: copy(state.positions) };
  }

  function commit(next, external = false) {
    const json = validate(next);
    if (json === JSON.stringify(state)) return false;
    const accepted = external ? JSON.parse(json) : next;
    before.push(state);
    if (before.length > MAX_HISTORY) before.shift();
    state = accepted;
    after.length = 0;
    return true;
  }

  function apply(command) {
    keys(command, '操作', null, ['type']);
    const {type, n, look} = command;
    check(typeof type === 'string' && Object.hasOwn(COMMANDS, type), '未知的工作区操作');
    const allowed = ['type', ...COMMANDS[type]];
    keys(command, '操作', allowed, allowed);
    if (type === 'move' || type === 'reset') check(isLook(look), '只支持主图和分区图的坐标，星轨图自动排布');
    if (type === 'move' || type === 'remove') check(state.ids.includes(n), '方剂不在当前图中');
    const next = { ...state };
    let result;
    switch (type) {
      case 'include':
        check(source(n), '方剂编号不存在');
        check(!state.ids.includes(n), '该方剂已经在图中');
        next.ids = [...state.ids, n];
        break;
      case 'includeMany': {
        list(command.ids, MAX_BATCH, '待加入方剂编号');
        const ids = new Set(state.ids);
        for (const id of command.ids) {
          check(record(id, state), '待加入的方剂编号不存在');
          ids.add(id);
        }
        if (ids.size === state.ids.length) return;
        next.ids = [...ids];
        break;
      }
      case 'create':
        fields(command.node);
        result = start + state.created.length;
        next.created = [...state.created, { n: result, ...copy(command.node) }];
        next.ids = [...state.ids, result];
        break;
      case 'update': {
        const original = source(n);
        check(original, '方剂编号不存在');
        fields(command.patch);
        const patch = { ...state.patches[n], ...copy(command.patch) };
        for (const k of Object.keys(patch)) {
          if (JSON.stringify(patch[k]) === JSON.stringify(original[k])) delete patch[k];
        }
        next.patches = { ...state.patches };
        if (Object.keys(patch).length) next.patches[n] = patch;
        else delete next.patches[n];
        break;
      }
      case 'remove': {
        check(state.ids.length > 1, '图中至少要保留一个方剂');
        next.ids = state.ids.filter(id => id !== n);
        const incident = edge => edge.a === n || edge.b === n;
        next.edges = state.edges.filter(edge => !incident(edge));
        next.positions = { ...state.positions };
        delete next.positions[`A-${n}`];
        delete next.positions[`B-${n}`];
        break;
      }
      case 'link': {
        keys(command.edge, '关系', EDGE_FIELDS, EDGE_FIELDS);
        next.edges = [...state.edges, { ...command.edge, user: true }];
        break;
      }
      case 'unlink': {
        const {a, b} = command;
        check(state.ids.includes(a) && state.ids.includes(b), '移除关系的两端必须在当前图中');
        const edge = effective(state).find(e => e.a === a && e.b === b);
        check(edge, '未找到要移除的关系');
        if (edge.user) next.edges = state.edges.filter(e => e !== edge);
        else next.removed = [...state.removed, pair(edge)];
        break;
      }
      case 'move':
        next.positions = { ...state.positions, [`${look}-${n}`]: [command.x, command.y] };
        break;
      case 'reset':
        next.positions = Object.fromEntries(Object.entries(state.positions).filter(([k]) => k[0] !== look));
        break;
    }
    commit(next);
    return result;
  }

  function travel(from, to) {
    if (!from.length) return false;
    to.push(state);
    state = from.pop();
    return true;
  }

  return {
    view, allEdges: () => displayEdges(), source, apply, dump: () => copy(state), restore: value => commit(value, true),
    undo: () => travel(before, after), redo: () => travel(after, before),
    canUndo: () => before.length > 0, canRedo: () => after.length > 0,
  };
}
