import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {join, relative, resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {loadSdk} from '../native/webview2.mjs';
import {classic, seedProject, seedBytes, seedDigest, seedName} from './seed.mjs';

const root = resolve(import.meta.dirname, '..');
const exe = '方剂图谱 1.2.0.exe';
const dist = join(root, 'dist');
const out = join(dist, 'windows');
const notices = ['LICENSE.txt', 'NOTICE.txt'];
const read = (...parts) => readFileSync(join(root, ...parts));
const hash = data => createHash('sha256').update(data).digest('hex');

function seedInfo() {
  assert.equal(seedName, '经典经方库.jfgraph');
  assert.equal(Object.keys(seedProject).at(-1), 'catalog', 'catalog 必须是工程的尾字段');
  const catalog = Buffer.from(JSON.stringify(classic));
  const bytes = Buffer.from(seedBytes);
  assert.equal(hash(catalog), seedDigest, '底本摘要不符');
  assert.ok(bytes.equals(Buffer.from(JSON.stringify(seedProject))), '工程字节与底本不符');
  assert.ok(read('dist', seedName).equals(bytes), 'dist 方库与底本不符，请核实后重新运行 npm run build');
  const offset = bytes.length - catalog.length - 1;
  assert.ok(offset > 0 && bytes.subarray(offset, -1).equals(catalog), '底本数据区间不符');
  // 运行时先校验整个工程，再截取固定的 UTF-8 字节区间，不解析外部 JSON。
  return `namespace JingFang {
    internal static class SeedInfo {
        internal const string Name = "${seedName}";
        internal const string Digest = "${hash(bytes)}";
        internal const int Bytes = ${bytes.length}, Offset = ${offset}, Count = ${catalog.length};
    }
}
`;
}

function checkOutput() {
  if (!existsSync(out)) return;
  if (!lstatSync(out).isDirectory()) throw Error('dist/windows 必须是实际目录');
  const expected = [exe, seedName, ...notices.map(f => 'WebView2-' + f)];
  for (const name of readdirSync(out)) {
    const path = join(out, name);
    if (!expected.includes(name) || !lstatSync(path).isFile() ||
        (name === seedName && !readFileSync(path).equals(seedBytes))) {
      throw Error('dist/windows 内有额外内容或改动过的方库，请先移走整个目录并保留个人文件。');
    }
  }
}

function compile(compiler, stage, sdk, ui, info) {
  // 使用项目相对路径，避开 Framework csc 将斜杠、逗号解释为选项分隔符的问题。
  const file = name => relative(root, join(stage, name));
  const args = ['/nologo', '/utf8output', '/codepage:65001', '/target:winexe', '/platform:x64', '/optimize+', '/debug-',
    '/out:' + file(exe), '/win32manifest:' + join('native', 'app.manifest'), '/win32icon:' + join('assets', 'jingfang.ico')];
  for (const ref of ['System', 'System.Core', 'System.Web.Extensions', 'System.Drawing', 'System.Windows.Forms']) {
    args.push(`/reference:${ref}.dll`);
  }
  for (const [name, bytes] of [...ui, ...sdk]) {
    if (notices.includes(name)) {
      writeFileSync(join(stage, 'WebView2-' + name), bytes);
      continue;
    }
    if (name.startsWith('Microsoft.Web.WebView2.')) {
      writeFileSync(join(stage, name), bytes);
      args.push('/reference:' + file(name));
    }
    writeFileSync(join(stage, name + '.gz'), gzipSync(bytes, {level: 9}));
    args.push(`/resource:${file(name + '.gz')},JingFang.${name}.gz,private`);
  }
  writeFileSync(join(stage, 'SeedInfo.cs'), info);
  writeFileSync(join(stage, seedName), seedBytes);
  for (const name of ['Program.cs', 'AtlasWindow.cs', 'LocalResources.cs', 'ProjectFiles.cs']) args.push(join('native', name));
  const result = spawnSync(compiler, [...args, file('SeedInfo.cs')], {cwd: root, stdio: 'inherit', windowsHide: true});
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(`Windows 编译失败：csc 返回 ${result.status}`);
}

async function main() {
  if (process.platform !== 'win32') throw Error('Windows 桌面构建需要 Windows x64 和 .NET Framework 4.8');
  const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  if (!existsSync(compiler)) throw Error('缺少 .NET Framework x64 C# 编译器，请安装 .NET Framework 4.8');
  const ui = ['index.html', 'app.js', 'app.css'].map(name => {
    const data = read('build', 'ui', name);
    if (!data.length) throw Error(`前端文件为空：${name}`);
    return [name, data];
  });
  const info = seedInfo();
  checkOutput();
  const sdk = await loadSdk();
  const stage = mkdtempSync(join(root, 'build', 'win-'));
  try {
    compile(compiler, stage, sdk, ui, info);
    checkOutput();
    mkdirSync(out, {recursive: true});
    for (const name of [...notices.map(f => 'WebView2-' + f), seedName, exe]) {
      renameSync(join(stage, name), join(out, name));
    }
    console.log(`dist/windows/${exe} · SHA-256 ${hash(readFileSync(join(out, exe)))}`);
  } finally {
    rmSync(stage, {recursive: true, force: true, maxRetries: 3});
  }
}

try { await main(); }
catch (error) {
  console.error(error.code === 'ENOENT' ? '缺少构建输入。请先在项目根目录运行 npm run build。' : error.message);
  process.exitCode = 1;
}
