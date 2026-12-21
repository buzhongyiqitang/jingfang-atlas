# 方剂图谱 Android 版

这套原生壳把 `dist/index.html` 作为唯一内置页面加载。包名为
`com.buzhongyiqitang.jingfang`，版本 `1.2.0`（versionCode `10200`）。页面只从
`https://appassets.androidplatform.net/assets/index.html` 打开，原生 WebView 拒绝
网络、文件 URL、混合内容、地理位置和外部协议，不申请任何 Android 权限。

运行需要 Android 8.0（API 26）或更高版本，推荐使用 124 或更高版本的系统 WebView。
应用不会联网更新 WebView。请先在系统中完成更新，再离线使用。

## 构建已签名 APK

在 Windows、Linux 或 macOS 安装 Node.js ≥ 22.14、JDK 21、Android SDK Platform 35
和 Build Tools 35.0.0。不需要 Gradle、额外 Android 项目或手工安装 npm 全局包。

| 环境变量 | 设置 |
| --- | --- |
| `ANDROID_SDK_ROOT` 或 `ANDROID_HOME` | SDK 根目录，前者优先 |
| `ANDROID_COMPILE_SDK` | 可选，`35` 或 `36`。默认优先使用 35，否则查找 36；targetSdk 固定为 35 |
| `ANDROID_BUILD_TOOLS_VERSION` | 可选，默认 `35.0.0` |
| `JAVA_HOME` | 推荐指向 JDK 21。未设置时从 PATH 查找 `java`、`javac` 和 `jar` |

构建不会创建密钥。签名材料必须由调用环境提供：

```text
JF_KEYSTORE       密钥库路径
JF_KEY_ALIAS      别名
JF_STORE_PASS     密钥库密码
JF_KEY_PASS       私钥密码
```

在项目根目录先运行 `npm ci` 安装前端依赖。用本机凭据管理器或 CI 的受保护变量提供签名参数，
不要将密码写进仓库、命令历史或构建日志。首次发布后妥善保管密钥；覆盖更新必须使用同一签名。

```bash
npm run build:android
```

此命令先生成离线页面，再执行 `node scripts/android.mjs`。如果已生成同版本的页面，
也可仅在第二步注入签名变量并单独运行该脚本。脚本只经 `apksigner` 的 `env:` 选项传递密码。
缺少任一签名变量时，Android 脚本会在读取 SDK 前退出。签名及对齐验证通过后，才替换
`dist/jingfang-atlas-1.2.0.apk` 并打印该文件的 SHA-256。

## 页面与原生接口

`web/android.mjs` 只在原生来源且存在 `window.JingfangAndroid.save` 时启用：

```js
window.JingfangAndroid.save(id, filename, utf8JsonText);
```

`id` 只能包含 ASCII 字母、数字、下划线和短横线，长度 1–64；文件名只允许
`.jfgraph` 或 `.json`，文件上限 24 MiB。原生打开系统 `ACTION_CREATE_DOCUMENT`，
写入后关闭流并从同一个 `content://` URI 回读，逐字节比较 UTF-8 内容。
调用 `save` 前先注册监听器，按请求 ID 匹配结果：

```js
window.addEventListener('jf-native-save', event => {
  // event.detail = { id, status: 'ok' | 'cancel' | 'error', message }
});
```

取消、无效 URI、写入失败、回读不一致都不会报告 `ok`，网页会保留未保存状态。打开
工程仍由 `<input type="file">` 触发 Android `onShowFileChooser`，仅接受系统返回的
`content://` URI；具体工程格式校验仍在 `web/files.mjs`。

草稿不经过原生桥。`web/android.mjs` 使用 WebView 的 IndexedDB 数据库
`jingfang-workspace`，保留最近一次提交的工程、界面状态和未保存标记。保存成功只清除
对应版本的未保存标记，不删除本机工程。重开时先校验再恢复。清除应用数据或卸载应用会
删除本机草稿，尚未提交的表单也不在草稿中；请定期把工程另存到本机文档目录。

`src/phone.mjs` 的同步返回键钩子签名如下：

```ts
type AndroidBack = () => 'handled' | 'dirty' | 'exit'; // window.jfAndroidBack
```

`handled` 表示页面已经处理菜单或弹窗；`exit` 直接退出；其他返回值由原生弹出
“还有修改未保存”确认框。没有钩子时按 `dirty` 处理。系统安全区、挖孔和输入法边距
由 Activity 的 WindowInsets 处理，清单默认 `sensorLandscape` 与 `adjustResize`。

## 检查

不运行整包构建也可以独立检查。以下 PowerShell 示例使用 JDK 21 和 SDK 35：

```powershell
node --check scripts/android.mjs
$sdk = if ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { $env:ANDROID_HOME }
$out = Join-Path $env:TEMP 'jingfang-javacheck'
& "$env:JAVA_HOME\bin\javac.exe" --release 11 -encoding UTF-8 -Werror -Xlint:all `
  -classpath "$sdk\platforms\android-35\android.jar" `
  -d $out android\src\Document.java android\src\MainActivity.java android\test\DocumentTest.java
& "$env:JAVA_HOME\bin\java.exe" -classpath $out com.buzhongyiqitang.jingfang.DocumentTest
```

测试覆盖文件名、MIME、回读内容相同、截断、尾部超长和中途字节变化。
[Android CI](../.github/workflows/android.yml) 仅用临时测试证书和空白模拟器。
[模拟器测试](../tests/emulator.py) 检查安装版本、横屏、搜索和桂枝汤方解，通过系统文件选择器
保存工程，比对随包底本并重新打开。它不使用发布密钥，也不能代替跨版本覆盖安装测试。

## 从 1.1.0 覆盖升级

先将重要工程另存到文档目录。升级时直接安装同一签名的新版 APK，**不要卸载旧版或清除应用数据**。
若安装提示签名冲突，请核对安装包来源和签名，不要通过卸载来解决。

验收时，在已有 1.1.0（versionCode `10100`）的专用测试设备上提交一条测试批注，
退出后确认能恢复。只连接这台设备，使用 Android Platform Tools 执行：

```bash
adb install -r dist/jingfang-atlas-1.2.0.apk
adb shell dumpsys package com.buzhongyiqitang.jingfang
adb shell am start -W -n com.buzhongyiqitang.jingfang/.MainActivity
```

确认 `versionName=1.2.0`、`versionCode=10200`，原批注仍在，且未改写的桂枝汤方解可完整阅读。
页面加载后运行 `adb shell uiautomator dump /sdcard/jingfang-ui.xml`，再用
`adb pull /sdcard/jingfang-ui.xml` 查看系统可访问性树。节点取决于 WebView 版本与
屏幕宽度，可查看“松墨画布”“保存工程”等可见文字或辅助说明。请只在测试数据上导出界面。

1. 飞行模式下冷启动，检查横屏两侧旋转、挖孔避让、键盘弹出与收起。
2. 修改工程并取消保存，检查未保存标记与退出提醒。重开后确认最近提交的内容仍在。
3. 另存 `.jfgraph` 至本机目录，重新打开比对内容。导出 JSON 备份不应清除未保存标记。
4. 若启动失败、渲染进程崩溃或反复检查仍未就绪，按照原生提示检查空间并更新系统
   WebView 或 Chrome。不要通过清除应用数据排查，以免丢失本机草稿。
