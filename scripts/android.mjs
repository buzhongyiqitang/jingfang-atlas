import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {join, relative, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const android = join(root, 'android');
const exe = name => process.platform === 'win32' ? `${name}.exe` : name;

function build() {
  const env = process.env;
  const signing = ['JF_KEYSTORE', 'JF_KEY_ALIAS', 'JF_STORE_PASS', 'JF_KEY_PASS'];
  if (signing.some(key => !env[key])) {
    throw Error('请通过环境变量提供 JF_KEYSTORE、JF_KEY_ALIAS、JF_STORE_PASS、JF_KEY_PASS。不生成密钥或未签名安装包。');
  }
  const home = env.ANDROID_SDK_ROOT || env.ANDROID_HOME;
  if (!home) throw Error('请设置 ANDROID_SDK_ROOT 或 ANDROID_HOME');
  const sdk = resolve(home);
  const api = env.ANDROID_COMPILE_SDK || (existsSync(join(sdk, 'platforms/android-35/android.jar')) ? '35' : '36');
  const tools = env.ANDROID_BUILD_TOOLS_VERSION || '35.0.0';
  if (!/^(35|36)$/.test(api) || !/^\d+\.\d+\.\d+(?:-\w+)?$/.test(tools)) throw Error('请检查 Android SDK 和 Build Tools 版本');
  const platform = join(sdk, `platforms/android-${api}/android.jar`);
  const bin = join(sdk, 'build-tools', tools);
  const aapt2 = join(bin, exe('aapt2'));
  const zipalign = join(bin, exe('zipalign'));
  const d8 = join(bin, 'lib/d8.jar');
  const signer = join(bin, 'lib/apksigner.jar');
  const jdk = name => env.JAVA_HOME ? resolve(env.JAVA_HOME, 'bin', exe(name)) : exe(name);
  for (const file of [platform, aapt2, zipalign, d8, signer]) {
    if (!existsSync(file)) throw Error(`缺少 SDK 文件：${relative(sdk, file)}`);
  }
  const {version} = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const manifest = join(android, 'AndroidManifest.xml');
  const xml = readFileSync(manifest, 'utf8');
  if (version !== '1.2.0' || !xml.includes(`android:versionName="${version}"`) ||
      !xml.includes('android:versionCode="10200"') || !xml.includes('package="com.buzhongyiqitang.jingfang"')) {
    throw Error('请核对 Android 清单的包名、版本号和版本代码');
  }
  const page = readFileSync(join(dist, 'index.html'));
  if (!page.includes(`V${version}`) || !page.includes('JingfangAndroid') || !page.includes('jf-native-save') ||
      !page.includes('jfAndroidBack') || !page.includes("script-src 'sha256-") || !page.includes('id="catalog"')) {
    throw Error('离线页面版本或原生接口不完整，请先运行 npm run build');
  }

  const target = join(dist, `jingfang-atlas-${version}.apk`);
  const buildRoot = join(root, 'build');
  mkdirSync(buildRoot, {recursive: true});
  const stage = mkdtempSync(join(buildRoot, 'android-'));
  const path = file => relative(stage, file);
  // 仅签名时传递密码；不经 shell、批处理、日志或临时配置文件。
  const clean = {...env};
  for (const name of signing) delete clean[name];
  function run(label, command, args, sign = false) {
    const child = spawnSync(command, args, {
      cwd: stage, windowsHide: true, stdio: sign ? 'ignore' : ['ignore', 'inherit', 'inherit'],
      env: sign ? {...clean, JF_STORE_PASS:env.JF_STORE_PASS, JF_KEY_PASS:env.JF_KEY_PASS} : clean
    });
    if (child.error || child.status !== 0) {
      throw Error(`${label} 失败（${child.error?.code ?? child.status ?? child.signal}）` +
        (sign ? '，请检查密钥库路径、别名及密码' : '，请检查 JDK 21、Android SDK 及上方输出'));
    }
  }
  try {
    for (const dir of ['classes', 'dex', 'assets']) mkdirSync(join(stage, dir));
    writeFileSync(join(stage, 'assets/index.html'), page);
    run('资源编译', aapt2, ['compile', '--dir', path(join(android, 'res')), '-o', 'res.zip']);
    run('资源链接', aapt2, ['link', '-I', path(platform), '--manifest', path(manifest),
      '-A', 'assets', '-o', 'base.apk', 'res.zip']);
    run('Java 编译', jdk('javac'), ['--release', '11', '-encoding', 'UTF-8', '-g:none',
      '-classpath', path(platform), '-d', 'classes', path(join(android, 'src/MainActivity.java')),
      path(join(android, 'src/Document.java'))]);
    run('类文件归档', jdk('jar'), ['--create', '--file', 'classes.jar', '--no-manifest', '-C', 'classes', '.']);
    run('D8', jdk('java'), ['-cp', path(d8), 'com.android.tools.r8.D8', '--release', '--min-api', '26',
      '--lib', path(platform), '--output', 'dex', 'classes.jar']);
    run('加入 DEX', jdk('jar'), ['--update', '--file', 'base.apk', '-C', 'dex', 'classes.dex']);
    run('zipalign', zipalign, ['-f', '4', 'base.apk', 'aligned.apk']);
    run('签名', jdk('java'), ['-jar', path(signer), 'sign', '--ks', resolve(env.JF_KEYSTORE),
      '--ks-key-alias', env.JF_KEY_ALIAS, '--ks-pass', 'env:JF_STORE_PASS', '--key-pass', 'env:JF_KEY_PASS',
      '--v4-signing-enabled', 'false', '--out', 'signed.apk', 'aligned.apk'], true);
    run('签名校验', jdk('java'), ['-jar', path(signer), 'verify', '--verbose', 'signed.apk']);
    run('最终对齐检查', zipalign, ['-c', '4', 'signed.apk']);
    renameSync(join(stage, 'signed.apk'), target);
    console.log(`${relative(root, target)} · SHA-256 ${createHash('sha256').update(readFileSync(target)).digest('hex')}`);
  } finally {
    rmSync(stage, {recursive:true, force:true, maxRetries:3});
  }
}

try { build(); } catch (error) {
  console.error(`Android 构建失败：${error.message}`);
  process.exitCode = 1;
}
