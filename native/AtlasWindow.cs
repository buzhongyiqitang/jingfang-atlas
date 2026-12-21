namespace JingFang
{
    using System;
    using System.Collections.Generic;
    using System.ComponentModel;
    using System.Drawing;
    using System.IO;
    using System.Runtime.InteropServices;
    using System.Text;
    using System.Threading.Tasks;
    using System.Windows.Forms;
    using Microsoft.Web.WebView2.Core;
    using Microsoft.Web.WebView2.WinForms;

    internal sealed class AtlasWindow : Form
    {
        [DllImport("user32.dll")]
        static extern uint GetDpiForSystem();
        [DllImport("user32.dll")]
        static extern uint GetDpiForWindow(IntPtr hwnd);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern IntPtr OpenProcess(uint access, bool inherit, uint id);
        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern bool QueryFullProcessImageName(IntPtr handle, uint flags, StringBuilder file, ref uint size);
        [DllImport("kernel32.dll")]
        static extern bool CloseHandle(IntPtr handle);

        static string BrowserImage(CoreWebView2 web)
        {
            var handle = OpenProcess(0x1000, false, web.BrowserProcessId);
            if (handle == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error());
            try
            {
                uint length = 32768;
                var name = new StringBuilder((int)length);
                if (!QueryFullProcessImageName(handle, 0, name, ref length)) throw new Win32Exception(Marshal.GetLastWin32Error());
                return Path.GetFullPath(name.ToString());
            }
            finally { CloseHandle(handle); }
        }

        sealed class MessageIn
        {
            public object id { get; set; }
            public string op { get; set; }
            public string name { get; set; }
            public string text { get; set; }
            public string token { get; set; }
            public int? index { get; set; }
            public bool @as { get; set; }
            public bool dirty { get; set; }
            public bool allow { get; set; }
        }

        const string Title = Program.Title;
        WebView2 view = new WebView2();
        readonly Timer timeout = new Timer();
        readonly LocalResources resources;
        readonly ProjectFiles files;
        readonly string folder, opening, mode;
        readonly bool testing;
        string runtimeVersion, phase = "start";
        bool failing;
        int attempts;
        readonly List<string> ownedProfiles = new List<string>();
        bool initialized, closing, finished;
        int status;

        internal static int Run(string folder, string mode, string opening)
        {
            var window = new AtlasWindow(folder, mode, opening);
            try
            {
                using (window)
                {
                    Application.Run(window);
                    return window.status;
                }
            }
            finally { window.ReleaseProfiles(); }
        }

        // 草稿与渲染缓存分开。只清理本进程创建的随机目录，不碰其他进程或用户文件。
        void ReleaseProfiles()
        {
            foreach (var path in ownedProfiles)
            {
                if (Path.GetDirectoryName(path) != folder || !Path.GetFileName(path).StartsWith("WebView-", StringComparison.Ordinal)) continue;
                for (int i = 0; i < 6; i++)
                {
                    try
                    {
                        if (!Directory.Exists(path) || (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0 ||
                            (File.GetAttributes(folder) & FileAttributes.ReparsePoint) != 0) break;
                        Directory.Delete(path, true);
                        break;
                    }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                    System.Threading.Thread.Sleep(50 * (i+1));
                }
            }
        }

        string Projects { get { return Program.LocalFolder(AppDomain.CurrentDomain.BaseDirectory, "Projects"); } }

        AtlasWindow(string folder, string mode, string opening)
        {
            this.folder = folder;
            this.opening = opening;
            this.mode = mode;
            testing = mode != null;
            resources = new LocalResources();
            files = new ProjectFiles(folder, testing);
            Text = Title;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            AutoScaleMode = AutoScaleMode.None;
            var dpi = GetDpiForSystem();
            BackColor = Color.FromArgb(248, 246, 239);
            view.DefaultBackgroundColor = BackColor;
            view.Dock = DockStyle.Fill;
            Controls.Add(view);
            if (testing)
            {
                status = 1;
                ShowInTaskbar = false;
                FormBorderStyle = FormBorderStyle.None;
                StartPosition = FormStartPosition.Manual;
                var pixels = ScaledSize(1440, 900, dpi);
                Bounds = new Rectangle(SystemInformation.VirtualScreen.Left - pixels.Width - 100, 0, pixels.Width, pixels.Height);
            }
            else
            {
                var area = Screen.PrimaryScreen.WorkingArea;
                StartPosition = FormStartPosition.CenterScreen;
                var size = ScaledSize(1480, 960, dpi);
                FitMinimum(area, dpi);
                Size = new Size(Math.Min(size.Width, area.Width), Math.Min(size.Height, area.Height));
                if (area.Width <= size.Width || area.Height <= size.Height) WindowState = FormWindowState.Maximized;
            }
            timeout.Interval = 30000;
            timeout.Tick += delegate { Fail("桌面页面未按时返回结果：" + phase); };
            FormClosed += delegate { finished = true; timeout.Dispose(); };
        }

        protected override bool ShowWithoutActivation { get { return testing; } }

        static Size ScaledSize(int width, int height, uint dpi)
        {
            return new Size((int)Math.Round(width * (dpi / 96.0)), (int)Math.Round(height * (dpi / 96.0)));
        }

        void FitMinimum(Rectangle workArea, uint dpi)
        {
            var min = ScaledSize(920, 620, dpi);
            MinimumSize = new Size(Math.Min(min.Width, workArea.Width), Math.Min(min.Height, workArea.Height));
        }

        protected override void WndProc(ref Message message)
        {
            // WinForms 的该宿主只承载一个铺满客户区的 WebView，按系统建议的物理矩形跨屏。
            const int WM_DPICHANGED = 0x02E0;
            if (message.Msg == WM_DPICHANGED && message.LParam != IntPtr.Zero)
            {
                var p = message.LParam;
                var bounds = Rectangle.FromLTRB(Marshal.ReadInt32(p), Marshal.ReadInt32(p, 4), Marshal.ReadInt32(p, 8), Marshal.ReadInt32(p, 12));
                base.WndProc(ref message);
                FitMinimum(Screen.FromRectangle(bounds).WorkingArea, GetDpiForWindow(Handle));
                if (WindowState == FormWindowState.Normal) Bounds = bounds;
                return;
            }
            base.WndProc(ref message);
        }

        static bool ResourceBusy(Exception ex)
        {
            for (; ex != null; ex = ex.InnerException)
                if (ex.HResult == unchecked((int)0x800700AA) || ex.HResult == unchecked((int)0x80070020) ||
                    ex.HResult == unchecked((int)0x80070021)) return true;
            return false;
        }

        async Task StartEngine()
        {
            for (attempts = 1; ; attempts++)
            {
                string profile = Program.LocalFolder(folder, "WebView-" + Guid.NewGuid().ToString("N"));
                ownedProfiles.Add(profile);
                var options = new CoreWebView2EnvironmentOptions { ReleaseChannels = CoreWebView2ReleaseChannels.Stable };
                if (testing) options.AdditionalBrowserArguments = "--disable-features=CalculateNativeWinOcclusion --disable-background-timer-throttling";
                try
                {
                    phase = "创建 WebView2 环境";
                    var env = await CoreWebView2Environment.CreateAsync(null, profile, options);
                    if (finished || failing || IsDisposed) return;
                    if (!String.Equals(Path.GetFullPath(env.UserDataFolder), profile, StringComparison.OrdinalIgnoreCase))
                        throw new IOException("WebView2 未使用当前副本的数据目录。");
                    runtimeVersion = env.BrowserVersionString;
                    Version version;
                    if (!Version.TryParse(runtimeVersion, out version) || version.Major < 141)
                        throw new IOException("请安装或更新 Microsoft Edge WebView2 Evergreen 运行时至 141 或更高版本。");
                    phase = "初始化 WebView2 控件";
                    await view.EnsureCoreWebView2Async(env);
                    return;
                }
                catch (Exception ex)
                {
                    if (!ResourceBusy(ex) || attempts >= 3 || finished || failing || IsDisposed) throw;
                    // 初始化失败的控件不能换一个环境重复使用。
                    Controls.Remove(view);
                    view.Dispose();
                }
                await Task.Delay(200 * attempts);
                if (finished || failing || IsDisposed) return;
                view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
                Controls.Add(view);
            }
        }

        const string StartupHelp = "\r\n请确认已安装 Microsoft Edge WebView2 Evergreen，并将 ZIP 解压到本机可写目录。";

        protected override async void OnShown(EventArgs e)
        {
            base.OnShown(e);
            timeout.Start();
            try
            {
                phase = "检查 WebView2 设置";
                if (!String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER")) ||
                    !String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER")) ||
                    !String.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")))
                    throw new IOException("请清除覆盖 WebView2 引擎、数据目录或浏览器参数的环境变量后再启动。");
                if (!testing) Directory.CreateDirectory(Projects);
                await StartEngine();
                if (finished || failing || IsDisposed) return;
                phase = "检查引擎路径";
                view.AllowExternalDrop = false;
                var web = view.CoreWebView2;
                if (!IsEvergreen(BrowserImage(web)))
                    throw new IOException("未使用系统安装的 Microsoft Edge WebView2 Evergreen 运行时。");
                var settings = web.Settings;
                if (testing) settings.AreDefaultScriptDialogsEnabled = false;
                settings.AreBrowserAcceleratorKeysEnabled = false;
                // 保留输入框的原生剪贴板命令；画布的右键由页面处理。
                settings.AreDefaultContextMenusEnabled = true;
                web.ContextMenuRequested += (s, a) => a.Handled = !a.ContextMenuTarget.IsEditable;
                settings.AreHostObjectsAllowed = settings.AreDevToolsEnabled = false;
                settings.IsZoomControlEnabled = settings.IsPinchZoomEnabled = settings.IsSwipeNavigationEnabled = false;
                settings.IsGeneralAutofillEnabled = settings.IsPasswordAutosaveEnabled = false;
                web.NewWindowRequested += (s, a) => a.Handled = true;
                web.LaunchingExternalUriScheme += (s, a) => a.Cancel = true;
                web.DownloadStarting += (s, a) => a.Cancel = true;
                web.PermissionRequested += (s, a) => a.State = CoreWebView2PermissionState.Deny;
                web.FrameNavigationStarting += (s, a) => a.Cancel = true;
                web.NavigationStarting += (s, a) => a.Cancel = initialized || a.Uri != LocalResources.EntryUrl;
                web.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
                web.WebResourceRequested += Serve;
                web.WebMessageReceived += Receive;
                web.NavigationCompleted += Loaded;
                web.ProcessFailed += (s, args) => {
                    if (args.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited || args.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
                        Fail("绘图引擎未能正常运行：" + args.ProcessFailedKind + " / " + args.Reason + " / " + args.ExitCode + StartupHelp);
                };
                phase = "加载内置网页";
                web.Navigate(LocalResources.EntryUrl);
            }
            catch (WebView2RuntimeNotFoundException) { Fail("未找到 Microsoft Edge WebView2 运行时。请从微软官网安装 Evergreen x64 后重试。"); }
            catch (Exception ex) { Fail(phase + "失败（0x" + ex.HResult.ToString("X8") + "）\r\n" +
                (ResourceBusy(ex) ? "绘图引擎仍不可用，已尝试独立缓存。这不一定是工程文件被占用。" : testing ? Program.Diagnostic(ex) : ex.Message) + StartupHelp); }
        }

        bool IsEvergreen(string image)
        {
            foreach (var location in new[] { Environment.SpecialFolder.ProgramFilesX86,
                Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.LocalApplicationData })
            {
                var root = Environment.GetFolderPath(location);
                if (String.IsNullOrEmpty(root)) continue;
                var expected = Path.Combine(root, "Microsoft", "EdgeWebView", "Application", runtimeVersion, "msedgewebview2.exe");
                if (String.Equals(image, expected, StringComparison.OrdinalIgnoreCase) &&
                    (File.GetAttributes(image) & FileAttributes.ReparsePoint) == 0 &&
                    (Directory.GetParent(image).Attributes & FileAttributes.ReparsePoint) == 0) return true;
            }
            return false;
        }

        void Serve(object sender, CoreWebView2WebResourceRequestedEventArgs e)
        {
            string mime = null;
            Stream body = null;
            try
            {
                if (e.Request.Method == "GET") {
                    phase = "读取内置资源";
                    body = resources.Open(e.Request.Uri, out mime);
                }
            }
            catch (Exception ex) { Fail(testing ? Program.Diagnostic(ex) : ex.Message); }
            e.Response = body == null ? view.CoreWebView2.Environment.CreateWebResourceResponse(null, 404, "Not Found", "") :
                view.CoreWebView2.Environment.CreateWebResourceResponse(body, 200, "OK",
                    "Content-Type: " + mime + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
        }

        async void Loaded(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (!e.IsSuccess)
            {
                if (!initialized) Fail("无法加载桌面界面：" + e.WebErrorStatus);
                return;
            }
            phase = "页面导航完成";
            if (!testing || view.CoreWebView2.Source != LocalResources.EntryUrl) return;
            try
            {
                await SelfCheckAsync();
            }
            catch (Exception ex) { Fail(phase + "：" + Program.Diagnostic(ex)); }
        }

        void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (finished || e.Source != LocalResources.EntryUrl || view.CoreWebView2.Source != e.Source) return;
            string message = e.WebMessageAsJson;
            // Native dialogs start a nested message loop. Leave the WebView callback first.
            BeginInvoke(new Action(() => Dispatch(message)));
        }

        void Dispatch(string message)
        {
            if (finished || view.CoreWebView2.Source != LocalResources.EntryUrl) return;
            MessageIn request = null;
            try
            {
                request = ProjectFiles.Json().Deserialize<MessageIn>(message);
                if (request == null) return;
                object result = HandleMessage(request);
                Reply(new { id = request.id, ok = true, result });
            }
            catch (Exception ex)
            {
                Reply(new { id = request == null ? null : request.id, ok = false, error = ex.Message });
            }
        }

        void Reply(object data)
        {
            if (!IsDisposed && view.CoreWebView2.Source == LocalResources.EntryUrl)
                view.CoreWebView2.PostWebMessageAsJson(ProjectFiles.Json().Serialize(data));
        }

        object HandleMessage(MessageIn m)
        {
            if (mode == Program.SelfCheck && m.op != "init" && m.op != "title" && m.op != "autosave")
                throw new InvalidOperationException("自检期间不能打开、保存或导出个人工程。");
            switch (m.op)
            {
                case "init":
                    initialized = true;
                    if (!testing) timeout.Stop();
                    return files.Initialize(opening);
                case "autosave": files.Autosave(m.text); return true;
                case "new": files.Forget(); return true;
                case "open":
                    var open = m.index.HasValue ? files.RecentPath(m.index.Value) : ChooseOpen();
                    return open == null ? null : files.Open(open);
                case "legacyDraft":
                    var legacyDraft = ChooseLegacyDraft();
                    return legacyDraft == null ? null : files.ReadLegacyDraft(legacyDraft);
                case "accept": return files.Accept(m.token);
                case "save":
                    if (!m.@as && files.Current != null) return files.Save(null, m.text);
                    var save = ChooseSave(m.name, false);
                    return save == null ? null : files.Save(save, m.text);
                case "export":
                    var export = ChooseSave(m.name, true);
                    return export == null ? null : files.Export(export, m.text);
                case "title":
                    Text = (m.dirty ? "* " : "") + (String.IsNullOrWhiteSpace(m.name) ? "未命名图谱" : m.name) + " — " + Title;
                    return true;
                case "close":
                    if (closing && m.allow) Finish(0);
                    closing = false;
                    return true;
            }
            throw new InvalidDataException("不支持的桌面操作。");
        }

        string ChooseOpen()
        {
            using (var dialog = new OpenFileDialog { Title = "打开工程或备份", RestoreDirectory = true, InitialDirectory = Projects,
                Filter = "图谱工程和备份|*.jfgraph;*.json|经方图谱工程|*.jfgraph|JSON 备份|*.json" })
                return dialog.ShowDialog(this) == DialogResult.OK ? dialog.FileName : null;
        }

        string ChooseLegacyDraft()
        {
            using (var dialog = new OpenFileDialog {
                Title = "选择旧版草稿副本，不会覆盖原文件",
                RestoreDirectory = true,
                InitialDirectory = Projects,
                FileName = "draft.json",
                Filter = "旧版草稿副本|draft.json;draft.json.bak"
            }) return dialog.ShowDialog(this) == DialogResult.OK ? dialog.FileName : null;
        }

        string ChooseSave(string name, bool export)
        {
            if (String.IsNullOrWhiteSpace(name)) name = "未命名图谱";
            foreach (char c in Path.GetInvalidFileNameChars()) name = name.Replace(c, '_');
            var ext = export ? "json" : "jfgraph";
            if (!name.EndsWith("." + ext, StringComparison.OrdinalIgnoreCase)) name += "." + ext;
            if (String.Equals(name, SeedInfo.Name, StringComparison.OrdinalIgnoreCase))
                name = Path.GetFileNameWithoutExtension(name) + "（副本）.jfgraph";
            using (var dialog = new SaveFileDialog { Title = export ? "导出备份" : "保存工程", RestoreDirectory = true, InitialDirectory = Projects,
                Filter = export ? "JSON 备份|*.json" : "经方图谱工程|*.jfgraph", DefaultExt = ext, FileName = name })
                return dialog.ShowDialog(this) == DialogResult.OK ? dialog.FileName : null;
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!finished && initialized && !testing)
            {
                e.Cancel = true;
                if (!closing)
                {
                    closing = true;
                    Reply(new { @event = "closing" });
                }
                else if (MessageBox.Show(this, "保存尚未确认，强制关闭可能丢失改动。仍要关闭吗？", Title,
                    MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes)
                    e.Cancel = false;
            }
            base.OnFormClosing(e);
        }

        // The release binary only inspects this fixed set of DOM properties; no code comes from arguments or files.
        async Task SelfCheckAsync()
        {
            const string snapshot = @"({state:document.body.dataset.ready||'',fonts:document.fonts.status,
                version:document.querySelector('.app-status span:last-child')?.textContent||'',
                nodes:document.querySelectorAll('#stage .node').length,wires:document.querySelectorAll('#stage .wire[data-from][data-to]').length,
                dpr:window.devicePixelRatio,viewport:[innerWidth,innerHeight],dialog:!!document.querySelector('dialog[open]')})";
            Dictionary<string, object> result;
            while (true)
            {
                if (finished) return;
                phase = "请求画布状态";
                string json = await view.CoreWebView2.ExecuteScriptAsync(snapshot);
                phase = "等待画布就绪 " + json;
                result = ProjectFiles.Json().Deserialize<Dictionary<string, object>>(json);
                if (result == null) throw new InvalidDataException("无法读出页面自检结果。");
                if (Object.Equals(result["state"], "error")) throw new InvalidDataException("图谱页面初始化失败。");
                if (Object.Equals(result["state"], "true") && Object.Equals(result["fonts"], "loaded")) break;
                await Task.Delay(80);
            }
            await Task.Delay(200);
            if (finished) return;
            phase = "截取图面";
            using (var stream = new MemoryStream())
            {
                await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
                stream.Position = 0;
                using (var image = Image.FromStream(stream))
                {
                    result["imageWidth"] = image.Width;
                    result["imageHeight"] = image.Height;
                }
                ProjectFiles.WriteAtomic(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "self-check.png"), stream.ToArray(), null);
            }
            bool dpiMatch = Math.Abs(Convert.ToDouble(result["dpr"]) * 96 - GetDpiForWindow(Handle)) < 0.01;
            bool pixelsMatch = (int)result["imageWidth"] == view.ClientSize.Width && (int)result["imageHeight"] == view.ClientSize.Height;
            bool passed = initialized && !Convert.ToBoolean(result["dialog"]) && dpiMatch && pixelsMatch &&
                Object.Equals(result["version"], Program.AppVersion) &&
                Convert.ToInt32(result["nodes"]) == (resources.HasClassic ? 625 : 0) &&
                Convert.ToInt32(result["wires"]) == (resources.HasClassic ? 1074 : 0);
            result["classic"] = resources.HasClassic;
            result["ready"] = true;
            result["ok"] = passed;
            if (!passed) result["error"] = "画布未完整显示，或版本、图谱计数、缩放比例、截图尺寸不符。";
            Report(result);
        }

        void Report(Dictionary<string, object> report)
        {
            if (finished) return;
            report["nativeDpi"] = GetDpiForWindow(Handle);
            report["nativeWidth"] = view.ClientSize.Width;
            report["nativeHeight"] = view.ClientSize.Height;
            report["mode"] = mode;
            report["runtimeVersion"] = runtimeVersion;
            report["runtime"] = "Evergreen";
            report["attempts"] = attempts;
            report["phase"] = phase;
            string file = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "self-check.json");
            ProjectFiles.WriteAtomic(file, Encoding.UTF8.GetBytes(ProjectFiles.Json().Serialize(report)), null);
            Finish(report.ContainsKey("ok") && Object.Equals(report["ok"], true) ? 0 : 1);
        }

        void Fail(string error)
        {
            if (finished || failing || IsDisposed) return;
            failing = true;
            timeout.Stop();
            Console.Error.WriteLine(error);
            if (testing)
            {
                try { Report(new Dictionary<string, object> { { "ok", false }, { "error", error } }); }
                catch (Exception ex) { Console.Error.WriteLine(Program.Diagnostic(ex)); Finish(1); }
                return;
            }
            BeginInvoke(new Action(() => {
                if (finished || IsDisposed) return;
                MessageBox.Show(this, error, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
                if (!finished && !IsDisposed) Finish(1);
            }));
        }

        void Finish(int code)
        {
            finished = true;
            status = code;
            timeout.Stop();
            BeginInvoke(new Action(Close));
        }
    }
}
