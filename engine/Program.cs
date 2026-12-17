using Lumair.Engine;

internal static class Program
{
    static EngineCore? _core;

    static int Main(string[] args)
    {
        if (args.Contains("--diag")) return Diag.Run();

        using var single = new Mutex(true, @"Local\Lumair.Engine.Instance", out bool isNew);
        if (!isNew)
        {
            if (args.Contains("--open")) Tray.OpenWindow();
            return 0;
        }

        int di = Array.IndexOf(args, "--data");
        var dataDir = di >= 0 && di + 1 < args.Length ? args[di + 1]
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "LUMAIR");
        Log.Init(dataDir);
        Native.EnableEcoQos();

        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
        {
            Log.Error("Fatal error", e.ExceptionObject as Exception);
            _core?.RestoreFans();
        };
        AppDomain.CurrentDomain.ProcessExit += (_, _) => _core?.RestoreFans();

        bool simulate = args.Contains("--simulate");
        if (simulate) Log.Info("Starting with SIMULATED hardware (--simulate)");
        _core = new EngineCore(dataDir, simulate);
        _core.EventLog.Popup = e => Tray.Balloon(e.Title, e.Message, e.Severity == "error");
        _core.Start();
        var pipe = new PipeServer(_core, Tray.Quit);
        pipe.Start();
        if (args.Contains("--open")) Tray.OpenWindow();

        Tray.Run(_core);   // message loop until "Exit"

        pipe.Stop();
        _core.Dispose();
        return 0;
    }
}
