# 方剂图谱 1.2.0 · Windows 轻量版

运行环境：Windows 10 / 11 x64、.NET Framework 4.8 或更高版本、[Microsoft Edge WebView2 Evergreen 运行时](https://developer.microsoft.com/microsoft-edge/webview2/#download) 141 或更高版本。轻量包不附浏览器引擎；缺少时请安装微软的 Evergreen Standalone Installer（x64）。运行程序无需 Node.js、Visual Studio 或 WebView2 SDK。

将整个包解压到本机可写的新目录，双击 `方剂图谱 1.2.0.exe`。不要从压缩包、网络共享或符号链接中直接运行。`经典经方库.jfgraph` 与程序同级，作为只读底本；缺失或字节校验不符时，程序提供空白工作区。要保存改动，请另存个人工程，不要覆盖底本。

升级前先在旧版另存个人工程，关闭旧版并保留原目录。新版不会自动读取其他目录的草稿。用 `Ctrl+O` 打开工程副本，核对批注及个人修改后再另存。只有旧版草稿时，可在工程菜单中选择“从文件导入旧版草稿副本…”，打开备份的 `Data/draft.json` 或 `Data/draft.json.bak`。

## 从源码构建

在 Windows 上安装 Node.js 22.14 或更高版本，打开项目根目录的 PowerShell：

```powershell
npm ci
npm run build
node scripts/windows.mjs
```

后两步也可合并为 `npm run build:windows`。桌面构建使用 .NET Framework 自带的 `Framework64\v4.0.30319\csc.exe`，读取 `build/ui/` 中的 `index.html`、`app.js`、`app.css` 和 `dist/经典经方库.jfgraph`。如底本不匹配、目录内混有用户文件或 SDK 校验失败，先核实原因，不要删除个人数据。

构建成功后，`dist/windows/` 下应只有以下四项：

```text
方剂图谱 1.2.0.exe
经典经方库.jfgraph
WebView2-LICENSE.txt
WebView2-NOTICE.txt
```

第三、四项是 SDK 原包的许可及第三方通知，发布二进制时须原样保留。不要把测试报告、截图、个人数据、SDK 目录或浏览器引擎打进轻量包。

### 无法在线恢复 SDK 时

[SDK 恢复脚本](../native/webview2.mjs) 从 NuGet 下载 [Microsoft.Web.WebView2 1.0.3537.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3537.50)，在内存中验证包的大小和 SHA-256，再提取三项组件和两份文本。固定包 SHA-256：`5ea526bbd728adda0da4d31219267e96460494a427e4894c4e09d9f320f4b9aa`。

也可将这个版本的官方 `.nupkg` 当作 ZIP 解压，在已完成前端构建的项目根目录设置 `WEBVIEW2_SDK`。例如，使用已有的 NuGet 本地缓存：

```powershell
$env:WEBVIEW2_SDK = Join-Path $env:USERPROFILE '.nuget\packages\microsoft.web.webview2\1.0.3537.50'
node scripts/windows.mjs
```

该变量指向含 `lib/net462/`、`runtimes/win-x64/native/`、`LICENSE.txt` 和 `NOTICE.txt` 的 SDK 根目录，不是 Evergreen 的安装目录。指定后不联网恢复 SDK；文件缺失或 SHA-256 不符时直接失败。两种方式都逐一核对 Core、WinForms、x64 Loader、许可和通知的原始字节。

## 验证带库和无库启动

在可交互的 Windows 桌面上运行以下 PowerShell。两次自检使用独立副本，不移动发布目录内的方库，也不读取日常草稿。

```powershell
$ErrorActionPreference = 'Stop'
$test = Join-Path $env:TEMP ('jingfang-' + [guid]::NewGuid().ToString('N'))
foreach ($kind in 'full', 'empty') {
    $dest = New-Item -ItemType Directory -Force -Path (Join-Path $test $kind)
    Copy-Item 'dist/windows/方剂图谱 1.2.0.exe','dist/windows/WebView2-*.txt' $dest.FullName
    $full = $kind -eq 'full'
    if ($full) { Copy-Item 'dist/windows/经典经方库.jfgraph' $dest.FullName }
    $exe = Join-Path $dest.FullName '方剂图谱 1.2.0.exe'
    $proc = Start-Process -FilePath $exe -ArgumentList '--self-check' -Wait -PassThru
    $report = Get-Content (Join-Path $dest.FullName 'self-check.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $report | Select-Object ok, version, runtime, runtimeVersion, classic, nodes, wires, error
    if ($proc.ExitCode -ne 0 -or !$report.ok -or $report.classic -ne $full) { throw "自检失败：$kind" }
}
```

`--self-check` 仅接受一个参数，退出码 `0` 表示该模式检查通过。自检还核对页面就绪、版本 `V1.2.0`、缩放比例与截图尺寸，在程序旁写入 `self-check.json`，成功截图时写入 `self-check.png`。带库应为 `classic=true`、625 个节点和 1074 条连线；无库应为 `classic=false`、节点和连线均为 0。**只看退出码无法区分空白工作区与完整方库。**

## 数据和常见问题

- 日常使用时，`Data/` 保存草稿、前一份草稿副本、最近工程记录及运行组件；`Projects/` 是默认工程目录。更新程序前先关闭窗口、备份两个目录以及另存到其他位置的工程。不要将日常目录直接用于构建或分发。
- 如提示引擎或用户数据目录被覆盖，请检查当前进程环境中的 `WEBVIEW2_BROWSER_EXECUTABLE_FOLDER`、`WEBVIEW2_USER_DATA_FOLDER` 和 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`。宿主只接受安装在系统标准位置的 Evergreen 稳定版，且要求使用当前副本的独立数据目录。
- 如果预期带库但检查得到 `classic=false`，请从同一次构建重新复制原始方库，保留文件名和字节内容，确认文件及其父目录都没有使用链接。不要用文本编辑器重新保存方库。
