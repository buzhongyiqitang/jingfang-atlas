# 维护者发布步骤

推送仓库只会触发构建检查，不会创建 GitHub Release，也不会启用 Pages。请先在一个没有个人工程的干净副本上打包。这个版本的资料范围见[数据说明](../data/README.md)。发布者应在公开前确认代码、方目及整理资料的发布权限。

## 准备附件

下面是从干净源码生成四个附件的方式。需在 Windows x64 上有 Node.js、npm、Edge 和[桌面构建环境](windows.md)，并参照 [Android 构建说明](../android/README.md) 配置 SDK 和签名环境。不要上传密钥或口令。`delivery` 是仓库外新目录，已存在时停止。

```powershell
$ErrorActionPreference = 'Stop'
npm.cmd ci --ignore-scripts
if ($LASTEXITCODE) { throw 'npm ci failed' }
npm.cmd run check
if ($LASTEXITCODE) { throw 'check failed' }
node scripts/windows.mjs
if ($LASTEXITCODE) { throw 'Windows build failed' }
$out = (New-Item -ItemType Directory -Path ../delivery).FullName
node scripts/android.mjs
if ($LASTEXITCODE) { throw 'Android build failed' }
Copy-Item dist/jingfang-atlas-1.2.0.apk $out
Copy-Item dist/index.html (Join-Path $out 'jingfang-atlas-1.2.0.html')
Compress-Archive -LiteralPath 'dist/index.html','dist/editor.html','dist/reader.html','dist/经典经方库.jfgraph' -DestinationPath (Join-Path $out 'jingfang-atlas-1.2.0-web.zip')
Compress-Archive -LiteralPath 'dist/windows/方剂图谱 1.2.0.exe','dist/windows/经典经方库.jfgraph','dist/windows/WebView2-LICENSE.txt','dist/windows/WebView2-NOTICE.txt' -DestinationPath (Join-Path $out 'jingfang-atlas-1.2.0-windows-x64.zip')
```

## 发布和复检

1. 分别在新目录解压并试用两种 ZIP。只发布上面列出的文件。不要把已运行过的桌面目录打包，里面可能含有草稿、最近路径或个人工程。
2. 安卓版要沿用包名和发布证书。按 [Android 升级步骤](../android/README.md#从-110-覆盖升级)检查 1.1.0 覆盖安装至 1.2.0（`10200`），确认测试批注保留、工程能经系统文件选择器另存并重新打开。不要分发 CI 临时证书签出的测试包。
3. 在 GitHub 打开 **Releases → Draft a new release**。选择或新建 `v1.2.0` 标签，指向已检查的提交。标题填「方剂图谱 1.2.0」。
4. 附上 `jingfang-atlas-1.2.0.apk`、`jingfang-atlas-1.2.0.html`、`jingfang-atlas-1.2.0-web.zip`、`jingfang-atlas-1.2.0-windows-x64.zip` 和四者的 SHA-256 校验清单。核对名称与[首页](../README.md)一致，再选择 **Publish release**。
5. 以读者身份从 Assets 下载 HTML，打开后查麻黄汤。点开演化链，单击大青龙汤，确认中心不变，方笺随之更新。

若另开 GitHub Pages，按首页指引手动运行部署。部署目录只取 CI 干净构建的 `dist`。Pages 与 Releases 互相独立，不能用其中一个代替另一个。
