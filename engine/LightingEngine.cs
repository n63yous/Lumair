using System.Diagnostics;
using Lumair.Shared;

namespace Lumair.Engine;

/// <summary>
/// Applies lighting settings to every zone. Hardware effects are written once and then cost nothing.
/// A frame loop runs only while at least one zone shows an animated software effect.
/// </summary>
internal sealed class LightingEngine : IDisposable
{
    sealed class Plan
    {
        public required RgbZone Zone;
        public required EffectSettings Fx;
        public int Offset, Total, Unit = 1;
        public bool Software;
        public uint[] Buf = Array.Empty<uint>();
        public uint[] Last = Array.Empty<uint>();
        public uint HwColor;
        public bool Written;
    }

    readonly IRgbHardware _rgb;
    readonly Func<double> _load;
    readonly object _gate = new();
    readonly AutoResetEvent _wake = new(false);
    readonly Stopwatch _clock = Stopwatch.StartNew();
    List<Plan> _plans = new();
    int _brightness = 100, _fps = 30;
    double _temp = 40;
    Thread? _thread;
    volatile bool _stop, _animating;
    public Action<RgbZone>? DeviceLost;

    public bool SoftwareRunning => _animating;

    public LightingEngine(IRgbHardware rgb, Func<double> load) { _rgb = rgb; _load = load; }

    public static EffectSettings Resolve(LightingSettings s, List<DeviceGroup> groups, string zoneId, out DeviceGroup? group)
    {
        group = null;
        if (!s.Enabled) return new EffectSettings { Effect = Effect.Off };
        if (!s.Sync)
            foreach (var g in groups)
            {
                if (!g.ZoneIds.Contains(zoneId)) continue;
                var gl = s.Groups.FirstOrDefault(x => x.GroupId == g.Id);
                if (gl == null) continue;
                group = g;
                return gl.Effect;
            }
        return s.Global;
    }

    static int HwSpeed(int speed) => Math.Clamp((int)Math.Round(speed / 25.0), 0, 4);

    /// <summary>Applies everything. <paramref name="temp"/> feeds the Temperature effect.</summary>
    public void Apply(LightingSettings s, List<DeviceGroup> groups, int fps, double? temp)
    {
        lock (_gate)
        {
            _brightness = Math.Clamp(s.Brightness, 0, 100);
            _fps = Math.Clamp(fps, 10, 60);
            if (temp is double tv) _temp = tv;
            var plans = new List<Plan>();
            var zones = _rgb.Zones.Where(z => z.Connected).ToList();
            foreach (var z in zones)
            {
                var fx = Resolve(s, groups, z.Id, out var g);
                var members = g == null ? zones : zones.Where(x => g.ZoneIds.Contains(x.Id)).OrderBy(x => g.ZoneIds.IndexOf(x.Id)).ToList();
                int offset = 0;
                foreach (var m in members) { if (m == z) break; offset += m.Unit; }
                plans.Add(new Plan
                {
                    Zone = z, Fx = fx, Offset = offset, Total = Math.Max(1, members.Sum(m => m.Unit)), Unit = z.Unit,
                    Software = !EffectMath.IsHardware(fx.Effect),
                    Buf = new uint[Math.Max(1, z.LedCount)], Last = new uint[Math.Max(1, z.LedCount)],
                });
            }
            _plans = plans;
            foreach (var p in _plans)
            {
                try
                {
                    if (p.Software) { RenderAndWrite(p, force: true); continue; }
                    p.HwColor = EffectMath.Scale(EffectMath.HardwareColor(p.Fx, _temp), _brightness / 100.0);
                    if (!_rgb.SetEffect(p.Zone, EffectMath.HardwareMode(p.Fx.Effect), p.HwColor, HwSpeed(p.Fx.Speed))) DeviceLost?.Invoke(p.Zone);
                }
                catch (Exception ex) { Log.Error($"Lighting apply failed on {p.Zone.Id}", ex); }
            }
            _animating = _plans.Any(p => p.Software && EffectMath.IsAnimated(p.Fx));
        }
        if (_animating) EnsureThread();
        _wake.Set();
    }

    /// <summary>Called on the engine tick with the latest temperature: updates Temperature zones only when the color visibly changes.</summary>
    public void UpdateTemperature(double temp)
    {
        lock (_gate)
        {
            _temp = temp;
            foreach (var p in _plans.Where(p => p.Fx.Effect == Effect.Temperature))
            {
                uint c = EffectMath.Scale(EffectMath.TemperatureColor(temp), _brightness / 100.0);
                if (Distance(c, p.HwColor) < 24) continue;
                p.HwColor = c;
                if (!_rgb.SetColor(p.Zone, c)) DeviceLost?.Invoke(p.Zone);
            }
        }
    }

    public bool UsesTemperature { get { lock (_gate) return _plans.Any(p => p.Fx.Effect == Effect.Temperature); } }
    public bool UsesLoad { get { lock (_gate) return _plans.Any(p => p.Fx.Effect == Effect.Reactive); } }

    static int Distance(uint a, uint b) =>
        Math.Abs((int)((a >> 16) & 0xFF) - (int)((b >> 16) & 0xFF)) + Math.Abs((int)((a >> 8) & 0xFF) - (int)((b >> 8) & 0xFF)) + Math.Abs((int)(a & 0xFF) - (int)(b & 0xFF));

    void RenderAndWrite(Plan p, bool force)
    {
        double t = _clock.Elapsed.TotalSeconds, load = _load();
        double k = _brightness / 100.0;
        for (int i = 0; i < p.Buf.Length; i++)
        {
            int gi = p.Offset + i % p.Unit;   // hub fans that repeat the effect start over at each fan
            double pos = (gi + 0.5) / p.Total;
            p.Buf[i] = EffectMath.Scale(EffectMath.Pixel(p.Fx, pos, gi, t, _temp, load), k);
        }
        if (!force && p.Written && p.Buf.AsSpan().SequenceEqual(p.Last)) return;
        if (!_rgb.WriteDirect(p.Zone, p.Buf)) { DeviceLost?.Invoke(p.Zone); return; }
        p.Buf.CopyTo(p.Last, 0);
        p.Written = true;
    }

    void EnsureThread()
    {
        if (_thread is { IsAlive: true }) return;
        _thread = new Thread(Loop) { IsBackground = true, Name = "lighting-frames" };
        _thread.Start();
    }

    void Loop()
    {
        var sw = Stopwatch.StartNew();
        while (!_stop)
        {
            if (!_animating) { _wake.WaitOne(); continue; }
            long start = sw.ElapsedMilliseconds;
            lock (_gate)
            {
                foreach (var p in _plans)
                {
                    if (!p.Software || !EffectMath.IsAnimated(p.Fx) || !p.Zone.Connected) continue;
                    try { RenderAndWrite(p, force: false); }
                    catch (Exception ex) { Log.Error($"Frame failed on {p.Zone.Id}", ex); }
                }
            }
            int frame = 1000 / _fps;
            int wait = (int)Math.Max(1, frame - (sw.ElapsedMilliseconds - start));
            _wake.WaitOne(wait);
        }
    }

    public void Dispose()
    {
        _stop = true;
        _wake.Set();
        _thread?.Join(1000);
    }
}
