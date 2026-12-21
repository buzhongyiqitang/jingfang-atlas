import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {seedName, seedBytes} from '../scripts/seed.mjs';

const dist = new URL('../dist/',import.meta.url);
const seed = await readFile(new URL(seedName,dist));
assert.ok(seed.equals(seedBytes),'发行库应与构建时的模板字节一致');
const {catalog} = JSON.parse(seed);
const {collections,nodes,edges,comparisons} = catalog;
const browser = await chromium.launch(process.env.BROWSER_PATH
  ? {executablePath:process.env.BROWSER_PATH} : {channel:'msedge'});
const errors = [];

async function start(file) {
  const page = await browser.newPage({offline:true,acceptDownloads:true,reducedMotion:'reduce',viewport:{width:1440,height:900}});
  page.setDefaultTimeout(10000);
  page.on('pageerror',e => errors.push(`${file}: ${e.message}`));
  page.on('request',r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
  await page.goto(new URL(file,dist).href);
  await page.locator('body[data-ready=true]').waitFor();
  assert.match(await page.title(),/方剂图谱.*1\.2\.0/);
  return page;
}

const q = s => page.locator(s);
const click = s => q(s).click();
const key = k => page.keyboard.press(k);
const frames = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
const node = n => `#stage .node[data-id="${n}"]`;
const card = async name => assert.equal(await q('#inspector h1').innerText(),name);
const wires = () => q('#stage .wire').evaluateAll(rows => rows.map(el => `${el.dataset.from}/${el.dataset.to}`).sort());
const pairKeys = list => list.map(e => `${e.a}/${e.b}`).sort();
const pos = () => q('#stage .node').evaluateAll(rows => Object.fromEntries(rows.map(el => [el.dataset.id,el.getAttribute('transform')])));

async function find(term,n) {
  await q('#query').fill(String(term));
  assert.equal(await q('#hits [aria-selected=true]').getAttribute('data-hit'),String(n),String(term));
  await key('Enter');
  await frames();
}

async function save() {
  const [download] = await Promise.all([page.waitForEvent('download'),click('.head-save')]);
  assert.match(download.suggestedFilename(),/\.jfgraph$/);
  const buffer = await readFile(await download.path());
  // 未修改的工程本来就没有圆点，必须等到 close 回调完成才可发出下一次打开命令。
  await page.evaluate(() => {
    window.downloadConfirmed = new Promise(resolve => {
      document.querySelector('#aux[open]').addEventListener('close', () => resolve(true), {once:true});
    });
  });
  await click('#accept');
  await page.evaluate(() => window.downloadConfirmed);
  await page.waitForFunction(() => !document.querySelector('#docName').textContent.includes('●'));
  return buffer;
}

async function open(name,buffer) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'),key('Control+o')]);
  await chooser.setFiles({name:name+'.jfgraph',mimeType:'application/json',buffer});
  await page.waitForFunction(name => document.querySelector('#docName').textContent===name,name);
}

async function checkLibrary() {
  assert.equal(await q('#stage .node').count(),625);
  await q('#bar [data-wiring]').selectOption('all');
  const painted = await q('#stage .wire').evaluateAll(rows => rows.filter(el =>
    el.getTotalLength()>0 && getComputedStyle(el.closest('.relation')).display!=='none' &&
    getComputedStyle(el).display!=='none' && getComputedStyle(el).visibility!=='hidden').length);
  assert.equal(painted,1074);
  assert.deepEqual(await wires(),pairKeys(edges));
  const keys = await q('#stage .comparison').evaluateAll(rows => rows.map(el => `${el.dataset.a}/${el.dataset.b}`).sort());
  assert.equal(keys.length,39);
  assert.deepEqual(keys,pairKeys(comparisons));
}

async function checkViews() {
  await find('201',201);
  const record=nodes.find(r=>r.n===201);
  await card(record.name);
  const pane=q('#inspector .sheet-content');
  for(const key of ['comp','original','root','eye','force','method','pattern','analysis']){
    const field=await pane.locator(`[data-field="${key}"]`).textContent();
    assert.ok(field.replace(/\s/g,'').includes(record[key].replace(/\s/g,'')),`初次打开缺少 ${key}`);
  }
  await find('3',3);
  const long=nodes.find(r=>r.n===3).analysis;
  assert.ok((await pane.innerText()).replace(/\s/g,'').includes(long.replace(/\s/g,'')),'方笺默认展开长方解');
  console.log('PASS 默认方笺八栏、原始组成数值与完整长方解');
  await key('Control+f');
  assert.ok(await q('#query').evaluate(e => document.activeElement===e));
  await q('#query').fill('无此方zz');
  await key('Enter');
  assert.match(await q('#hits').innerText(),/没有匹配/);
  await find('大青龙汤',162);
  await q(node(162)+'.active').waitFor();
  await card('大青龙汤');
  await find('麻黄汤',205);
  await card('麻黄汤');
  await click('#inspector [data-tab="关系"]');
  await click('#inspector [data-view-comparison="205/329"]');
  const sides = q('#pairView[open] article');
  const formulas = [205,329].map(n => nodes.find(r => r.n===n));
  assert.deepEqual(await sides.locator('h3').allTextContents(),formulas.map(r => r.name));
  for (const [i,formula] of formulas.entries()) {
    const distinct = sides.nth(i).locator('.pair-dose.distinct');
    assert.deepEqual(await distinct.allTextContents(),[i?'石膏48':'桂枝12']);
    assert.equal(await distinct.getAttribute('data-name'),i?'石膏':'桂枝');
    const contents=(await sides.nth(i).innerText()).replace(/\s/g,'');
    assert.ok(contents.includes(formula.comp)&&contents.includes(formula.original.replace(/\s/g,'')));
  }
  await key('Escape');
  await click('[data-view=orbit]');
  await find('麻杏甘石',329);
  await card('麻黄杏仁甘草石膏汤');
  await q('#lenses .ln-node[data-id="329"][aria-pressed=true]').waitFor();
  await click('#lenses [data-act=spatial]');
  await find('０２０５',205);
  await q('[data-strata-n="205"][aria-pressed=true]').waitFor({state:'attached'});
  const canvas = await q('.strata-canvas').boundingBox();
  await page.mouse.click(canvas.x+canvas.width/2,canvas.y+canvas.height/2,{button:'right'});
  assert.equal(await q('#menu .menuTitle').innerText(),'麻黄汤');
  await key('Escape');
  await click('[data-view=chain]');
  const state = () => q('#lenses .jf-lenses').evaluate(r => ({
    center:r.dataset.center, locked:r.dataset.locked, camera:r.querySelector('.ln-world').getAttribute('transform'),
    steps:[...r.querySelectorAll('select')].map(s => s.value), ids:[...r.querySelectorAll('.ln-node')].map(el => el.dataset.id),
  }));
  const select = n => click(`#lenses .ln-node[data-id="${n}"]`);
  await click('#lenses [data-act=out]');
  await frames();
  const stable = await state();
  assert.deepEqual([stable.center,stable.locked],['205','true']);
  for (const [n,name] of [[162,'大青龙汤'],[159,'小青龙汤'],[162,'大青龙汤']]) {
    await select(n); await card(name);
    assert.equal(await q('#lenses .ln-preview').getAttribute('data-id'),String(n));
    assert.deepEqual(await state(),stable);
  }
  await key('F2');
  assert.equal(await q('#formPanel [name=name]').inputValue(),'大青龙汤');
  await key('Escape');
  await key('Alt+ArrowUp');
  assert.match(await q('#quick .folio').innerText(),/大青龙汤/);
  await click('#qCancel');
  await click('#inspector [data-tab="批注"]');
  await click('#inspector [data-act=note]');
  await q('#aux textarea').fill('大青龙点读批注');
  await click('#accept');
  assert.equal(await q('#inspector .memo').innerText(),'大青龙点读批注');
  assert.deepEqual(await state(),stable);
  await select(205); await card('麻黄汤');
  await click('#inspector [data-tab="批注"]');
  assert.equal(await q('#inspector .memo').count(),0);
  await select(159); await click('#lenses [data-act=recenter]');
  assert.equal((await state()).center,'159');
  await click('#lenses [data-act=prev]');
  assert.equal((await state()).center,'205');
  await click('#lenses [data-act=lock]'); await select(162);
  assert.equal((await state()).center,'162');
  await click('#lenses [data-act=lock]'); await find(205,205);
  assert.equal((await state()).center,'205');
  await click('[data-view=map]'); await click('[data-view=chain]');
  assert.equal((await state()).locked,'true');
  await select(162); await click('[data-view=orbit]'); await key('Alt+ArrowLeft');
  await frames();
  assert.equal(await q('#lenses .ln-node[aria-pressed=true]').getAttribute('data-id'),'162');
  await card('大青龙汤');
  assert.equal((await state()).center,'205');
  await click('[data-view=map]');
}

async function group(n) {
  await click('#bar [data-act=families]');
  await click(`#families [data-scope="group:${n}"]`);
  await frames();
}

async function checkZoom() {
  const paths = () => q('#stage .region-wash').evaluateAll(rows => rows.map(el => el.getAttribute('d')));
  const labels = () => q('#stage .node').evaluateAll(rows => Object.fromEntries(rows.map(el => {
    const t = el.querySelector('text.name');
    return [el.dataset.id,[t.getAttribute('transform'),t.getAttribute('font-size'),t.textContent]];
  })));
  const camera = () => q('#stage .world').evaluate(el => {
    const m=el.transform.baseVal.consolidate().matrix;
    return [m.a,m.e,m.f];
  });
  assert.equal(collections.length,18);
  for (const {ids,label} of collections) {
    await group(ids[0]);
    const before = await paths(), initial = await labels(), start = await camera();
    assert.deepEqual(new Set(Object.keys(initial).map(Number)),new Set(ids),label);
    assert.ok(before.length>=2,label);
    for (const d of before) {
      assert.equal((d.match(/M/g)||[]).length,1,label);
      assert.match(d,/Z$/,label);
    }
    for (const [dx,dy] of [[35,19],[-163,98]]) {
      const previous = await camera();
      await page.mouse.move(505,427); await page.mouse.down({button:'middle'});
      await page.mouse.move(505+dx,427+dy,{steps:5}); await page.mouse.up({button:'middle'});
      await frames();
      assert.notDeepEqual(await camera(),previous,`${label} 应实际平移`);
      assert.deepEqual(await labels(),initial,`${label} 平移后方名改位`);
      assert.deepEqual(await paths(),before,`${label} 平移后区域变形`);
    }
    for (let i=0;i<6;i++) await page.mouse.wheel(0,-225);
    await frames();
    assert.ok((await camera())[0]>start[0],`${label} 应实际放大`);
    assert.deepEqual(await paths(),before,`${label} 放大后区域变形`);
    await key('Control+0'); await frames();
    assert.deepEqual(await camera(),start,label);
    assert.deepEqual(await paths(),before,label);
  }
}

async function checkAreas() {
  await group(113);
  const initial = await pos(), before = await wires();
  const rim = await q(node(115)+' .rim').boundingBox();
  await page.keyboard.down('Control');
  await page.mouse.click(rim.x+rim.width/2,rim.y+rim.height/2);
  await page.keyboard.up('Control');
  assert.deepEqual(await q('#stage .node.picked').evaluateAll(rows => rows.map(el => +el.dataset.id).sort()),[113,115]);
  await click('#multi [data-act=zoneNew]');
  await q('#aux [name=name]').fill('术枣对读');
  assert.match(await q('#areaCount').innerText(),/2 方/);
  await click('#accept');
  const title = q('#stage .zone-title');
  await title.waitFor();
  assert.deepEqual(await pos(),initial);
  assert.deepEqual(await wires(),before);
  await key('Control+z'); assert.equal(await title.count(),0);
  await key('Control+y'); assert.match(await title.textContent(),/术枣对读/);
  await key('Escape');
  const action = async text => {
    await click('#bar [data-act=zones]');
    await q('#menu button').filter({hasText:'术枣对读'}).click();
    await q('#menu button').filter({hasText:text}).click();
  };
  await action('折叠'); assert.equal(await q('#stage .zone.collapsed').count(),1);
  await action('展开'); assert.deepEqual(await pos(),initial);
  await action('解散区域'); await click('#accept');
  // 浏览器异步派发 dialog 的 close 事件，区域在该回调之后才从画布移除。
  await title.waitFor({state:'detached'});
  assert.equal(await title.count(),0);
  assert.deepEqual(await wires(),before);
  await key('Control+z'); await title.waitFor();
  await group(205); assert.equal(await title.count(),0);
  const buffer=await save(), saved=JSON.parse(buffer);
  assert.deepEqual(saved.boards['group:113'].zones[0].members.sort(),[113,115]);
  assert.equal(saved.notes[162],'大青龙点读批注');
  assert.deepEqual(saved.catalog,catalog);
  return buffer;
}

async function checkEditor() {
  assert.equal(await q('#stage .node').count(),0);
  await click('.start-library [data-act=create]');
  await q('#formPanel [name=name]').fill('试方甲');
  await click('#formPanel .save'); await q(node(10000)+'.picked').waitFor();
  await key('Alt+ArrowDown'); await click('#qNew');
  await q('#newName').fill('试方乙');
  assert.deepEqual(await q('#qType option').allTextContents(),['方干','加减','合方','对照']);
  assert.equal(await q('#qType').inputValue(),'加减');
  await click('#quick .relation-detail summary');
  await q('#quick [name=subtype]').selectOption('加味');
  await q('#qAck').check(); await click('#qSave');
  await q('#quick').waitFor({state:'detached'});
  assert.deepEqual(await wires(),['10000/10001']);
  await key('Control+z'); assert.equal(await q(node(10001)).count(),0);
  await key('Control+y'); assert.deepEqual(await wires(),['10000/10001']);
  const blank = await save(), data = JSON.parse(blank);
  assert.equal(data.revision,'jf-free-v1');
  assert.ok(!Object.hasOwn(data,'catalog') && !blank.includes('桂枝汤'));
  assert.deepEqual(data.workspace.created.map(r => r.name),['试方甲','试方乙']);
  assert.equal(data.relationEdits[0].edge.t,'加味');
  await open('经典经方库',seed); await checkLibrary();
  await open('自建副本',blank);
  assert.deepEqual(await wires(),['10000/10001']);
  assert.deepEqual(JSON.parse(await save()),data);
}

let page;
try {
  page = await start('index.html');
  await checkLibrary(); await checkViews();
  console.log('PASS 离线底本、搜索、四视图、并列对照和锁定点读');
  await checkZoom();
  const edited = await checkAreas();
  console.log('PASS 18 群稳定缩放、分区撤销重做、跨图隔离');
  await page.close();
  page = await start('editor.html');
  await checkEditor();
  await open('合读副本',edited); await group(113);
  assert.match(await q('#stage .zone-title').textContent(),/术枣对读/);
  assert.deepEqual(JSON.parse(await save()),JSON.parse(edited));
  assert.deepEqual(errors,[]);
  console.log('PASS 空白建方、连线、下载、跨库重开和数据往返');
} catch (error) {
  if (errors.length) console.error(errors);
  throw error;
} finally {
  await browser.close();
}
