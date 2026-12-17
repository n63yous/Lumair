using System.Diagnostics;
using System.Security.Principal;
using System.Text.Json;
using Lumair.Shared;

namespace Lumair.Engine;

/// <summary>
/// The engine: owns the hardware providers, runs the fan loop, lighting, calibration, history,
/// notifications and automatic profile switching. Every public method is thread-safe.
/// </summary>
internal sealed unsafe class EngineCore : IDisposable
{
    public const string AppVersion = "1.2.0";

    sealed class FanState
    {
        public double Ema = double.NaN, Eff = double.NaN, Current = double.NaN;
        public double? LastWritten;
        public DateTime LastWrite, LastEval, IdentifyUntil, BoostUntil, ZeroSince;
        public FanMode? LastMode;
        public bool SeenSpinning, FailureReported;
        public void Reset() { LastWritten = null; Ema = double.NaN; Eff = double.NaN; }
    }

    sealed class Calibration
    {
        public required FanChannel Fan;
        public required List<double> Steps;
        public int Index;
        public DateTime StepUntil;
        public List<CalibrationPoint> Points = new();
    }

    readonly object _gate = new();
    readonly bool _sim;
    readonly IFanHardware _fans;
    readonly IRgbHardware _rgb;
    readonly LightingEngine _light;
    readonly Events _events = new();
    readonly Dictionary<string, FanState> _state = new();
    readonly AutoResetEvent _wake = new(false);
    readonly string _dir, _cfgPath;
    readonly DateTime _started = DateTime.UtcNow;
    History? _history;
    AppConfig _cfg = new();
    Thread? _thread;
    volatile bool _stop;
    DateTime _lastClient = DateTime.MinValue, _lastConflictScan = DateTime.MinValue, _lightSaveAt = DateTime.MaxValue,
        _nextHistory = DateTime.MinValue, _nextAutoSwitch = DateTime.MinValue, _nextReconnect = DateTime.MinValue;
    List<ConflictInfo> _conflicts = new();
    Calibration? _calib;
    string? _autoPrevProfile;
    bool _autoSwitched, _restored;
    bool _hadClient;
    int _cpuHot, _gpuHot;
    bool _cpuWarned, _gpuWarned;
    long _lastCpu100ns; DateTime _lastCpuSample = DateTime.UtcNow; double _cpuPct;
    long _sysIdle, _sysTotal; double _sysLoad;

    public bool IsAdmin { get; } = new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);
    public bool Simulated => _sim;
    public Events EventLog => _events;

    public EngineCore(string dataDir, bool simulate)
    {
        _dir = dataDir;
        _cfgPath = Path.Combine(dataDir, "config.json");
        _sim = simulate;
        if (simulate) { var s = new SimHardware(); _fans = s; _rgb = s; }
        else { _fans = new RealFans(); _rgb = new RealRgb(); }
        _light = new LightingEngine(_rgb, () => _sysLoad);
        _light.DeviceLost = z => OnDeviceLost(z.DeviceId);
    }

    // ================================================================== start-up / config

    public void Start()
    {
        _cfg = LoadConfig() ?? new AppConfig();
        _fans.Open();
        _rgb.Open();
        EnsureConfig();
        foreach (var f in _fans.Fans) _state[f.Id] = new FanState();
        if (!_cfg.General.RestoreLastProfile && _cfg.Profiles.Any(p => p.Id == _cfg.General.StartupProfileId))
            _cfg.ActiveProfileId = _cfg.General.StartupProfileId;
        foreach (var id in _cfg.ReleasedDevices) _rgb.Release(id);
        ApplyLedCounts();
        _history = new History(_fans.Metrics.Select(m => m.Id).Concat(_fans.CpuLoadId == null ? new[] { "/system/cpu/load" } : Array.Empty<string>()));
        UpdateFans(Need.All);
        if (_cfg.LightingManaged) ApplyLighting();
        _conflicts = Conflicts.Detect();
        SaveConfig();

        _events.Add("Application", "success", $"LUMAIR engine started{(_sim ? " with simulated hardware" : "")}",
            IsAdmin || _sim ? "" : "Not running as administrator, so fan control is unavailable.");
        foreach (var d in AllDevices())
            _events.Add("Hardware", d.Status == "connected" ? "success" : d.Status == "unsupported" ? "info" : "warning",
                d.Status == "connected" ? $"{d.Name} connected"
                : d.Status == "unsupported" ? $"{d.Name} found (not supported yet)" : $"{d.Name}: {d.Status}", d.Model);
        foreach (var c in _conflicts) _events.Add("Application", "warning", $"{c.Name} is running", c.Description);

        _thread = new Thread(Loop) { IsBackground = true, Name = "engine-loop", Priority = ThreadPriority.AboveNormal };
        _thread.Start();
    }

    List<Presets.FanDescriptor> Descriptors() =>
        _fans.Fans.Select(f => new Presets.FanDescriptor(f.Id, f.Kind, Channel(f.Id).IsPump)).ToList();

    ChannelConfig Channel(string id)
    {
        var c = _cfg.Channels.FirstOrDefault(x => x.Id == id);
        if (c != null) return c;
        c = new ChannelConfig { Id = id };
        _cfg.Channels.Add(c);
        return c;
    }

    void EnsureConfig()
    {
        bool missingFans = _fans.Fans.Any(f => _cfg.Channels.All(c => c.Id != f.Id));
        var imported = missingFans && !_sim ? ImportFanControlNames() : new Dictionary<string, string>();
        foreach (var f in _fans.Fans)
        {
            if (_cfg.Channels.Any(c => c.Id == f.Id)) continue;
            var name = imported.TryGetValue(f.Id, out var n) ? n : f.DefaultName;
            _cfg.Channels.Add(new ChannelConfig { Id = f.Id, Name = name, IsPump = name.Contains("pump", StringComparison.OrdinalIgnoreCase) });
        }
        foreach (var z in _rgb.Zones)
            if (_cfg.Channels.All(c => c.Id != z.Id)) _cfg.Channels.Add(new ChannelConfig { Id = z.Id, Name = z.Name });

        var desc = Descriptors();
        if (_cfg.Profiles.Count == 0) _cfg.Profiles = Presets.DefaultProfiles(desc, _fans.CpuTempId, _fans.GpuTempId);
        foreach (var p in _cfg.Profiles)
        {
            foreach (var d in desc.Where(d => p.Fans.All(f => f.Id != d.Id)))
                p.Fans.Add(Presets.FanFor(d, "Auto", _fans.CpuTempId, _fans.GpuTempId));
            if (string.IsNullOrEmpty(p.Lighting.TempSource)) p.Lighting.TempSource = _fans.CpuTempId ?? _fans.GpuTempId ?? "";
        }
        if (_cfg.Profiles.All(p => p.Id != _cfg.ActiveProfileId)) _cfg.ActiveProfileId = _cfg.Profiles[0].Id;

        var all = _cfg.Groups.FirstOrDefault(g => g.Id == "all");
        if (all == null) { all = new DeviceGroup { Id = "all", Name = "All Devices", BuiltIn = true }; _cfg.Groups.Insert(0, all); }
        all.ZoneIds = _rgb.Zones.Select(z => z.Id).ToList();
        if (_cfg.Dashboard.ChartMetrics.Count == 0)
            _cfg.Dashboard.ChartMetrics = new[] { _fans.CpuTempId, _fans.GpuTempId }.Where(x => x != null).Select(x => x!).ToList();
    }

    void ApplyLedCounts()
    {
        foreach (var z in _rgb.Zones)
        {
            z.HubFans = 0; z.LedsPerFan = 0; z.Repeat = false;
            if (!z.Configurable) continue;
            var ch = Channel(z.Id);
            if (ch.HubFans > 1 && ch.LedsPerFan > 0)
            {
                // ARGB hub. A mirrored hub copies one signal to every port, so the controller drives one fan's worth
                // of LEDs; a chained hub passes it on from fan to fan, so it drives all of them.
                bool chain = ch.HubWiring == "chain";
                z.HubFans = ch.HubFans;
                z.LedsPerFan = ch.LedsPerFan;
                z.Repeat = !chain || ch.PerFanEffect;
                z.LedCount = chain ? Math.Min(240, ch.LedsPerFan * ch.HubFans) : ch.LedsPerFan;
            }
            else
            {
                int n = ch.LedCount;
                z.LedCount = n > 0 ? Math.Min(n, 240) : 24;
            }
        }
    }

    static bool IsHub(ChannelConfig ch) => ch.HubFans > 1;
    static bool HubNoRpm(ChannelConfig ch) => ch.HubFans > 1 && ch.HubRpm == "none";

    /// <summary>Reads the sensors, then blanks the speed of headers whose hub reports none: their 0 RPM means
    /// "unknown", not "stopped", so it must never trigger failure alarms or a calibration.</summary>
    void UpdateFans(Need need)
    {
        _fans.Update(need);
        foreach (var f in _fans.Fans)
        {
            if (!HubNoRpm(Channel(f.Id))) continue;
            f.Rpm = null;
            var m = _fans.Metrics.FirstOrDefault(x => x.Id == "fan:" + f.Id);
            if (m != null) m.Value = null;
        }
    }

    /// <summary>Reuses the fan names already set up in FanControl (same LibreHardwareMonitor IDs).</summary>
    static Dictionary<string, string> ImportFanControlNames()
    {
        var map = new Dictionary<string, string>();
        try
        {
            var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "FanControl", "Configurations", "userConfig.json");
            if (!File.Exists(path)) return map;
            using var doc = JsonDocument.Parse(File.ReadAllText(path));
            if (!doc.RootElement.TryGetProperty("FanControl", out var fc) || !fc.TryGetProperty("Controls", out var controls)) return map;
            foreach (var c in controls.EnumerateArray())
            {
                if (!c.TryGetProperty("Identifier", out var idEl) || !c.TryGetProperty("NickName", out var nickEl)) continue;
                var id = idEl.GetString();
                var nick = nickEl.GetString();
                if (id == null || string.IsNullOrWhiteSpace(nick) || !id.StartsWith("/lpc/")) continue;
                if (System.Text.RegularExpressions.Regex.IsMatch(nick, @"^(Fan #\d+|Control \d+.*)$")) continue;
                map[id] = char.ToUpperInvariant(nick[0]) + nick[1..];
            }
            if (map.Count > 0) Log.Info($"Imported {map.Count} fan names from FanControl");
        }
        catch (Exception ex) { Log.Warn($"FanControl name import skipped: {ex.Message}"); }
        return map;
    }

    AppConfig? LoadConfig()
    {
        try
        {
            if (!File.Exists(_cfgPath)) return null;
            var c = JsonSerializer.Deserialize(File.ReadAllText(_cfgPath), LumairJson.Default.AppConfig);
            if (c is not { Version: 2 }) { Log.Warn("Old or unknown config version, starting fresh"); return null; }
            Sanitize(c);
            return c;
        }
        catch (Exception ex) { Log.Error("Config unreadable, using defaults", ex); return null; }
    }

    void SaveConfig()
    {
        try
        {
            Directory.CreateDirectory(_dir);
            var tmp = _cfgPath + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(_cfg, LumairJson.Default.AppConfig));
            File.Move(tmp, _cfgPath, true);
        }
        catch (Exception ex) { Log.Error("Saving config failed", ex); }
    }

    IEnumerable<DeviceInfo> AllDevices() => _fans.Devices.Concat(_rgb.Devices).DistinctBy(d => d.Id);

    Profile Active => _cfg.Profiles.FirstOrDefault(p => p.Id == _cfg.ActiveProfileId) ?? _cfg.Profiles[0];

    double? MetricValue(string? id) =>
        string.IsNullOrEmpty(id) ? null :
        id == "/system/cpu/load" ? Math.Round(_sysLoad * 100, 1) :
        _fans.Metrics.FirstOrDefault(m => m.Id == id)?.Value;

    void ApplyLighting(bool save = false)
    {
        var l = Active.Lighting;
        _light.Apply(l, _cfg.Groups, _cfg.LightingGlobal.Fps, MetricValue(l.TempSource));
        if (save && _cfg.LightingGlobal.SaveToDevice && !_light.SoftwareRunning) _lightSaveAt = DateTime.UtcNow.AddSeconds(4);
    }

    // ================================================================== main loop

    void Loop()
    {
        while (!_stop)
        {
            int sleep;
            try { sleep = Tick(); }
            catch (Exception ex) { Log.Error("Tick failed", ex); sleep = 2000; }
            _wake.WaitOne(sleep);
        }
    }

    int Tick()
    {
        lock (_gate)
        {
            var now = DateTime.UtcNow;
            bool client = now - _lastClient < TimeSpan.FromSeconds(4);
            if (_hadClient && !client)
            {
                // The window closed: give the memory used for its replies back to Windows.
                GC.Collect(2, GCCollectionMode.Aggressive, true, true);
            }
            _hadClient = client;
            bool historyDue = _cfg.Monitoring.HistoryEnabled && now >= _nextHistory;
            var p = Active;

            // Only read the sensors something actually needs right now.
            var need = client || historyDue || _calib != null ? Need.All : Need.None;
            foreach (var fs in p.Fans.Where(f => f.Mode == FanMode.Curve)) need |= MetricIds.NeedFor(fs.TempSource);
            if (_light.UsesTemperature) need |= MetricIds.NeedFor(p.Lighting.TempSource);
            if (_cfg.Notifications.FanFailure && p.Fans.Any(f => f.Mode != FanMode.Auto)) need |= Need.Board | Need.Gpu;
            if (_cfg.Notifications.HighTemp) need |= MetricIds.NeedFor(_fans.CpuTempId) | MetricIds.NeedFor(_fans.GpuTempId);
            if (need != Need.None) UpdateFans(need);
            SampleSystem(now);

            bool identify = _state.Values.Any(s => s.IdentifyUntil > now);
            bool anyControlled = false;
            foreach (var f in _fans.Fans)
            {
                var fs = p.Fans.FirstOrDefault(x => x.Id == f.Id);
                if (fs == null) continue;
                ControlFan(f, fs, Channel(f.Id), _state[f.Id], now);
                if (fs.Mode != FanMode.Auto) anyControlled = true;
            }
            if (_calib != null) StepCalibration(now);

            if (_light.UsesTemperature && MetricValue(p.Lighting.TempSource) is double lt) _light.UpdateTemperature(lt);

            if (now >= _lightSaveAt)
            {
                _lightSaveAt = DateTime.MaxValue;
                _rgb.Save();
                Log.Info("Lighting stored in the controllers");
            }
            if (historyDue)
            {
                _history?.Add(now, id => MetricValue(id));
                _nextHistory = now.AddSeconds(client ? 1 : Math.Max(1, _cfg.Monitoring.HistoryIntervalSec));
            }
            CheckWarnings();
            if (_cfg.ProfileSwitching.AutoSwitch && now >= _nextAutoSwitch) { _nextAutoSwitch = now.AddSeconds(5); AutoSwitch(); }
            if (_cfg.General.AutoReconnect && now >= _nextReconnect) { _nextReconnect = now.AddSeconds(10); TryReconnect(); }
            if (client && now - _lastConflictScan > TimeSpan.FromSeconds(10)) { _lastConflictScan = now; _conflicts = Conflicts.Detect(); }

            // Sleep as long as possible. 1 s only while a curve, the window, a calibration or a pending save needs it.
            bool curves = p.Fans.Any(f => f.Mode == FanMode.Curve) || _light.UsesTemperature;
            if (curves || identify || _calib != null || _lightSaveAt != DateTime.MaxValue || client) return 1000;
            int sleep = anyControlled ? 5000 : 30000;
            if (_cfg.Monitoring.HistoryEnabled) sleep = Math.Min(sleep, (int)Math.Max(500, (_nextHistory - now).TotalMilliseconds));
            if (_cfg.ProfileSwitching.AutoSwitch) sleep = Math.Min(sleep, 5000);
            if (_cfg.Notifications.HighTemp) sleep = Math.Min(sleep, 5000);
            return sleep;
        }
    }

    void SampleSystem(DateTime now)
    {
        long idle, kernel, user;
        if (Native.GetSystemTimes(&idle, &kernel, &user))
        {
            long total = kernel + user;   // kernel time includes idle time
            long dt = total - _sysTotal, di = idle - _sysIdle;
            if (_sysTotal != 0 && dt > 0) _sysLoad = Math.Clamp(1 - di / (double)dt, 0, 1);
            _sysTotal = total; _sysIdle = idle;
        }
        double secs = (now - _lastCpuSample).TotalSeconds;
        if (secs < 0.5) return;
        long c, e, k, u;
        if (!Native.GetProcessTimes(Native.GetCurrentProcess(), &c, &e, &k, &u)) return;
        if (_lastCpu100ns != 0) _cpuPct = (k + u - _lastCpu100ns) / 1e7 / secs / Environment.ProcessorCount * 100;
        _lastCpu100ns = k + u;
        _lastCpuSample = now;
    }

    static bool IsGpuSource(string id) => id.StartsWith("/nvapi", StringComparison.Ordinal) || id.StartsWith("/sim/gpu", StringComparison.Ordinal);

    void ControlFan(FanChannel f, FanSettings fs, ChannelConfig ch, FanState st, DateTime now)
    {
        if (!f.Controllable) { TrackFailure(f, ch, st, now, null); return; }
        var cal = _cfg.Calibrations.FirstOrDefault(x => x.Id == f.Id);
        double target;
        bool smooth = false, critical = false;

        if (_calib?.Fan == f) target = _calib.Steps[_calib.Index];
        else if (st.IdentifyUntil > now) target = 100;
        else
        {
            switch (fs.Mode)
            {
                case FanMode.Auto:
                    // Hand the fan back to the BIOS / graphics driver once, then leave it alone.
                    if (st.LastMode != FanMode.Auto && (f.Touched || st.LastMode != null)) _fans.SetAuto(f);
                    st.LastMode = FanMode.Auto;
                    st.Current = double.NaN;
                    st.Reset();
                    TrackFailure(f, ch, st, now, null);
                    return;
                case FanMode.Manual:
                    target = fs.ManualPercent;
                    break;
                default:
                    var temp = MetricValue(fs.TempSource);
                    if (temp is not double t) { target = 100; critical = true; break; }   // failsafe: temperature unknown
                    double dt = st.LastEval == default ? 1 : Math.Clamp((now - st.LastEval).TotalSeconds, 0.1, 60);
                    st.LastEval = now;
                    double alpha = 1 - Math.Exp(-dt / Math.Max(0.1, fs.ResponseSec));
                    st.Ema = double.IsNaN(st.Ema) ? t : st.Ema + alpha * (t - st.Ema);
                    // Hysteresis: follow rises at once, only follow drops beyond the deadband.
                    if (double.IsNaN(st.Eff) || st.Ema > st.Eff) st.Eff = st.Ema;
                    else if (st.Eff - st.Ema > fs.Hysteresis) st.Eff = st.Ema + fs.Hysteresis;
                    target = Curve.Eval(fs.Curve, st.Eff);
                    double crit = IsGpuSource(fs.TempSource) ? _cfg.Cooling.GpuCritical : _cfg.Cooling.CpuCritical;
                    if (t >= crit) { target = 100; critical = true; }
                    smooth = true;
                    break;
            }
            if (!critical)
            {
                // Never stop fans behind a hub: only one of them (at most) is measured, so LUMAIR can't confirm the rest restart.
                bool zeroOk = fs.ZeroRpm && !ch.IsPump && !IsHub(ch) && f.Kind == FanKind.Motherboard && cal is { CanStop: true };
                double min = Math.Max(fs.MinPercent, cal?.MinStartPercent ?? 0);
                if (ch.IsPump) min = Math.Max(min, _cfg.Cooling.PumpMinPercent);
                target = zeroOk && target < 1 ? 0 : Math.Max(target, min);
                target = Math.Min(target, Math.Max(fs.MaxPercent, min));
            }
        }
        if (target > 0 || f.Kind == FanKind.Gpu) target = Math.Max(target, f.HwMin);
        target = Math.Clamp(target, 0, Math.Min(100, f.HwMax));

        // Ramp limit: up fast, down gently. Critical and failsafe skip it.
        if (smooth && !critical && !double.IsNaN(st.Current) && target > 0 && st.Current > 0)
            target = target > st.Current ? Math.Min(target, st.Current + 20) : Math.Max(target, st.Current - 4);
        st.Current = target;
        st.LastMode = fs.Mode;

        double write = target;
        if (fs.StartBoost && target > 0 && st.LastWritten is 0.0) st.BoostUntil = now.AddSeconds(2);
        if (st.BoostUntil > now) write = Math.Max(target, _cfg.Cooling.StartBoostPercent);

        bool changed = st.LastWritten is not double w || Math.Abs(w - write) >= 1;
        if (changed || now - st.LastWrite > TimeSpan.FromSeconds(15))
            if (_fans.Set(f, write)) { st.LastWritten = write; st.LastWrite = now; }
        TrackFailure(f, ch, st, now, write);
    }

    void TrackFailure(FanChannel f, ChannelConfig ch, FanState st, DateTime now, double? commanded)
    {
        if (f.Rpm is > 50) { st.SeenSpinning = true; st.ZeroSince = default; st.FailureReported = false; return; }
        if (f.Rpm is null || commanded is not >= 40 || !st.SeenSpinning || _calib?.Fan == f) { st.ZeroSince = default; return; }
        if (st.ZeroSince == default) st.ZeroSince = now;
        if (!st.FailureReported && now - st.ZeroSince > TimeSpan.FromSeconds(10) && _cfg.Notifications.FanFailure)
        {
            st.FailureReported = true;
            _events.Add("Cooling", "error", $"{(ch.IsPump ? "Pump" : "Fan")} stopped: {Name(f)}",
                IsHub(ch)
                    ? $"Set to {commanded:F0}% but the hub reports 0 RPM. Check the fan on the hub's speed port (usually port 1) and the hub's power cable."
                    : $"Set to {commanded:F0}% but reporting 0 RPM. Check the cable and the fan.", popup: _cfg.Notifications.TrayPopups);
        }
    }

    string Name(FanChannel f)
    {
        var n = Channel(f.Id).Name;
        return string.IsNullOrWhiteSpace(n) ? f.DefaultName : n;
    }

    void CheckWarnings()
    {
        if (!_cfg.Notifications.HighTemp) return;
        Check(_fans.CpuTempId, _cfg.Notifications.CpuWarn, ref _cpuHot, ref _cpuWarned, "CPU");
        Check(_fans.GpuTempId, _cfg.Notifications.GpuWarn, ref _gpuHot, ref _gpuWarned, "GPU");

        void Check(string? id, double warn, ref int hot, ref bool warned, string label)
        {
            if (MetricValue(id) is not double t) return;
            if (t >= warn)
            {
                if (++hot >= 3 && !warned)
                {
                    warned = true;
                    _events.Add("Cooling", "warning", $"High {label} temperature: {t:F0} °C",
                        $"Above your warning level of {warn:F0} °C.", popup: _cfg.Notifications.TrayPopups);
                }
            }
            else { hot = 0; if (t < warn - 5) warned = false; }
        }
    }

    // ================================================================== calibration

    public string? StartCalibration(string fanId)
    {
        lock (_gate)
        {
            if (_calib != null) return "Another fan is being calibrated.";
            var f = _fans.Fans.FirstOrDefault(x => x.Id == fanId);
            if (f == null) return "Unknown fan.";
            if (!f.Controllable || (!IsAdmin && !_sim)) return "This fan can't be controlled right now.";
            if (Channel(fanId).IsPump) return "Pumps are never calibrated: stopping a pump is unsafe.";
            if (f.Rpm == null) return HubNoRpm(Channel(fanId))
                ? "This hub doesn't report a speed, so it can't be calibrated. Set a minimum speed that keeps every fan spinning instead."
                : "This fan does not report RPM, so it can't be calibrated.";
            var steps = new List<double> { 100 };
            for (int p = 90; p >= (int)Math.Max(0, f.HwMin); p -= 10) steps.Add(p);
            _calib = new Calibration { Fan = f, Steps = steps, StepUntil = DateTime.UtcNow.AddSeconds(5) };
            _events.Add("Cooling", "info", $"Calibrating {Name(f)}", $"The fan steps from 100% down to {steps[^1]:F0}%. This takes about {5 + 3 * (steps.Count - 1)} seconds.");
            _wake.Set();
            return null;
        }
    }

    public void CancelCalibration()
    {
        lock (_gate)
        {
            if (_calib == null) return;
            _events.Add("Cooling", "warning", $"Calibration stopped: {Name(_calib.Fan)}");
            _state[_calib.Fan.Id].Reset();
            _calib = null;
            _wake.Set();
        }
    }

    void StepCalibration(DateTime now)
    {
        var c = _calib!;
        // Abort if the CPU gets warm while a fan is held low.
        if (MetricValue(_fans.CpuTempId) is double cpu && cpu >= _cfg.Cooling.CpuCritical - 10) { CancelCalibration(); return; }
        if (now < c.StepUntil) return;
        c.Points.Add(new CalibrationPoint { Percent = c.Steps[c.Index], Rpm = c.Fan.Rpm ?? 0 });
        c.Index++;
        if (c.Index < c.Steps.Count) { c.StepUntil = now.AddSeconds(3); return; }

        var pts = c.Points.OrderBy(p => p.Percent).ToList();
        var spinning = pts.Where(p => p.Rpm > 50).ToList();
        if (spinning.Count == 0)
        {
            // 0 RPM even at 100%: no speed signal at all (typically a hub that doesn't pass one on). Saving this would
            // wrongly say the fan "can stop", so keep nothing.
            _state[c.Fan.Id].Reset();
            _calib = null;
            _events.Add("Cooling", "warning", $"No speed signal: {Name(c.Fan)}",
                "It read 0 RPM even at 100%, so nothing was saved. If this header powers a fan hub, open the fan's Channel settings, turn on \"Fan hub\" and choose \"Hub reports no speed\".");
            return;
        }
        bool hub = IsHub(Channel(c.Fan.Id));
        var result = new FanCalibration
        {
            Id = c.Fan.Id, Points = pts, Date = DateTime.UtcNow,
            MaxRpm = pts.Max(p => p.Rpm),
            CanStop = !hub && pts.Any(p => p.Percent <= 0.5 && p.Rpm <= 50),
            // A hub's other fans can need more to start than the one that is measured, so leave a wider margin.
            MinStartPercent = Math.Min(100, spinning.Min(p => p.Percent) + (hub ? 15 : 10)),
        };
        // How does this fan react to control? Compare the speed at the lowest setting with full speed.
        double low = pts[0].Rpm, max = result.MaxRpm;
        if (low > 50 && low >= max * 0.85)
        {
            result.Responds = false;
            result.Note = max >= 2200
                ? $"Its speed barely changes ({max:F0} → {low:F0} RPM) and it runs fast: this looks like a pump. If it is, mark it as a pump."
                : $"Its speed barely changes ({max:F0} → {low:F0} RPM), so LUMAIR can't slow it down. This is usually a 3-pin fan on a header set to PWM mode: "
                  + "in the BIOS, set this header to DC (voltage) mode, then calibrate again.";
        }
        else if (!result.CanStop && result.MinStartPercent >= 40)
            result.Note = $"It only runs reliably from {result.MinStartPercent:F0}%: typical of a 3-pin fan controlled by voltage. LUMAIR keeps it at or above that.";
        else
            result.Note = $"It follows speed control smoothly from {result.MinStartPercent:F0}% to 100%{(result.CanStop ? " and can stop" : "")}.";
        _cfg.Calibrations.RemoveAll(x => x.Id == result.Id);
        _cfg.Calibrations.Add(result);
        _state[c.Fan.Id].Reset();
        _calib = null;
        SaveConfig();
        _events.Add("Cooling", result.Responds ? "success" : "warning",
            result.Responds ? $"Calibrated {Name(c.Fan)}" : $"{Name(c.Fan)} doesn't respond to speed control",
            $"Max {result.MaxRpm:F0} RPM, reliable from {result.MinStartPercent:F0}%{(result.CanStop ? ", can stop (zero RPM available)" : ", does not stop")}. {result.Note}");
    }

    // ================================================================== profiles / devices

    public void ActivateProfile(string id) { lock (_gate) Activate(id, false); }

    void Activate(string id, bool auto)
    {
        var p = _cfg.Profiles.FirstOrDefault(x => x.Id == id);
        if (p == null) return;
        bool same = p.Id == _cfg.ActiveProfileId;
        _cfg.ActiveProfileId = p.Id;
        _cfg.LightingManaged = true;   // an explicit profile choice is consent to manage lighting
        foreach (var s in _state.Values) s.Reset();
        ApplyLighting(save: true);
        SaveConfig();
        if (!same && _cfg.Notifications.ProfileChanges)
            _events.Add("Application", "info", auto ? $"Profile switched automatically to {p.Name}" : $"Profile changed to {p.Name}",
                popup: auto && _cfg.Notifications.TrayPopups);
        _wake.Set();
    }

    void AutoSwitch()
    {
        var rules = _cfg.ProfileSwitching.Rules.Where(r => r.Enabled && !string.IsNullOrWhiteSpace(r.Process)).ToList();
        if (rules.Count == 0) return;
        var running = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var pr in Process.GetProcesses()) { running.Add(pr.ProcessName); pr.Dispose(); }
        var hit = rules.FirstOrDefault(r => running.Contains(Path.GetFileNameWithoutExtension(r.Process.Trim())));
        if (hit != null && hit.ProfileId != _cfg.ActiveProfileId && _cfg.Profiles.Any(p => p.Id == hit.ProfileId))
        {
            if (!_autoSwitched) _autoPrevProfile = _cfg.ActiveProfileId;
            _autoSwitched = true;
            Activate(hit.ProfileId, auto: true);
        }
        else if (hit == null && _autoSwitched)
        {
            _autoSwitched = false;
            if (_autoPrevProfile != null) Activate(_autoPrevProfile, auto: true);
        }
    }

    void OnDeviceLost(string deviceId)
    {
        var d = _rgb.Devices.FirstOrDefault(x => x.Id == deviceId);
        if (d == null) return;
        Log.Warn($"{d.Name} stopped responding");
        if (_cfg.Notifications.ControllerDisconnect)
            _events.Add("Hardware", "error", $"{d.Name} disconnected",
                _cfg.General.AutoReconnect ? "LUMAIR will keep trying to reconnect." : "", popup: _cfg.Notifications.TrayPopups);
    }

    void TryReconnect()
    {
        foreach (var d in _rgb.Devices.Where(d => d.Status == "disconnected").ToList())
            if (_rgb.Reconnect(d.Id))
            {
                _events.Add("Hardware", "success", $"{d.Name} reconnected");
                ApplyLedCounts();
                if (_cfg.LightingManaged) ApplyLighting();
            }
    }

    public string? ReleaseDevice(string id, bool release)
    {
        lock (_gate)
        {
            var d = AllDevices().FirstOrDefault(x => x.Id == id);
            if (d == null) return "Unknown device.";
            if (!d.CanRelease) return "This device can't be released.";
            if (release)
            {
                _rgb.Release(id);
                if (!_cfg.ReleasedDevices.Contains(id)) _cfg.ReleasedDevices.Add(id);
                if (_cfg.LightingManaged) ApplyLighting();
                _events.Add("Hardware", "info", $"{d.Name} released", "LUMAIR stopped controlling it, so other software can use it.");
            }
            else
            {
                _cfg.ReleasedDevices.Remove(id);
                if (_rgb.Reconnect(id))
                {
                    ApplyLedCounts();
                    if (_cfg.LightingManaged) ApplyLighting();
                    _events.Add("Hardware", "success", $"{d.Name} reconnected");
                }
                else _events.Add("Hardware", "error", $"{d.Name} could not be reconnected");
            }
            SaveConfig();
            return null;
        }
    }

    public void RefreshDevices()
    {
        lock (_gate)
        {
            foreach (var d in _rgb.Devices.Where(d => d.Status != "released").ToList()) _rgb.Reconnect(d.Id);
            ApplyLedCounts();
            if (_cfg.LightingManaged) ApplyLighting();
            UpdateFans(Need.All);
            _conflicts = Conflicts.Detect();
            int n = AllDevices().Count(d => d.Status == "connected");
            _events.Add("Hardware", "info", "Device detection refreshed", $"{n} devices connected.");
        }
    }

    public void IdentifyFan(string id)
    {
        lock (_gate)
        {
            if (_state.TryGetValue(id, out var s)) s.IdentifyUntil = DateTime.UtcNow.AddSeconds(4);
            _wake.Set();
        }
    }

    /// <summary>Flashes a zone white for 3 s, then restores it.</summary>
    public void IdentifyZone(string id)
    {
        lock (_gate)
        {
            var z = _rgb.Zones.FirstOrDefault(x => x.Id == id);
            if (z == null || !z.Connected) return;
            _rgb.SetEffect(z, EffectMath.HardwareMode(Effect.Strobe), 0xFFFFFF, 4);
        }
        Task.Delay(3000).ContinueWith(_ =>
        {
            lock (_gate)
            {
                if (_cfg.LightingManaged) { ApplyLighting(); return; }
                var z = _rgb.Zones.FirstOrDefault(x => x.Id == id);
                if (z != null) _rgb.SetEffect(z, EffectMath.HardwareMode(Effect.RainbowWave), 0, 2);
            }
        });
    }

    // ================================================================== API for the app (pipe) and the tray

    public EngineStatus GetStatus()
    {
        lock (_gate)
        {
            var now = DateTime.UtcNow;
            bool wasIdle = now - _lastClient > TimeSpan.FromSeconds(4);
            _lastClient = now;
            if (wasIdle)
            {
                UpdateFans(Need.All);
                _conflicts = Conflicts.Detect();
                _lastConflictScan = now;
                _nextHistory = now;
                _wake.Set();
            }

            var p = Active;
            var s = new EngineStatus
            {
                Version = AppVersion, IsAdmin = IsAdmin, Simulated = _sim, ActiveProfileId = _cfg.ActiveProfileId, AutoSwitched = _autoSwitched,
                Conflicts = _conflicts, Warnings = new List<string>(_fans.Warnings),
                CpuTempId = _fans.CpuTempId, GpuTempId = _fans.GpuTempId, CpuLoadId = _fans.CpuLoadId ?? "/system/cpu/load", GpuLoadId = _fans.GpuLoadId,
                LightingManaged = _cfg.LightingManaged, SoftwareEffectsRunning = _light.SoftwareRunning,
                LastEventId = _events.LastId, UnreadEvents = _events.Unread,
                EngineCpuPercent = Math.Round(_cpuPct, 3), EngineMemoryMb = Math.Round(OwnPrivateMb(), 1),
                UptimeSec = (long)(now - _started).TotalSeconds,
                OpenPage = _openPage,
                Devices = AllDevices().ToList(),
            };
            _openPage = null;
            if (!IsAdmin && !_sim) s.Warnings.Insert(0, "The engine is not running as administrator, so it can't control fans.");
            if (_calib != null)
                s.Calibration = new CalibrationStatus
                {
                    FanId = _calib.Fan.Id, Step = _calib.Index + 1, Steps = _calib.Steps.Count,
                    Message = $"Holding {_calib.Steps[Math.Min(_calib.Index, _calib.Steps.Count - 1)]:F0}%",
                };
            foreach (var f in _fans.Fans)
            {
                var fs = p.Fans.FirstOrDefault(x => x.Id == f.Id) ?? new FanSettings();
                var ch = Channel(f.Id);
                var st = _state[f.Id];
                var cal = _cfg.Calibrations.FirstOrDefault(x => x.Id == f.Id);
                string state = _calib?.Fan == f ? "calibrating" : st.IdentifyUntil > now ? "identifying"
                    : !f.Controllable && f.Rpm == null ? "unavailable"
                    : f.Rpm == null ? "no-signal" : f.Rpm <= 50 ? "stopped" : "ok";
                s.Fans.Add(new FanStatus
                {
                    Id = f.Id, Name = Name(f), DeviceId = f.DeviceId, Kind = f.Kind, Rpm = f.Rpm, Percent = f.Percent,
                    Target = double.IsNaN(st.Current) ? null : Math.Round(st.Current),
                    Controllable = f.Controllable && (IsAdmin || _sim),
                    Mode = fs.Mode, IsPump = ch.IsPump, Hidden = ch.Hidden, HwMin = f.HwMin, HwMax = f.HwMax,
                    SupportsZeroRpm = f.Kind == FanKind.Motherboard && !ch.IsPump && !IsHub(ch) && cal is { CanStop: true },
                    TempSource = fs.TempSource, TempValue = MetricValue(fs.TempSource), State = state,
                    FanCount = IsHub(ch) ? ch.HubFans : 1, HubNoRpm = HubNoRpm(ch),
                });
            }
            foreach (var m in _fans.Metrics.Where(m => !m.Unreliable))
                s.Metrics.Add(new MetricValue { Id = m.Id, Name = m.Name, Group = m.Group, Kind = m.Kind, Unit = m.Unit, Value = m.Value });
            if (_fans.CpuLoadId == null)
                s.Metrics.Add(new MetricValue { Id = "/system/cpu/load", Name = "CPU Load", Group = "CPU", Kind = "load", Unit = "%", Value = MetricValue("/system/cpu/load") });
            foreach (var z in _rgb.Zones)
            {
                var n = Channel(z.Id).Name;
                s.Zones.Add(new ZoneInfo
                {
                    Id = z.Id, Name = string.IsNullOrWhiteSpace(n) ? z.Name : n, DeviceId = z.DeviceId, LedCount = z.LedCount,
                    LedCountConfigurable = z.Configurable, SupportsSpeed = z.SupportsSpeed, Connected = z.Connected,
                    HubFans = z.HubFans, LedsPerFan = z.LedsPerFan, Repeat = z.Repeat,
                });
            }
            return s;
        }
    }

    static double OwnPrivateMb()
    {
        Native.ProcessMemoryCounters pmc = default;
        pmc.cb = (uint)sizeof(Native.ProcessMemoryCounters);
        return Native.GetProcessMemoryInfo(Native.GetCurrentProcess(), &pmc, pmc.cb) ? (double)pmc.PrivateUsage / 1048576.0 : 0;
    }

    public AppConfig GetConfig()
    {
        lock (_gate) return Clone(_cfg);
    }

    static AppConfig Clone(AppConfig c) =>
        JsonSerializer.Deserialize(JsonSerializer.Serialize(c, LumairJson.Default.AppConfig), LumairJson.Default.AppConfig)!;

    public AppConfig SetConfig(AppConfig next)
    {
        lock (_gate)
        {
            Sanitize(next);
            bool lightChanged = LightKey(_cfg) != LightKey(next);
            bool autostart = next.General.StartWithWindows != _cfg.General.StartWithWindows;
            bool profileChanged = _cfg.ActiveProfileId != next.ActiveProfileId;
            _cfg = next;
            EnsureConfig();
            ApplyLedCounts();
            if (profileChanged) foreach (var s in _state.Values) s.Reset();
            if (lightChanged && _cfg.LightingManaged) ApplyLighting(save: true);
            if (autostart && !_sim) Autostart.Set(_cfg.General.StartWithWindows);
            if (profileChanged && _cfg.Notifications.ProfileChanges)
                _events.Add("Application", "info", $"Profile changed to {Active.Name}");
            SaveConfig();
            _wake.Set();
            return Clone(_cfg);
        }
    }

    static string LightKey(AppConfig c)
    {
        var prof = c.Profiles.FirstOrDefault(x => x.Id == c.ActiveProfileId);
        return (prof == null ? "" : JsonSerializer.Serialize(prof.Lighting, LumairJson.Default.LightingSettings))
            + "|" + string.Join(";", c.Groups.Select(g => g.Id + ":" + string.Join(",", g.ZoneIds)))
            + "|" + string.Join(";", c.Channels.Select(x => $"{x.Id}:{x.LedCount}:{x.HubFans}:{x.LedsPerFan}:{x.HubWiring}:{x.PerFanEffect}"))
            + "|" + c.LightingGlobal.Fps + "|" + c.LightingManaged;
    }

    static void Sanitize(AppConfig c)
    {
        if (c.Profiles.Count == 0) throw new InvalidOperationException("At least one profile is required.");
        foreach (var p in c.Profiles)
        {
            foreach (var f in p.Fans)
            {
                f.ManualPercent = Math.Clamp(f.ManualPercent, 0, 100);
                f.MinPercent = Math.Clamp(f.MinPercent, 0, 100);
                f.MaxPercent = Math.Clamp(f.MaxPercent, Math.Max(f.MinPercent, 20), 100);
                f.Hysteresis = Math.Clamp(f.Hysteresis, 0, 15);
                f.ResponseSec = Math.Clamp(f.ResponseSec, 0.5, 30);
                f.Curve = (f.Curve ?? new()).Where(pt => double.IsFinite(pt.Temp) && double.IsFinite(pt.Percent))
                    .Select(pt => new CurvePoint(Math.Clamp(pt.Temp, 0, 110), Math.Clamp(pt.Percent, 0, 100)))
                    .OrderBy(pt => pt.Temp).ToList();
                if (f.Curve.Count < 2) f.Curve = f.Id.Contains("nvapi") || f.Id.Contains("/gpu/") ? Presets.GpuCurve("Balanced") : Presets.CpuCurve("Balanced");
            }
            p.Lighting.Brightness = Math.Clamp(p.Lighting.Brightness, 0, 100);
            foreach (var fx in p.Lighting.Groups.Select(g => g.Effect).Append(p.Lighting.Global))
            {
                if (fx.Colors.Count == 0) fx.Colors.Add(0x8B5CF6);
                if (fx.Colors.Count > 16) fx.Colors = fx.Colors.Take(16).ToList();
                for (int i = 0; i < fx.Colors.Count; i++) fx.Colors[i] &= 0xFFFFFF;
                fx.Speed = Math.Clamp(fx.Speed, 0, 100);
                fx.Intensity = Math.Clamp(fx.Intensity, 0, 100);
                fx.Smoothness = Math.Clamp(fx.Smoothness, 0, 100);
                fx.Direction = fx.Direction == 1 ? 1 : 0;
            }
        }
        c.Cooling.PumpMinPercent = Math.Clamp(c.Cooling.PumpMinPercent, 30, 100);
        c.Cooling.CpuCritical = Math.Clamp(c.Cooling.CpuCritical, 60, 105);
        c.Cooling.GpuCritical = Math.Clamp(c.Cooling.GpuCritical, 60, 95);
        c.Cooling.StartBoostPercent = Math.Clamp(c.Cooling.StartBoostPercent, 30, 100);
        c.LightingGlobal.Fps = Math.Clamp(c.LightingGlobal.Fps, 10, 60);
        c.Monitoring.HistoryIntervalSec = Math.Clamp(c.Monitoring.HistoryIntervalSec, 1, 60);
        c.Notifications.CpuWarn = Math.Clamp(c.Notifications.CpuWarn, 50, 105);
        c.Notifications.GpuWarn = Math.Clamp(c.Notifications.GpuWarn, 50, 95);
        foreach (var ch in c.Channels)
        {
            ch.LedCount = Math.Clamp(ch.LedCount, 0, 240);
            ch.HubFans = Math.Clamp(ch.HubFans, 0, 12);
            ch.LedsPerFan = Math.Clamp(ch.LedsPerFan, 0, 120);
            ch.HubRpm = ch.HubRpm == "none" ? "none" : "one";
            ch.HubWiring = ch.HubWiring == "chain" ? "chain" : "mirror";
            ch.Visual = ch.Visual is "fans" or "strip" ? ch.Visual : "auto";
        }
    }

    public HistoryData History(int seconds) { lock (_gate) return _history?.Query(Math.Clamp(seconds, 10, 86400)) ?? new HistoryData(); }

    public string? ResolveConflict(string id)
    {
        var err = Conflicts.Resolve(id);
        lock (_gate)
        {
            _conflicts = Conflicts.Detect();
            if (err == null) _events.Add("Application", "success", "Conflicting software stopped", id);
            else _events.Add("Application", "error", "Could not stop conflicting software", err);
        }
        return err;
    }

    public void ResetConfig()
    {
        lock (_gate)
        {
            HandFansBack();
            _cfg = new AppConfig { SetupDone = true };
            EnsureConfig();
            ApplyLedCounts();
            foreach (var s in _state.Values) { s.Reset(); s.LastMode = null; }
            SaveConfig();
            _events.Add("Application", "warning", "Settings reset to defaults", "All fans are back on BIOS control. Lighting was left as it is.");
        }
    }

    void HandFansBack() { foreach (var f in _fans.Fans.Where(f => f.Touched)) _fans.SetAuto(f); }

    public string ReadLog()
    {
        try
        {
            using var fs = new FileStream(Path.Combine(_dir, "engine.log"), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var r = new StreamReader(fs);
            return r.ReadToEnd();
        }
        catch (Exception ex) { return ex.Message; }
    }

    string? _openPage;
    public void RequestPage(string page) { lock (_gate) _openPage = page; }

    // tray helpers
    public List<(string Id, string Name)> ProfileList() { lock (_gate) return _cfg.Profiles.Select(p => (p.Id, p.Name)).ToList(); }
    public string ActiveProfileId { get { lock (_gate) return _cfg.ActiveProfileId; } }
    public bool LightingOn { get { lock (_gate) return _cfg.LightingManaged && Active.Lighting.Enabled; } }

    public void SetLightingEnabled(bool on)
    {
        lock (_gate)
        {
            Active.Lighting.Enabled = on;
            _cfg.LightingManaged = true;
            ApplyLighting(save: true);
            SaveConfig();
            _events.Add("Lighting", "info", on ? "Lighting turned on" : "Lighting turned off");
            _wake.Set();
        }
    }

    /// <summary>After sleep the Super I/O and the RGB controllers may have reset: write everything again.</summary>
    public void OnResume()
    {
        lock (_gate)
        {
            foreach (var st in _state.Values) { st.Reset(); st.LastMode = null; }
            if (_cfg.LightingManaged) ApplyLighting();
            _events.Add("Application", "info", "Resumed from sleep", "Fan and lighting settings were applied again.");
            _wake.Set();
        }
    }

    /// <summary>Gives every fan LUMAIR touched back to the BIOS or graphics driver. Safe to call more than once.</summary>
    public void RestoreFans()
    {
        lock (_gate)
        {
            if (_restored) return;
            _restored = true;
            if (_cfg.Cooling.RestoreOnExit) HandFansBack();
        }
    }

    public void Dispose()
    {
        _stop = true;
        _wake.Set();
        _thread?.Join(3000);
        RestoreFans();
        _light.Dispose();
        _rgb.Dispose();
        _fans.Dispose();
        Log.Info("Engine stopped");
    }
}

internal static class Curve
{
    public static double Eval(List<CurvePoint> pts, double t)
    {
        if (pts.Count == 0) return 100;
        if (t <= pts[0].Temp) return pts[0].Percent;
        for (int i = 1; i < pts.Count; i++)
        {
            if (t > pts[i].Temp) continue;
            var a = pts[i - 1]; var b = pts[i];
            double span = b.Temp - a.Temp;
            return span <= 0 ? b.Percent : a.Percent + (b.Percent - a.Percent) * (t - a.Temp) / span;
        }
        return pts[^1].Percent;
    }
}
