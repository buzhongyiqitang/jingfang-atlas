import {createProject} from '../domain/project.mjs';

const blank = Object.freeze({revision: 'jf-free-v1', nodes: Object.freeze([]), ids: Object.freeze([]), edges: Object.freeze([])});

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

async function digest(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}

function engine(base) {
  // 底本中的 ids 是旧版迁移用的原始工作集；新建经典工程默认展示全库。
  return createProject({...base, ids: base.nodes.map(row => row.n)});
}

export async function createLibrary(base) {
  const text = base == null ? null : JSON.stringify(base);
  // 未打包的模块只以启动方提供的底本为准，不能从待打开的工程学习摘要。
  const expected = typeof __JF_SEED_DIGEST__ === 'string' ? __JF_SEED_DIGEST__ : text && await digest(text);
  // 公开库沿用同一 revision。按摘要从旧到新排序，空白编辑器只用已确认的模板升级。
  const publicDigests = [
    typeof __JF_V100_DIGEST__ === 'string' ? __JF_V100_DIGEST__ : null,
    typeof __JF_V110_DIGEST__ === 'string' ? __JF_V110_DIGEST__ : null,
    expected,
  ];
  const previous = [
    typeof __JF_V049_DIGEST__ === 'string' ? __JF_V049_DIGEST__ : null,
    typeof __JF_V052_DIGEST__ === 'string' ? __JF_V052_DIGEST__ : null,
  ];
  async function verified(json) {
    const hash = json && await digest(json);
    const privateCatalog = previous.includes(hash);
    const edition = publicDigests.indexOf(hash);
    if (!hash || (edition < 0 && !privateCatalog)) {
      throw Error('经典经方库底本校验失败。请使用随本版提供的经典经方库.jfgraph。');
    }
    // 使用通过校验的同一份字节快照，避免异步校验期间原对象被改写。
    return {base: freeze(JSON.parse(json)), text: json, privateCatalog, edition};
  }

  let active = text ? await verified(text) : {base: blank};
  let classic = active.text && !active.privateCatalog ? active : null;
  let current = engine(active.base), libraryId = 1;

  function prepare(source, file) {
    const target = source.text && !source.privateCatalog && classic && source.edition < classic.edition ? classic : source;
    const next = engine(target.base);
    // 先按原底本核对人工引文，不能用新增正文或关系依据为旧档作证。个人修改仍由工作区覆盖。
    const reader = source === target ? next : engine(source.base);
    const preview = file === undefined ? {} : reader.inspect(file);
    if (preview.data) next.load(preview.data);
    // 只在用户确认且文件服务接受后替换整个实例；同底本的两个文件也不共享历史。
    const from = libraryId;
    return {...preview, commit() {
      if (from !== libraryId) throw Error('当前工程已切换，请重新打开。');
      current = next;
      active = target;
      // 旧版底本只属于打开的工程，不能替换新建工程使用的公开模板。
      if (active.text && !active.privateCatalog) classic = active;
      libraryId++;
    }};
  }

  async function inspect(input) {
    if (!input || Object.getPrototypeOf(input) !== Object.prototype) throw Error('请选择有效的图谱工程或备份。');
    const schema = Object.getOwnPropertyDescriptor(input, 'schema')?.value;
    const revision = Object.getOwnPropertyDescriptor(input, 'revision')?.value;
    if (Object.hasOwn(input, 'catalog')) {
      if (schema !== 3 || revision === blank.revision) throw Error('工程与所附经典底本不匹配。');
      const descriptors = Object.getOwnPropertyDescriptors(input);
      const catalog = descriptors.catalog;
      if (!catalog.enumerable || !('value' in catalog)) throw Error('经典底本格式错误。');
      delete descriptors.catalog;
      const target = await verified(JSON.stringify(catalog.value));
      return prepare(target, Object.create(Object.prototype, descriptors));
    }
    if (schema === 3 && revision === blank.revision) return prepare({base: blank}, input);
    if (![1, 2, 3].includes(schema)) throw Error('请选择有效的图谱工程或备份。');
    throw Error('旧版工程不含底本。请先用旧版程序打开，另存为附带原底本的 .jfgraph 工程，再用本版打开。');
  }

  return {
    get base() { return active.base; },
    get generic() { return active.base === blank; },
    get privateCatalog() { return !!active.privateCatalog; },
    get hasClassic() { return !!classic; },
    get libraryId() { return libraryId; },
    view: () => current.view(), source: n => current.source(n),
    apply: (cmd, label) => current.apply(cmd, label),
    undo: () => current.undo(), redo: () => current.redo(),
    canUndo: () => current.canUndo(), canRedo: () => current.canRedo(),
    dump() {
      const data = current.dump();
      if (active.text) data.catalog = JSON.parse(active.text);
      return data;
    },
    inspect,
    fresh: () => prepare({base: blank}),
    classic() {
      if (!classic) throw Error('请先打开经典经方库.jfgraph。');
      return prepare(classic);
    },
  };
}
