import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {applyRelationEdits, createProject} from '../domain/project.mjs';
import {classic, seedBytes, seedDigest, seedName, seedProject, legacyDigest, previousDigest,
  v100Catalog, v100Digest, v110Catalog, v110Digest} from '../scripts/seed.mjs';
import {createLibrary} from '../src/library.mjs';

const open = async (project, data) => (await project.inspect(data)).commit();
const create = name => ({type:'editSheet', n:null, patch:{name, eye:'方眼'}, note:'附注', level:2});
const note = (n, text) => ({type:'note', n, text});
globalThis.__JF_SEED_DIGEST__ = seedDigest;
globalThis.__JF_V100_DIGEST__ = v100Digest;
globalThis.__JF_V110_DIGEST__ = v110Digest;
globalThis.__JF_V049_DIGEST__ = legacyDigest;
globalThis.__JF_V052_DIGEST__ = previousDigest;
const digest = catalog => createHash('sha256').update(JSON.stringify(catalog)).digest('hex');
const longest = classic.nodes.reduce((a,b) => a.analysis.length > b.analysis.length ? a : b);
const releases = [['1.0.0', v100Catalog], ['1.1.0', v110Catalog]];

test('发行工程与公开模板字节一致，旧模板摘要独立', () => {
  assert.equal(seedName, '经典经方库.jfgraph');
  assert.ok(seedBytes.equals(Buffer.from(JSON.stringify(seedProject))));
  assert.equal(digest(seedProject.catalog), seedDigest);
  assert.equal(digest(v100Catalog), v100Digest);
  assert.equal(digest(v110Catalog), v110Digest);
  const hashes = [seedDigest, v100Digest, v110Digest, legacyDigest, previousDigest];
  for (const hash of hashes) assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(new Set(hashes).size, hashes.length);
});

for (const [version, catalog] of releases) {
test(`${version} 公开工程补全未改字段，个人方笺、批注、关系、方群、布局和日志原样保留`, async () => {
  const added = longest, own = classic.nodes.find(r => r.analysis && r.n !== added.n);
  assert.ok(added.analysis.length > 2000);
  const prior = createProject(catalog);
  const patch = {analysis:'我的方解', aliases:['别名'], comp:'我校的组成', eye:'方眼批注', root:'个人方干',
    original:'我的原文', pattern:'个人病属', force:'个人方势', method:'我的法度'};
  prior.apply({type:'editSheet', n:own.n, patch, note:'批注', level:2}, '个人校订');
  prior.apply({type:'editSheet', n:added.n, patch:{name:'自定方名'}, note:'另一条批注', level:null});
  const b = prior.apply(create('个人方'));
  prior.apply({type:'editRelation', before:null, edge:{a:own.n,b,t:'加味',quote:'自拟依据',src:'手记'}});
  prior.apply({type:'editComparison', before:{a:205,b:329}, edge:{a:205,b:329,t:'对照',quote:'对读',src:'手记'}});
  prior.apply({type:'setGroups', settings:{entries:[{id:'group:1',label:'自选',ids:[own.n,b],deleted:false}],order:['group:1']}});
  prior.apply({type:'moveMany', board:'user:1', look:'A', coords:{[own.n]:[12,-5]}});
  prior.apply({type:'pointOffset', kind:'space', n:b, x:6, y:8});
  const saved = {...prior.dump(), catalog};
  const p = await createLibrary(classic);
  await open(p, structuredClone(saved));
  assert.ok(p.hasClassic && !p.privateCatalog && !p.canUndo());
  assert.deepEqual(p.dump(), {...saved, catalog:classic});
  const rows = new Map(p.view().catalog.map(r => [r.n, r]));
  assert.deepEqual(p.source(own.n), own);
  for (const [field, value] of Object.entries(patch)) assert.deepEqual(rows.get(own.n)[field], value);
  assert.deepEqual(rows.get(added.n), {...added, name:'自定方名', editedFields:['name']});
  const analysis = added.analysis + '\n末段个人校记';
  p.apply({type:'editSheet', n:added.n, patch:{analysis}, note:'另一条批注', level:null});
  await open(p, JSON.parse(JSON.stringify(p.dump())));
  assert.equal(p.view().catalog.find(r => r.n === added.n).analysis, analysis);
  await open(p, saved);
  assert.deepEqual(p.dump(), {...saved, catalog:classic});
  p.classic().commit();
  assert.deepEqual(p.dump(), seedProject);
});

test(`独立编辑器先原样读 ${version}，仅在确认新版公开模板后升级旧档`, async () => {
  const prior = createProject(catalog);
  prior.apply(note(3, '旧档'));
  const saved = {...prior.dump(), catalog};
  const p = await createLibrary(null);
  await p.inspect(seedProject);
  await open(p, saved);
  assert.ok(!p.privateCatalog && !p.generic);
  assert.deepEqual(p.dump(), saved);
  await open(p, seedProject);
  p.fresh().commit();
  await open(p, saved);
  assert.deepEqual(p.dump(), {...saved, catalog:classic});
});

test(`升级前须校验 ${version} 的底本和人工引文，不能拿新增方解为旧档作证`, async () => {
  const {n:b,analysis:quote} = longest;
  const prior = createProject(catalog);
  const a = prior.apply(create('个人方'));
  const saved = {...prior.dump(), catalog};
  const p = await createLibrary(classic);
  const tampered = structuredClone(saved);
  tampered.catalog.nodes[0].analysis = '未发布的方解';
  await assert.rejects(p.inspect(tampered), /底本校验失败/);
  saved.workspace.edges.push({a,b,t:'加味',quote,src:'手记',user:true});
  await p.inspect({...saved, catalog:classic});
  await assert.rejects(p.inspect(saved), /引文失效/);
  assert.deepEqual(p.dump(), seedProject);
});
}

test('空白编辑器确认 1.1.0 后不因打开 1.0.0 工程而回退公开模板', async () => {
  const p = await createLibrary(null);
  for (const [, catalog] of [...releases].reverse()) {
    await open(p, {...createProject(catalog).dump(), catalog});
    assert.deepEqual(p.base, v110Catalog);
  }
  p.classic().commit();
  assert.deepEqual(p.base, v110Catalog);
});

test('旧版原文和短方解仅用于同方引文校验；已改判、改向、隐藏和改依据的关系重开仍可恢复', async () => {
  const prior = createProject(v110Catalog);
  const a = prior.apply(create('上游')), c = prior.apply(create('下游'));
  const row = v110Catalog.nodes.find(r => classic.citationTexts[r.n]?.includes(r.analysis));
  const {n:b, analysis:quote} = row;
  const pair = {a,b};
  prior.apply({type:'link', edge:{...pair,t:'加味',quote,src:'引旧版方解'}});
  prior.apply({type:'editSheet', n:b, patch:{analysis:''}, note:'保留空白', level:null});
  const revised = {...pair,t:'合方',quote:'我校的依据',src:'复核记录',tag:'自定'};
  prior.apply({type:'editRelation', before:pair, edge:revised});
  prior.apply({type:'editRelation', before:{a:1,b:2}, edge:{a:1,b:2,t:'加味',quote:'个人并证',src:'手记'}});
  prior.apply({type:'editRelation', before:{a:1,b:3}, edge:null});
  prior.apply({type:'editRelation', before:{a:3,b:5}, edge:{a:3,b:c,t:'衍化',quote:'改向',src:'校记'}});
  prior.apply({type:'convertRelation', before:{a:3,b:4}, edge:{a:3,b:4,t:'对照',quote:'改判',src:'校记'}});
  const saved = prior.dump(), p = await createLibrary(classic);
  await open(p, {...saved, catalog:v110Catalog});
  await open(p, JSON.parse(JSON.stringify(p.dump())));
  assert.deepEqual(p.dump(), {...saved, catalog:classic});
  assert.deepEqual(p.source(b), classic.nodes.find(r => r.n === b));
  const view = p.view(), links = applyRelationEdits(view.allEdges,view.relationEdits);
  assert.equal(view.catalog.find(r => r.n === b).analysis, '');
  const find = (a,b) => links.find(e => e.a === a && e.b === b);
  assert.equal(find(a,b).quote, revised.quote);
  assert.equal(find(a,b).proofs[1].quote, quote);
  assert.deepEqual(find(1,2).types, ['方干','加味']);
  assert.equal(find(1,2).quote, '个人并证');
  assert.ok(!find(1,3) && !find(3,5) && !find(3,4));
  assert.equal(find(3,c).quote, '改向');
  assert.ok(view.comparisons.some(e => e.a === 3 && e.b === 4 && e.quote === '改判'));
  p.apply({type:'resetRelation', ...pair});
  assert.ok(p.view().allEdges.some(e => e.a === a && e.b === b && e.quote === quote));
  p.apply({type:'editSheet', n:b, patch:{name:'再校'}, note:'继续校订', level:null});
  assert.ok(p.undo() && p.undo());
  assert.deepEqual(p.dump(), {...saved, catalog:classic});
  const wrong = p.dump();
  wrong.workspace.edges[0].b = classic.nodes.find(r => r.n !== b && !classic.citationTexts[r.n]?.includes(quote)).n;
  await assert.rejects(p.inspect(wrong), /引文失效/);
});

test('预检不缓存底本，只有确认后才能复原模板；异步校验期间固定输入快照', async () => {
  const p = await createLibrary(null);
  await assert.rejects(p.inspect({...seedProject, notes:{9999:'错误'}}), /笔记/);
  const file = structuredClone(seedProject);
  const opening = p.inspect(file);
  file.catalog.nodes[0].name = '事后改动';
  const preview = await opening;
  assert.ok(p.generic && !p.hasClassic);
  assert.throws(() => p.classic());
  preview.commit();
  assert.ok(p.hasClassic && !p.generic);
  assert.deepEqual(p.dump(), seedProject);
  p.fresh().commit();
  p.classic().commit();
  assert.deepEqual(p.dump(), seedProject);
});

test('随档旧底本原样重开，不混用公开模板，也不猜测缺失底本', async t => {
  // 让合成私有底本也与公开库共用版本号，确保只按摘要区分。
  const old = {
    revision:classic.revision, ids:[205,329], nodes:[{n:205,name:'甲'}, {n:329,name:'乙'}], edges:[],
    rules:{decisions:[],readings:[]},
  };
  const pair = {a:205,b:329,t:'对照',quote:'',src:''};
  const newer = {...old, comparisons:[pair]};
  t.after(() => {
    globalThis.__JF_V049_DIGEST__ = legacyDigest;
    globalThis.__JF_V052_DIGEST__ = previousDigest;
  });
  globalThis.__JF_V049_DIGEST__ = digest(old);
  globalThis.__JF_V052_DIGEST__ = digest(newer);
  for (const catalog of [old, newer]) {
    const prior = createProject(catalog);
    prior.apply(note(205,'原注'));
    prior.apply({type:'editComparison',before:catalog===old?null:{a:205,b:329},edge:{...pair,quote:'对读'}});
    prior.apply({type:'zoneCreate',board:'group:205',name:'合读',color:'jade',ids:[205,329]});
    prior.apply({type:'moveMany',board:'group:205',look:'A',coords:{205:[1,2]}});
    const saved = {...prior.dump(),catalog};
    for (const base of [null,classic]) {
      const p = await createLibrary(base);
      await open(p,structuredClone(saved));
      assert.deepEqual(p.dump(),saved);
      assert.equal(p.privateCatalog,true);
      assert.equal(p.view().comparisons[0].quote,'对读');
      assert.equal(p.hasClassic,base!==null);
      await assert.rejects(p.inspect(prior.dump()),/底本/);
      assert.deepEqual(p.dump(),saved);
      const n = p.apply(create('丙'));
      assert.equal(n,10000);
      p.apply({type:'labelPin',board:'group:205',look:'A',n:205,offset:[-16,22]});
      const edited = p.dump();
      assert.deepEqual(edited.boards['group:205'].labelPins,{'A-205':[-16,22]});
      assert.ok(p.undo() && p.undo());
      assert.deepEqual(p.dump(),saved);
      await open(p,JSON.parse(JSON.stringify(edited)));
      assert.deepEqual(p.dump(),edited);
      assert.ok(!p.canUndo() && !p.canRedo());
      if (base) {
        p.classic().commit();
        assert.equal(p.privateCatalog,false);
        assert.deepEqual(p.dump(),seedProject);
      } else assert.throws(() => p.classic());
    }
  }
});

test('空白库、经典库及同模板的独立文件不共用编辑历史，代理始终指向当前工程', async () => {
  const p = await createLibrary(classic);
  const {view, apply, source, undo, redo, dump} = p;
  assert.equal(p.base.ids.length, 625);
  assert.equal(view().nodes.length, 625);
  assert.deepEqual(dump(), seedProject);
  apply(note(3, '第一份'));
  const a = dump(), id = p.libraryId;
  p.fresh().commit();
  assert.notEqual(p.libraryId, id);
  assert.ok(p.generic && p.hasClassic);
  assert.deepEqual([p.base.ids, p.base.nodes, p.base.edges, view().catalog], [[], [], [], []]);
  assert.equal(source(3), undefined);
  assert.ok(!undo() && !redo());
  assert.equal(apply(create('甲')), 10000);
  const blank = dump();
  assert.equal(blank.revision, 'jf-free-v1');
  assert.ok(!Object.hasOwn(blank, 'catalog'));
  p.fresh().commit();
  assert.equal(apply(create('乙')), 10000);
  const b = dump();
  for (const file of [blank, b, a, a, seedProject]) {
    const before = p.libraryId;
    await open(p, file);
    assert.notEqual(p.libraryId, before);
    assert.ok(!p.canUndo() && !p.canRedo());
    assert.deepEqual(dump(), file);
  }
  apply(note(3, '另一份'));
  p.classic().commit();
  assert.deepEqual(dump(), seedProject);
  assert.ok(!undo());
});

test('两个库都保留方笺、手动层级、二维三维偏移、个人关系、方群和操作记录', async () => {
  for (const base of [null, classic]) {
    const p = await createLibrary(base);
    const a = p.apply(create('甲')), b = p.apply(create('乙'));
    p.apply({type:'pointOffset', kind:'flat', n:a, x:35.5, y:12});
    p.apply({type:'pointOffset', kind:'space', n:b, x:-5, y:-8});
    p.apply({type:'editRelation', before:null, edge:{a,b,t:'加味',quote:'引文',src:'手记',tag:'试加'}});
    p.apply({type:'setGroups', settings:{entries:[{id:'group:1',label:'自选',ids:[b,a],deleted:false}],order:['group:1']}});
    const file = p.dump(), q = await createLibrary(null);
    for (const key of ['notes','eyes','levels','offsets','relationEdits','groupSettings','logs']) assert.ok(file[key]);
    await open(q, JSON.parse(JSON.stringify(file)));
    assert.deepEqual(q.dump(), file);
    assert.deepEqual(q.view(), p.view());
    assert.equal(q.generic, base === null);
    assert.equal(q.apply(create('丙')), 10002);
    assert.ok(q.undo());
    assert.deepEqual(q.dump(), file);
    assert.ok(!q.undo());
  }
});

test('预检拒绝伪造底本、非法字段及损坏数据，保持当前库和重做栈', async () => {
  const p = await createLibrary(classic);
  p.apply(note(3, '保留'));
  p.apply(note(3, '可重做'));
  p.undo();
  const before = p.dump(), id = p.libraryId;
  for (const file of [
    null, {schema:3}, {...before, catalog:null},
    {...before, catalog:{...classic, rules:{}}}, {...before, catalog:{...classic, injected:1}},
    {...before, extra:true}, {...before, revision:'jf-free-v1'},
    {...before, offsets:{flat:{3:[0,Infinity]},space:{}}},
    {...before, workspace:{...before.workspace, ids:[1,1]}},
  ]) await assert.rejects(p.inspect(file));
  assert.equal(p.libraryId, id);
  assert.deepEqual(p.dump(), before);
  assert.ok(p.canUndo() && p.redo());
  assert.equal(p.view().notes[3], '可重做');
  const stale = await p.inspect(before);
  p.fresh().commit();
  assert.throws(stale.commit, /已切换/);
  assert.ok(p.generic);
});
