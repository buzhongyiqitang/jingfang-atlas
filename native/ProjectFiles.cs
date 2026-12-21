namespace JingFang
{
    using System;
    using System.Collections.Generic;
    using System.IO;
    using System.Linq;
    using System.Text;
    using System.Web.Script.Serialization;

    internal sealed class ProjectFiles
    {
        internal sealed class Preview
        {
            public string token, path, text;
        }

        internal sealed class InitialState
        {
            public string draft, warning;
            public string[] recent;
            public Preview opening;
        }

        const int MaxBytes = 24 * 1024 * 1024;
        static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);
        static readonly StringComparer Paths = StringComparer.OrdinalIgnoreCase;
        readonly string directory, draftPath, recentPath, home;
        static readonly string[] LegacyFolders = { "Desktop-v042", "Desktop-v041", "Desktop-v04", "Desktop-v03" };
        readonly bool isolated;
        readonly List<string> recent = new List<string>();
        Preview pending;
        string currentText;
        bool keepBackup;

        internal string Current { get; private set; }
        internal string[] Recent { get { return recent.ToArray(); } }
        internal string TestProject { get { return Path.Combine(directory, "测试.jfgraph"); } }
        internal string TestExport { get { return Path.Combine(directory, "测试.json"); } }

        internal static string PreferredLegacyDraft(string root)
        {
            foreach (string version in LegacyFolders)
            {
                string file = Path.Combine(root, version, "draft.json");
                if (File.Exists(file)) return file;
                if (File.Exists(file + ".bak")) return file + ".bak";
            }
            return Path.Combine(root, "Desktop-v03", "draft.json");
        }

        internal string ReadLegacyDraft(string selected)
        {
            if (String.IsNullOrWhiteSpace(selected)) throw new InvalidDataException("请选择旧版图谱草稿。");
            string path = Path.GetFullPath(selected);
            if (path.StartsWith(@"\\", StringComparison.Ordinal) || path.IndexOf(':', 2) >= 0 ||
                path.StartsWith(directory + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ||
                !(Paths.Equals(Path.GetFileName(path), "draft.json") || Paths.Equals(Path.GetFileName(path), "draft.json.bak")))
                throw new InvalidDataException("请选择旧版的 draft.json 或 draft.json.bak 副本。");
            var info = new FileInfo(path);
            if (!info.Exists || (info.Attributes & FileAttributes.ReparsePoint) != 0 ||
                (info.Directory.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new InvalidDataException("旧草稿不存在，或它位于符号链接目录中。");
            return ReadDraft(path);
        }

        internal static string HomePrefix(string dataFolder)
        {
            return Path.GetDirectoryName(dataFolder).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        }

        internal ProjectFiles(string folder, bool test)
        {
            directory = Directory.CreateDirectory(folder).FullName;
            home = HomePrefix(directory);
            isolated = test;
            draftPath = Path.Combine(directory, "draft.json");
            recentPath = Path.Combine(directory, "recent.json");
        }

        internal static JavaScriptSerializer Json()
        {
            return new JavaScriptSerializer { MaxJsonLength = 96 * 1024 * 1024, RecursionLimit = 80 };
        }

        internal InitialState Initialize(string opening)
        {
            var state = new InitialState();
            var warnings = new List<string>();
            if (File.Exists(recentPath))
            {
                try
                {
                    var entries = Json().Deserialize<string[]>(ReadText(recentPath, 64 * 1024));
                    foreach (string entry in entries ?? new string[0])
                    {
                        if (recent.Count == 10) break;
                        string path;
                        if (isolated) path = ProjectPath(entry, null);
                        else
                        {
                            // 便携包只记相对路径。拷贝后不探测原位置或外部磁盘。
                            if (String.IsNullOrWhiteSpace(entry) || Path.IsPathRooted(entry) || entry.Contains(":")) continue;
                            var candidate = Path.GetFullPath(Path.Combine(home, entry));
                            if (!candidate.StartsWith(home, StringComparison.OrdinalIgnoreCase)) continue;
                            path = ProjectPath(candidate, null);
                        }
                        if (!recent.Contains(path, Paths)) recent.Add(path);
                    }
                }
                catch (Exception) { warnings.Add("部分最近工程记录无法读取，请从文件夹打开。"); }
            }
            state.recent = Recent;
            if (File.Exists(draftPath))
            {
                try { state.draft = ReadDraft(draftPath); }
                catch (Exception) { warnings.Add("上次草稿无法读取。"); }
            }
            if (state.draft == null && File.Exists(draftPath + ".bak"))
            {
                try
                {
                    state.draft = ReadDraft(draftPath + ".bak");
                    keepBackup = true;
                    warnings.Add("已从上一份草稿副本恢复，请核对最近的改动。");
                }
                catch (Exception) { warnings.Add("草稿副本无法读取，请打开已保存的工程。"); }
            }
            if (!isolated && !String.IsNullOrWhiteSpace(opening))
            {
                try { state.opening = Open(opening); }
                catch (Exception ex) { warnings.Add("启动时未能打开工程。" + ex.Message); }
            }
            if (warnings.Count > 0) state.warning = String.Join(" ", warnings);
            return state;
        }

        internal string RecentPath(int index)
        {
            if (index < 0 || index >= recent.Count) throw new InvalidDataException("最近工程列表已变更，请重新选择。");
            return recent[index];
        }

        internal Preview Open(string file)
        {
            pending = null;
            string path = ProjectPath(file, null);
            pending = new Preview { token = Guid.NewGuid().ToString("N"), path = path, text = ReadText(path, MaxBytes) };
            return pending;
        }

        internal object Accept(string token)
        {
            if (pending == null || pending.token != token) throw new InvalidOperationException("这次打开请求已失效，请重新选择文件。");
            Preview item = pending;
            pending = null;
            if (ReadText(ProjectPath(item.path, null), MaxBytes) != item.text)
                throw new IOException("预览后文件内容有变，请重新打开。");
            return Use(item.path, item.text);
        }

        internal void Forget()
        {
            pending = null;
            Current = currentText = null;
        }

        object Use(string path, string text)
        {
            // 确认切换前可能先保存现有工程，此时仍须保留待确认的预览。
            Current = currentText = null;
            // 原版方库和导入的 JSON 可以从最近列表重开，但不能成为 Ctrl+S 写回目标。
            bool original = Paths.Equals(Path.GetFileName(path), SeedInfo.Name);
            if (!original && Paths.Equals(Path.GetExtension(path), ".jfgraph"))
            {
                Current = path;
                currentText = text;
            }
            recent.RemoveAll(p => Paths.Equals(p, path));
            recent.Insert(0, path);
            if (recent.Count > 10) recent.RemoveAt(10);
            string warning = null;
            var stored = isolated ? Recent : recent.Where(p => p.StartsWith(home, StringComparison.OrdinalIgnoreCase)).Select(p => p.Substring(home.Length)).ToArray();
            try { WriteAtomic(recentPath, Utf8.GetBytes(Json().Serialize(stored)), null); }
            catch (Exception) { warning = "最近工程列表未能写入磁盘。"; }
            return new { path = original ? "" : path, recent = Recent, warning };
        }

        internal object Save(string selectedPath, string text)
        {
            string path = ProjectPath(selectedPath ?? Current, ".jfgraph");
            if (Paths.Equals(Path.GetFileName(path), SeedInfo.Name))
                throw new UnauthorizedAccessException("经典经方库是只读底本，请换一个文件名另存工程。");
            var data = CheckedJson(text);
            if (selectedPath == null && (!File.Exists(path) || ReadText(path, MaxBytes) != currentText))
                throw new IOException("磁盘上的工程已被修改或移走，请用“另存为”保留当前版本。");
            WriteAtomic(path, data, null);
            return Use(path, text);
        }

        internal object Export(string selectedPath, string text)
        {
            string path = ProjectPath(selectedPath, ".json");
            WriteAtomic(path, CheckedJson(text), null);
            return new { path };
        }

        internal void Autosave(string text)
        {
            // 恢复后的第一次保存不能把损坏的主草稿轮换进唯一可用的副本。
            WriteAtomic(draftPath, CheckedJson(text), keepBackup ? null : draftPath + ".bak");
            keepBackup = false;
        }

        string ProjectPath(string path, string extension)
        {
            if (String.IsNullOrWhiteSpace(path)) throw new InvalidDataException("请选择本地工程文件。");
            path = Path.GetFullPath(path);
            if (path.StartsWith(@"\\", StringComparison.Ordinal) || path.IndexOf(':', 2) >= 0)
                throw new InvalidDataException("请使用本地磁盘中的文件。");
            string ext = Path.GetExtension(path);
            if (!Paths.Equals(ext, ".jfgraph") && !Paths.Equals(ext, ".json") || extension != null && !Paths.Equals(ext, extension))
                throw new InvalidDataException("请选择 " + (extension ?? ".jfgraph 或 .json") + " 文件。");
            if (isolated && !Paths.Equals(path, TestProject) && !Paths.Equals(path, TestExport))
                throw new UnauthorizedAccessException("测试模式只能使用测试目录中的指定文件。");
            if (!isolated)
            {
                var parent = Directory.GetParent(path);
                if (parent != null && Paths.Equals(parent.Name, "Data") &&
                    (Paths.Equals(Path.GetFileName(path), "draft.json") || Paths.Equals(Path.GetFileName(path), "recent.json") ||
                     File.Exists(Path.Combine(parent.FullName, "session.lock"))))
                    throw new UnauthorizedAccessException("不能覆盖另一份图谱的草稿或设置。请使用“从文件导入旧版草稿副本”。");
                var legacy = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "JingFang");
                if (path.StartsWith(directory + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ||
                    path.StartsWith(Path.Combine(home, "FixedRuntime") + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ||
                    LegacyFolders.Any(name => path.StartsWith(Path.Combine(home,name) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ||
                        path.StartsWith(Path.Combine(legacy,name) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)))
                    throw new UnauthorizedAccessException("请将工程保存在 Projects 文件夹，不能覆盖程序组件或草稿。");
                if (path.StartsWith(home, StringComparison.OrdinalIgnoreCase))
                    for (var p = Directory.GetParent(path); p != null && p.FullName.StartsWith(home, StringComparison.OrdinalIgnoreCase); p = p.Parent)
                        if (p.Exists && (p.Attributes & FileAttributes.ReparsePoint) != 0)
                            throw new IOException("工程目录不能通过链接指向其他位置。");
            }
            if (File.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                throw new UnauthorizedAccessException("请选择实际文件，不要使用符号链接。");
            return path;
        }

        static string ReadText(string path, int limit)
        {
            using (var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (stream.Length > limit) throw new InvalidDataException("文件过大，工程和草稿最多支持 24 MiB。");
                using (var reader = new StreamReader(stream, Utf8, false))
                {
                    string text = reader.ReadToEnd();
                    return text.Length > 0 && text[0] == '\uFEFF' ? text.Substring(1) : text;
                }
            }
        }

        static string ReadDraft(string path)
        {
            string text = ReadText(path, MaxBytes);
            ValidateJson(text);
            return text;
        }

        static void ValidateJson(string text)
        {
            if (String.IsNullOrWhiteSpace(text) || !(Json().DeserializeObject(text) is Dictionary<string, object>))
                throw new InvalidDataException("工程内容为空或格式不正确。");
        }

        static byte[] CheckedJson(string text)
        {
            if (text == null || Utf8.GetByteCount(text) > MaxBytes) throw new InvalidDataException("工程和草稿最多支持 24 MiB。");
            ValidateJson(text);
            return Utf8.GetBytes(text);
        }

        internal static void WriteAtomic(string file, byte[] contents, string backup)
        {
            string temp = Path.Combine(Path.GetDirectoryName(file), ".jf-" + Guid.NewGuid().ToString("N") + ".tmp");
            using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                try
                {
                    output.Write(contents, 0, contents.Length);
                    output.Flush(true);
                }
                catch
                {
                    output.Close();
                    File.Delete(temp);
                    throw;
                }
            }
            try
            {
                if (File.Exists(file)) File.Replace(temp, file, backup);
                else File.Move(temp, file);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }
    }
}
