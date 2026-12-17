namespace Lumair.Engine;

/// <summary>Tiny append-only log, capped at ~256 KB (rolls to .old).</summary>
internal static class Log
{
    static readonly object Gate = new();
    static string? _path;
    public static bool Console { get; set; }

    public static void Init(string dir)
    {
        Directory.CreateDirectory(dir);
        _path = Path.Combine(dir, "engine.log");
        try
        {
            var fi = new FileInfo(_path);
            if (fi.Exists && fi.Length > 256 * 1024) File.Move(_path, _path + ".old", true);
        }
        catch { }
    }

    public static void Info(string msg) => Write("INFO", msg);
    public static void Warn(string msg) => Write("WARN", msg);
    public static void Error(string msg, Exception? ex = null) => Write("ERROR", ex == null ? msg : $"{msg}: {ex.GetType().Name}: {ex.Message}");

    static void Write(string level, string msg)
    {
        var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} [{level}] {msg}";
        if (Console) System.Console.WriteLine(line);
        if (_path == null) return;
        lock (Gate)
        {
            try { File.AppendAllText(_path, line + Environment.NewLine); } catch { }
        }
    }
}
