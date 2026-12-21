import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {basename, join} from 'node:path';
import {inflateRawSync} from 'node:zlib';

const version = '1.0.3537.50';
const packageName = `microsoft.web.webview2.${version}.nupkg`;
const url = `https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${version}/${packageName}`;
const cdn = `https://globalcdn.nuget.org/packages/${packageName}`;
const packageBytes = 8957746;
const packageHash = '5ea526bbd728adda0da4d31219267e96460494a427e4894c4e09d9f320f4b9aa';
const files = new Map([
  ['lib/net462/Microsoft.Web.WebView2.Core.dll', 'e6c517412c245c0f0d65fc494d4f7bf883eba3cfd7023c3f66cc1fe774ec0a22'],
  ['lib/net462/Microsoft.Web.WebView2.WinForms.dll', '362ede7adc427ff631cd313418d6d331c01eb1f7874a5ca54911130739792145'],
  ['runtimes/win-x64/native/WebView2Loader.dll', '2f965e10aed3b356a408978a0e6d74eb86e3e722dd008fa9ad39f68884479e85'],
  ['LICENSE.txt', '0af8f1b807512aae39c2ac1aa4d0cae65cabecb6fd554b8439a5162a0d6eca55'],
  ['NOTICE.txt', '106423785c5b7eba0a8e61d1837f2132e9c828e20ad530f565d981c1df60dd90'],
]);
const sha256 = data => createHash('sha256').update(data).digest('hex');

async function download() {
  const get = endpoint => fetch(endpoint, {redirect: 'error', signal: AbortSignal.timeout(60000)});
  // 仅连接失败时尝试 NuGet 官方 CDN；收到异常内容则立即失败。
  const response = await get(url).catch(() => get(cdn));
  if (!response.ok) throw Error(`NuGet HTTP ${response.status}`);
  const chunks = [];
  let total = 0;
  for await (const part of response.body) {
    total += part.length;
    if (total > packageBytes) throw Error('NuGet 包超过预期长度');
    chunks.push(part);
  }
  const archive = Buffer.concat(chunks);
  if (total !== packageBytes || sha256(archive) !== packageHash) throw Error('NuGet 包长度或 SHA-256 不匹配');
  return archive;
}

// 只读上面已核验的固定 NuGet 包（无注释的 ZIP32），不将包内路径传给文件系统。
function extract(archive) {
  const entries = new Map();
  const end = archive.length - 22;
  if (archive.readUInt32LE(end) !== 0x06054b50) throw Error('NuGet 包尾无效');
  for (let at = archive.readUInt32LE(end + 16); at < end;) {
    if (archive.readUInt32LE(at) !== 0x02014b50) throw Error('NuGet 文件目录无效');
    const length = archive.readUInt16LE(at + 28);
    const name = archive.toString('utf8', at + 46, at + 46 + length);
    if (files.has(name)) {
      const local = archive.readUInt32LE(at + 42);
      const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
      const bytes = archive.subarray(start, start + archive.readUInt32LE(at + 20));
      const method = archive.readUInt16LE(at + 10);
      if (![0, 8].includes(method) || entries.has(name)) throw Error(`SDK 包条目异常：${name}`);
      entries.set(name, method === 8 ? inflateRawSync(bytes) : bytes);
    }
    at += 46 + length + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32);
  }
  return entries;
}

export async function loadSdk(folder = process.env.WEBVIEW2_SDK) {
  let entries;
  if (!folder) {
    try { entries = extract(await download()); }
    catch (error) {
      throw Error(`获取 WebView2 SDK ${version} 失败：${error.message}。可设置 WEBVIEW2_SDK 指向已解压的官方包。`);
    }
  }
  const sdk = new Map();
  for (const [name, digest] of files) {
    let data;
    try { data = folder ? readFileSync(join(folder, name)) : entries.get(name); }
    catch { throw Error(`无法从 WEBVIEW2_SDK 读取 ${name}，需要完整的 ${version} SDK。`); }
    if (!data || sha256(data) !== digest) throw Error(`WebView2 SDK ${version} SHA-256 校验失败：${name}`);
    sdk.set(basename(name), data);
  }
  return sdk;
}
