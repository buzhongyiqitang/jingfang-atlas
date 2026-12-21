using System;
using System.IO;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("方剂图谱")]
[assembly: AssemblyProduct("方剂图谱")]
[assembly: AssemblyDescription("本地经方研读与谱系校订工具")]
[assembly: AssemblyVersion("1.2.0.0")]
[assembly: AssemblyFileVersion("1.2.0.0")]
[assembly: AssemblyInformationalVersion("1.2.0")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]

namespace JingFang
{
    internal static class Program
    {
        internal const string AppVersion = "V1.2.0";
        internal const string Title = "方剂图谱 · " + AppVersion;
        internal const string SelfCheck = "self-check";
        const string Loader = "WebView2Loader.dll";
        const string LoaderHash = "2F965E10AED3B356A408978A0E6D74EB86E3E722DD008FA9AD39F68884479E85";
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool SetForegroundWindow(IntPtr handle);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool IsIconic(IntPtr handle);
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        static extern bool ShowWindowAsync(IntPtr handle, int command);

        static bool FocusExisting(string file)
        {
            try
            {
                int id;
                using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    var bytes = new byte[4];
                    if (stream.Read(bytes, 0, 4) != 4) return false;
                    id = BitConverter.ToInt32(bytes, 0);
                }
                using (var p = Process.GetProcessById(id))
                {
                    if (!String.Equals(p.MainModule.FileName, Application.ExecutablePath, StringComparison.OrdinalIgnoreCase)) return false;
                    var window = p.MainWindowHandle;
                    if (window == IntPtr.Zero) return false;
                    if (IsIconic(window)) ShowWindowAsync(window, 9);
                    SetForegroundWindow(window);
                    return true;
                }
            }
            catch (IOException) { return false; }
            catch (ArgumentException) { return false; }
            catch (InvalidOperationException) { return false; }
            catch (System.ComponentModel.Win32Exception) { return false; }
        }

        // Only a live OS handle owns a draft. A stale file or a different installation is not an instance.
        static FileStream AcquireSession(string folder, bool interactive)
        {
            string file = Path.Combine(folder, "session.lock");
            if (File.Exists(file) && (File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("会话文件不能是链接。");
            for (int i = 0; ; i++)
            {
                FileStream stream;
                try { stream = new FileStream(file, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.Read); }
                catch (IOException ex)
                {
                    int code = ex.HResult & 0xffff;
                    if (!interactive || (code != 32 && code != 33)) throw;
                    if (FocusExisting(file)) return null;
                    if (i >= 40) throw new IOException("当前解压目录的 Data 文件夹正被其他进程使用。请先关闭占用它的程序，不要删除草稿。");
                    Thread.Sleep(75);
                    continue;
                }
                try
                {
                    using (var current = Process.GetCurrentProcess()) stream.Write(BitConverter.GetBytes(current.Id), 0, 4);
                    stream.SetLength(4);
                    stream.Flush();
                    return stream;
                }
                catch { stream.Dispose(); throw; }
            }
        }

        internal static string LocalFolder(string parent, string name)
        {
            string path = Path.Combine(parent, name);
            var info = Directory.CreateDirectory(path);
            if ((info.Attributes & FileAttributes.ReparsePoint) != 0) throw new IOException(name + " 不能链接到其他目录，请换一个空文件夹重新完整解压。");
            return info.FullName;
        }

        [STAThread]
        static int Main(string[] args)
        {
            bool check = Array.IndexOf(args, "--self-check") >= 0;
            string temporary = null;
            try
            {
                if (check) Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                if (args.Length > 1) throw new ArgumentException(check ? "--self-check 不接受附加参数。" : "请一次打开一份图谱工程。");
                string mode = check ? SelfCheck : null;
                string opening = check || args.Length == 0 ? null : Path.GetFullPath(args[0]);
                if (check) temporary = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Check-" + Guid.NewGuid().ToString("N"));
                string folder = temporary ?? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Data");
                Directory.CreateDirectory(folder);
                if ((File.GetAttributes(folder) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("请使用独立的本机数据目录。");
                using (var session = AcquireSession(folder, mode == null))
                {
                    if (session == null)
                    {
                        if (opening != null) MessageBox.Show("此副本已打开。请在现有窗口按 Ctrl+O 选择工程，未替换当前内容。", Title);
                        return 0;
                    }
                    string sdk = LocalFolder(LocalFolder(folder, "Runtime"), "1.0.3537.50-x64");
                    PrepareLoader(sdk);
                    var core = Assembly.Load(LocalResources.Read("Microsoft.Web.WebView2.Core.dll"));
                    var forms = Assembly.Load(LocalResources.Read("Microsoft.Web.WebView2.WinForms.dll"));
                    AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs e) {
                        if (e.Name == core.FullName) return core;
                        if (e.Name == forms.FullName) return forms;
                        return null;
                    };
                    return Run(sdk, folder, mode, opening);
                }
            }
            catch (Exception ex)
            {
                if (check)
                {
                    try
                    {
                        string json = ProjectFiles.Json().Serialize(new { ok = false, mode = SelfCheck, error = Diagnostic(ex) });
                        ProjectFiles.WriteAtomic(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "self-check.json"), System.Text.Encoding.UTF8.GetBytes(json), null);
                    }
                    catch (Exception writeError) { Console.Error.WriteLine(Diagnostic(writeError)); }
                }
                else MessageBox.Show(ex is UnauthorizedAccessException ? "解压目录不可写。请将完整 ZIP 解压到本机文档下的新文件夹。" : ex.GetBaseException().Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 1;
            }
            finally
            {
                // A browser process may still be releasing files; never touch a persistent profile.
                if (temporary != null)
                {
                    try { Directory.Delete(temporary, true); }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                }
            }
        }

        // 自检报告可对外提供。系统异常消息可能包含用户目录。
        internal static string Diagnostic(Exception ex)
        {
            var cause = ex.GetBaseException();
            return cause.GetType().Name + " (0x" + cause.HResult.ToString("X8") + ")";
        }

        static bool ValidLoader(string file)
        {
            if (!File.Exists(file)) return false;
            if ((File.GetAttributes(file) & FileAttributes.ReparsePoint) != 0) throw new IOException("组件路径无效。");
            using (var input = File.OpenRead(file))
            using (var hash = SHA256.Create())
                return BitConverter.ToString(hash.ComputeHash(input)).Replace("-", "") == LoaderHash;
        }

        static void PrepareLoader(string sdk)
        {
            Directory.CreateDirectory(sdk);
            if ((File.GetAttributes(sdk) & FileAttributes.ReparsePoint) != 0 ||
                (Directory.GetParent(sdk).Attributes & FileAttributes.ReparsePoint) != 0)
                throw new IOException("WebView2 的本机组件目录无效。");
            string file = Path.Combine(sdk, Loader);
            if (!ValidLoader(file)) ProjectFiles.WriteAtomic(file, LocalResources.Read(Loader), null);
            if (!ValidLoader(file)) throw new InvalidDataException("WebView2 组件校验失败，请重新获取完整程序。");
        }

        // 此方法在内置托管程序集就绪后才进入 JIT。
        [MethodImpl(MethodImplOptions.NoInlining)]
        static int Run(string sdk, string folder, string mode, string opening)
        {
            Microsoft.Web.WebView2.Core.CoreWebView2Environment.SetLoaderDllFolderPath(sdk);
            return AtlasWindow.Run(folder, mode, opening);
        }
    }
}
