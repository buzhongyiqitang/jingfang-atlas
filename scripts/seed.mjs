import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createProject} from '../domain/project.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
export const v100Catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
export const v100Digest = sha(JSON.stringify(v100Catalog));
assert.equal(v100Digest,'ab3c503c02d7ba7751d0c1b5fa87f22d479a560290006b31db14cab024d5cc67','1.0.0 公开底本不应被覆盖');
const analyses = JSON.parse(readFileSync(new URL('../data/explanations.json',import.meta.url),'utf8'));
export const classic = structuredClone(v100Catalog);
for(const [id,value] of Object.entries(analyses)) {
  const row=classic.nodes.find(r=>String(r.n)===id);
  assert(row && typeof value==='string' && value.trim() && value.length<=20000,`方解内容无效：${id}`);
  row.analysis=value.trim();
}
export const seedDigest = sha(JSON.stringify(classic));
// 兼容两代已经附带底本的个人工程。这里只保留摘要，不把旧底本发布到仓库。
export const legacyDigest = '1f9fdf9824cf6460d4a1ff7912cf67379da56f03919ebbe95db2aad83ea4dbd9';
export const previousDigest = '479d4e0f5fcc79c50e86289b705492b82524401c7904e33437e1108fe863c0b3';
export const seedName = '经典经方库.jfgraph';
const ids = new Set(classic.nodes.map(r => r.n));
const valid = n => Number.isSafeInteger(n) && ids.has(n);
assert.equal(ids.size, classic.nodes.length);
for (const list of [classic.edges, classic.comparisons]) {
  assert.equal(new Set(list.map(e => `${e.a}/${e.b}`)).size, list.length);
  assert.ok(list.every(e => valid(e.a) && valid(e.b) && e.a !== e.b));
}
assert.ok(classic.comparisons.every(e => e.a < e.b && e.t === '对照'));
assert.equal(new Set(classic.collections.map(g => g.id)).size, classic.collections.length);
for (const g of classic.collections) {
  assert.equal(g.id, `root:${g.ids[0]}`);
  assert.ok(g.ids.every(valid) && g.ids.length === new Set(g.ids).size);
  assert.deepEqual(classic.collectionSections[g.ids[0]].flatMap(s => s.members), g.ids);
}
export const seedProject = {...createProject({...classic, ids: [...ids]}).dump(), catalog: classic};
export const seedBytes = Buffer.from(JSON.stringify(seedProject));
