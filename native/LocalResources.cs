namespace JingFang
{
    using System;
    using System.IO;
    using System.IO.Compression;
    using System.Reflection;
    using System.Security.Cryptography;
    using System.Text;

    internal sealed class LocalResources
    {
        internal const string Origin = "https://jingfang.local/";
        internal const string EntryUrl = Origin + "index.html";
        readonly string directory;
        internal bool HasClassic { get; private set; }

        internal LocalResources() : this(AppDomain.CurrentDomain.BaseDirectory) { }
        internal LocalResources(string folder) { directory = Path.GetFullPath(folder); }
        internal static byte[] Read(string name)
        {
            using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("JingFang." + name + ".gz"))
            {
                if (source == null) throw new InvalidDataException("缺少内置资源：" + name);
                using (var gzip = new GZipStream(source, CompressionMode.Decompress))
                using (var memory = new MemoryStream())
                {
                    gzip.CopyTo(memory);
                    return memory.ToArray();
                }
            }
        }

        Stream OpenCatalog()
        {
            HasClassic = false;
            try
            {
                string path = Path.Combine(directory, SeedInfo.Name);
                if (path.StartsWith(@"\\", StringComparison.Ordinal) || !File.Exists(path) ||
                    (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0) return EmptyCatalog();
                for (var parent = new DirectoryInfo(directory); parent != null; parent = parent.Parent)
                    if ((parent.Attributes & FileAttributes.ReparsePoint) != 0) return EmptyCatalog();

                byte[] data;
                using (var input = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                using (var reader = new BinaryReader(input))
                {
                    if (input.Length != SeedInfo.Bytes) return EmptyCatalog();
                    data = reader.ReadBytes(SeedInfo.Bytes);
                }
                // 精确核对同一份只读快照后才返回 catalog，外部文件不能改变截取位置。
                using (var sha = SHA256.Create())
                {
                    string digest = BitConverter.ToString(sha.ComputeHash(data)).Replace("-", "");
                    if (!String.Equals(digest, SeedInfo.Digest, StringComparison.OrdinalIgnoreCase)) return EmptyCatalog();
                }
                HasClassic = true;
                return new MemoryStream(data, SeedInfo.Offset, SeedInfo.Count, false);
            }
            catch (IOException) { return EmptyCatalog(); }
            catch (UnauthorizedAccessException) { return EmptyCatalog(); }
        }

        static Stream EmptyCatalog() { return new MemoryStream(Encoding.UTF8.GetBytes("null"), false); }

        internal Stream Open(string url, out string mime)
        {
            // 请求不参与本地路径拼接。
            string name;
            switch (url)
            {
                case EntryUrl: name = "index.html"; mime = "text/html; charset=utf-8"; break;
                case Origin + "app.js": name = "app.js"; mime = "text/javascript; charset=utf-8"; break;
                case Origin + "app.css": name = "app.css"; mime = "text/css; charset=utf-8"; break;
                case Origin + "catalog.json": mime = "application/json; charset=utf-8"; return OpenCatalog();
                default: mime = null; return null;
            }
            return new MemoryStream(Read(name), false);
        }
    }
}
