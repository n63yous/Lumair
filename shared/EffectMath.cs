namespace Lumair.Shared;

/// <summary>
/// The LUMAIR effect library. Hardware effects run inside the RGB controllers (zero CPU).
/// Software effects are rendered per LED by the engine only while active.
/// app/src/lib/effects.ts mirrors this file 1:1 so the preview matches the hardware output.
/// </summary>
public static class EffectMath
{
    public static bool IsHardware(Effect e) => e is Effect.Off or Effect.Static or Effect.RainbowWave or Effect.Breathing
        or Effect.ColorCycle or Effect.Strobe or Effect.Temperature;

    /// <summary>True if the effect needs continuous frames (a static software gradient is written once).</summary>
    public static bool IsAnimated(EffectSettings s) => !IsHardware(s.Effect) && !(s.Effect == Effect.Gradient && s.Speed == 0);

    /// <summary>Mode number shared by the ASUS Aura USB and ENE controllers.</summary>
    public static byte HardwareMode(Effect e) => e switch
    {
        Effect.Off => 0,
        Effect.Static => 1,
        Effect.Breathing => 2,
        Effect.Strobe => 3,
        Effect.ColorCycle => 4,
        Effect.RainbowWave => 11,
        Effect.Temperature => 1,
        _ => 1,
    };

    public static double Rate(int speed) => 0.15 + Math.Clamp(speed, 0, 100) / 100.0 * 2.85;

    static uint C(EffectSettings s, int i) => s.Colors.Count == 0 ? 0x8B5CF6 : s.Colors[((i % s.Colors.Count) + s.Colors.Count) % s.Colors.Count];

    static double Frac(double x) => x - Math.Floor(x);

    public static uint Rgb(double r, double g, double b) =>
        (uint)Math.Clamp((int)Math.Round(r), 0, 255) << 16 | (uint)Math.Clamp((int)Math.Round(g), 0, 255) << 8 | (uint)Math.Clamp((int)Math.Round(b), 0, 255);

    public static uint Scale(uint c, double k) => Rgb(((c >> 16) & 0xFF) * k, ((c >> 8) & 0xFF) * k, (c & 0xFF) * k);

    public static uint Mix(uint a, uint b, double t)
    {
        t = Math.Clamp(t, 0, 1);
        double L(int sh) => ((a >> sh) & 0xFF) + ((double)((b >> sh) & 0xFF) - ((a >> sh) & 0xFF)) * t;
        return Rgb(L(16), L(8), L(0));
    }

    public static uint Hsv(double h, double s, double v)
    {
        h = Frac(h / 360.0) * 6;
        int i = (int)Math.Floor(h);
        double f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
        var (r, g, b) = i switch { 0 => (v, t, p), 1 => (q, v, p), 2 => (p, v, t), 3 => (p, q, v), 4 => (t, p, v), _ => (v, p, q) };
        return Rgb(r * 255, g * 255, b * 255);
    }

    public static double Hash(int x, int y)
    {
        unchecked
        {
            uint h = (uint)(x * 374761393 + y * 668265263);
            h = (h ^ (h >> 13)) * 1274126177u;
            h ^= h >> 16;
            return (h & 0xFFFF) / 65535.0;
        }
    }

    public static double Noise(double x, double y)
    {
        int xi = (int)Math.Floor(x), yi = (int)Math.Floor(y);
        double xf = x - xi, yf = y - yi;
        double u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
        double a = Hash(xi, yi), b = Hash(xi + 1, yi), c = Hash(xi, yi + 1), d = Hash(xi + 1, yi + 1);
        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }

    /// <summary>Soft step between colors: smoothness 0 = hard cut, 100 = continuous blend.</summary>
    static double Soft(double f, int smoothness)
    {
        double hold = 1 - Math.Clamp(smoothness, 0, 100) / 100.0;
        if (f <= hold) return 0;
        if (hold >= 1) return 0;
        double x = (f - hold) / (1 - hold);
        return x * x * (3 - 2 * x);
    }

    static uint Sequence(EffectSettings s, double phase)
    {
        int n = Math.Max(1, s.Colors.Count);
        int i = (int)Math.Floor(phase);
        return Mix(C(s, i), C(s, i + 1), Soft(Frac(phase), s.Smoothness));
    }

    static uint GradientAt(EffectSettings s, double x, bool cyclic)
    {
        int n = Math.Max(1, s.Colors.Count);
        if (n == 1) return C(s, 0);
        if (cyclic) { double p = Frac(x) * n; int i = (int)Math.Floor(p); return Mix(C(s, i), C(s, i + 1), p - i); }
        double q = Math.Clamp(x, 0, 1) * (n - 1);
        int j = Math.Min((int)Math.Floor(q), n - 2);
        return Mix(C(s, j), C(s, j + 1), q - j);
    }

    static uint FireColor(double heat)
    {
        (double t, uint c)[] stops = { (0, 0x000000), (0.3, 0x8A0000), (0.55, 0xFF3A00), (0.78, 0xFF9A00), (1, 0xFFE08A) };
        heat = Math.Clamp(heat, 0, 1);
        for (int i = 1; i < stops.Length; i++)
            if (heat <= stops[i].t) return Mix(stops[i - 1].c, stops[i].c, (heat - stops[i - 1].t) / (stops[i].t - stops[i - 1].t));
        return stops[^1].c;
    }

    /// <summary>Blue (cool) → cyan → green → yellow → red (hot).</summary>
    public static uint TemperatureColor(double t)
    {
        (double T, uint C)[] stops = { (35, 0x0060FF), (50, 0x00FFC0), (62, 0x30FF00), (72, 0xFFD000), (82, 0xFF0000) };
        if (t <= stops[0].T) return stops[0].C;
        for (int i = 1; i < stops.Length; i++)
            if (t <= stops[i].T) return Mix(stops[i - 1].C, stops[i].C, (t - stops[i - 1].T) / (stops[i].T - stops[i - 1].T));
        return stops[^1].C;
    }

    /// <param name="pos">Position of the LED within its group, 0..1.</param>
    /// <param name="index">LED index within its group (for noise).</param>
    /// <param name="t">Seconds.</param>
    /// <param name="temp">Temperature for the Temperature effect.</param>
    /// <param name="load">0..1 CPU load for the Reactive effect.</param>
    public static uint Pixel(EffectSettings s, double pos, int index, double t, double temp, double load)
    {
        double rate = Rate(s.Speed);
        double dir = s.Direction == 0 ? 1 : -1;
        double p = s.Direction == 0 ? pos : 1 - pos;
        double inten = Math.Clamp(s.Intensity, 0, 100) / 100.0;
        switch (s.Effect)
        {
            case Effect.Off: return 0;
            case Effect.Static: return C(s, 0);
            case Effect.RainbowWave: return Hsv(pos * 360 - dir * t * rate * 90, 1, 1);
            case Effect.Breathing:
                {
                    double k = 0.5 - 0.5 * Math.Cos(2 * Math.PI * t * rate * 0.25);
                    return Scale(C(s, 0), 0.04 + 0.96 * k);
                }
            case Effect.ColorCycle: return Hsv(t * rate * 60, 1, 1);
            case Effect.ColorShift: return Sequence(s, t * rate * 0.25 + inten * p * Math.Max(1, s.Colors.Count));
            case Effect.Meteor:
                {
                    double tail = 0.1 + inten * 0.6;
                    double d = Frac(t * rate * 0.35) * (1 + tail) - p;
                    if (d < 0 || d > tail) return 0;
                    double k = Math.Pow(1 - d / tail, 2.2);
                    double sparkle = d < 0.03 ? 1 : 0.7 + 0.3 * Hash(index, (int)Math.Floor(t * 20));
                    return Scale(C(s, 0), k * sparkle);
                }
            case Effect.Strobe: return Frac(t * rate * 2) < 0.15 ? C(s, 0) : 0;
            case Effect.Comet:
                {
                    double tail = 0.15 + inten * 0.6;
                    double d = Frac(t * rate * 0.3) * (1 + tail) - p;
                    if (d < 0 || d > tail) return 0;
                    double k = 1 - d / tail;
                    return Scale(Mix(C(s, 0), C(s, 1), d / tail), Math.Pow(k, 1.4));
                }
            case Effect.Gradient:
                {
                    bool animated = s.Speed > 0;
                    double x = animated ? Frac(pos - dir * t * rate * 0.1) : p;
                    return GradientAt(s, x, animated);
                }
            case Effect.Fire:
                {
                    double heat = Noise(index * 0.45, t * rate * 1.8) * 0.75 + Noise(index * 1.3 + 7, t * rate * 4) * 0.25;
                    return FireColor(heat * (0.6 + inten * 0.7));
                }
            case Effect.Aurora:
                {
                    double a = 0.5 + 0.5 * Math.Sin(pos * 8.17 + t * rate * 0.8);
                    double b = 0.5 + 0.5 * Math.Sin(pos * 4.4 - t * rate * 0.55 + 1.7);
                    uint col = Mix(Mix(C(s, 0), C(s, 1), a), C(s, 2), b * 0.5);
                    double wave = 0.5 + 0.5 * Math.Sin(pos * 9 + t * rate * 1.3);
                    return Scale(col, 1 - inten * 0.65 * (1 - wave));
                }
            case Effect.Reactive:
                {
                    double l = Math.Clamp(load, 0, 1);
                    double wave = 0.5 + 0.5 * Math.Sin(pos * 12 - t * (1 + l * 6) * rate);
                    double k = (0.25 + 0.75 * l) * (1 - inten * 0.5 * (1 - wave));
                    return Scale(Mix(C(s, 0), C(s, 1), l), k);
                }
            case Effect.Temperature: return TemperatureColor(temp);
            case Effect.Custom:
                {
                    double dur = 0.5 + (100 - Math.Clamp(s.Speed, 0, 100)) / 100.0 * 4.5;
                    return Sequence(s, t / dur + inten * p * Math.Max(1, s.Colors.Count));
                }
        }
        return 0;
    }

    /// <summary>The single color a hardware effect is given (Static/Breathing/Strobe/Temperature).</summary>
    public static uint HardwareColor(EffectSettings s, double temp) =>
        s.Effect == Effect.Temperature ? TemperatureColor(temp) : C(s, 0);
}
