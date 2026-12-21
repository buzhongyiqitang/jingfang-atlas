import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {classic, seedDigest, v100Digest, v110Digest, previousDigest, legacyDigest, seedName, seedBytes} from './seed.mjs';

const root = resolve(import.meta.dirname, '..');
const read = path => readFileSync(resolve(root, path), 'utf8').replace(/\r\n?/g, '\n');
const version = JSON.parse(read('package.json')).version;
const out = resolve(root,'dist'), desktop = resolve(root,'build/ui');
for (const folder of [out, desktop]) mkdirSync(folder,{recursive:true});
const template = read('src/index.html').replace('__BRANCH__', () => read('assets/branch.html'));
if (!template.includes(`V${version}`) || !template.includes('id="branch"')) throw Error('请检查页面版本和模板');

async function bundle(web) {
  const result = await build({
    absWorkingDir:root, entryPoints:['src/app.mjs'], outfile:'build/ui/app.js',
    write:false, bundle:true, minify:true, charset:'utf8', legalComments:'inline',
    format:'iife', target:'chrome124', platform:'browser', metafile:true,
    alias:{'@host':resolve(root, web?'web/host.mjs':'src/host.mjs')},
    define:{__JF_WEB__:String(web), __JF_SEED_DIGEST__:JSON.stringify(seedDigest), __JF_V100_DIGEST__:JSON.stringify(v100Digest), __JF_V110_DIGEST__:JSON.stringify(v110Digest),
      __JF_V049_DIGEST__:JSON.stringify(legacyDigest), __JF_V052_DIGEST__:JSON.stringify(previousDigest)}
  });
  if (Object.keys(result.metafile.inputs).some(file => /\.(json|jfgraph)$/i.test(file))) {
    throw Error('编辑器不能导入静态方库');
  }
  const asset = ext => result.outputFiles.find(f => f.path.endsWith(ext)).text.replace(/\r\n?/g,'\n');
  const js = asset('.js');
  const css = [read('assets/form.css'), asset('.css'), web ? read('assets/web.css') : ''].join('\n');
  if (result.outputFiles.length !== 2 || !js.includes(seedDigest) || /<\/style|@import\b|url\(\s*['"]?(?!data:|#)/i.test(css)) throw Error('存在未处理的外部资源');
  if (web && /<\/script|\bfetch\(|\.webview\b/i.test(js)) throw Error('离线包含不兼容的接口');
  return {js,css};
}

const native = await bundle(false);
writeFileSync(resolve(desktop,'index.html'),template);
writeFileSync(resolve(desktop,'app.js'),native.js);
writeFileSync(resolve(desktop,'app.css'),native.css);
writeFileSync(resolve(out,seedName),seedBytes);
const {js,css} = await bundle(true);
const hash = createHash('sha256').update(js).digest('base64');
const csp = `default-src 'none'; connect-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`;
const page = template
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]+>/, `<meta http-equiv="Content-Security-Policy" content="${csp}">`)
  .replace('<link rel="stylesheet" href="./app.css"><script defer src="./app.js"></script>',()=>`<style>${css}</style>`)
  .replace('文件与最近工程','文件与离线保存说明')
  .replace('title="保存工程  Ctrl+S" aria-label="保存工程"','title="下载工程副本  Ctrl+S" aria-label="下载工程"');
if (page.includes('src="./app.js"') || !page.includes(csp) || !page.includes('<style>')) throw Error('离线模板未完整替换');
for (const [file,db] of [['index.html',classic],['editor.html',null]]) {
  const data = JSON.stringify(db).replaceAll('<','\\u003c');
  const html = page.replace('</body>',()=>`<script id="catalog" type="application/json">${data}</script>\n<script>${js}</script></body>`);
  writeFileSync(resolve(out,file),html);
  console.log(file,Buffer.byteLength(html),'bytes');
}
await import('./reader-book.mjs');
console.log(`方剂图谱 ${version} · ${classic.nodes.length} 方 · ${classic.edges.length} 对关系 · ${classic.comparisons.length} 对并列对照`);
