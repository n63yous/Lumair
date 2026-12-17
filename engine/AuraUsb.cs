using System.Text;

namespace Lumair.Engine;

/// <summary>
/// ASUS Aura USB mainboard controller (e.g. 0B05:19AF "AURA LED Controller").
/// Protocol per the OpenRGB project's AsusAuraUSBController / AsusAuraMainboardController (GPL-2.0).
/// </summary>
internal sealed class AuraUsb : IDisposable
{
    public sealed record Channel(string Id, string Name, byte EffectChannel, byte DirectChannel, byte NumLeds, bool Addressable);

    static readonly ushort[] Pids = { 0x19AF, 0x18F3, 0x1939, 0x1AA6, 0x1BED };
    const ushort Vid = 0x0B05, UsagePage = 0xFF72;
    const int LedsPerPacket = 20;

    readonly HidDevice _dev;
    public string Firmware { get; private set; } = "";
    public ushort Pid { get; private set; }
    public List<Channel> Channels { get; } = new();

    AuraUsb(HidDevice dev) { _dev = dev; }

    public static AuraUsb? Open()
    {
        foreach (var pid in Pids)
        {
            var dev = HidDevice.Open(Vid, pid, UsagePage);
            if (dev == null) continue;
            var aura = new AuraUsb(dev) { Pid = pid };
            if (aura.Init()) return aura;
            aura.Dispose();
        }
        return null;
    }

    static byte[] Packet(byte cmd)
    {
        var b = new byte[65];
        b[0] = 0xEC;
        b[1] = cmd;
        return b;
    }

    byte[]? Request(byte cmd, byte expect)
    {
        _dev.Flush();
        if (!_dev.Write(Packet(cmd))) return null;
        var buf = new byte[Math.Max(65, _dev.InputLength)];
        for (int i = 0; i < 4; i++)
        {
            int n = _dev.Read(buf, 400);
            if (n <= 0) return null;
            if (buf[0] == 0xEC && buf[1] == expect) return buf;
        }
        return null;
    }

    bool Init()
    {
        var fw = Request(0x82, 0x02);
        if (fw != null) Firmware = Encoding.ASCII.GetString(fw, 2, 16).TrimEnd('\0', ' ');
        var cfg = Request(0xB0, 0x30);
        if (cfg == null) { Log.Warn("Aura USB: could not read config table"); return false; }
        var table = cfg.AsSpan(4, 60).ToArray();

        int mbLeds = table[0x1B];
        int rgbHeaders = table[0x1D];
        int argbHeaders = table[0x02];
        if (mbLeds < rgbHeaders) rgbHeaders = 0;
        bool argbFromZero = Firmware.StartsWith("AULA3-AR32", StringComparison.Ordinal);

        byte effectCh = 0;
        if (mbLeds > 0)
        {
            byte mbCh = argbFromZero ? (byte)argbHeaders : effectCh;
            string name = rgbHeaders > 0 ? "Motherboard & 12V RGB headers" : "Motherboard lighting";
            Channels.Add(new Channel("aura:mb", name, mbCh, 0x04, (byte)mbLeds, false));
            if (!argbFromZero) effectCh++;
        }
        for (int i = 0; i < argbHeaders; i++)
        {
            Channels.Add(new Channel($"aura:argb{i + 1}", $"ARGB Header {i + 1}", effectCh, (byte)i, 1, true));
            effectCh++;
        }

        var gen1 = Packet(0x52);
        gen1[2] = 0x53; gen1[3] = 0x00; gen1[4] = 0x01;
        _dev.Write(gen1);

        Log.Info($"Aura USB: firmware '{Firmware}', {mbLeds} mainboard LEDs, {rgbHeaders} RGB headers, {argbHeaders} ARGB headers");
        return true;
    }

    /// <summary>Hardware effect (runs inside the controller).</summary>
    public bool SetEffect(int channelIndex, byte mode, byte r, byte g, byte b)
    {
        var ch = Channels[channelIndex];
        var fx = Packet(0x35);
        fx[2] = ch.EffectChannel;
        fx[3] = 0x00;
        fx[4] = 0x00;
        fx[5] = mode;
        if (!_dev.Write(fx)) return false;
        return mode == 0xFF || SetColor(channelIndex, r, g, b);
    }

    public bool SetColor(int channelIndex, byte r, byte g, byte b)
    {
        int start = 0;
        for (int i = 0; i < channelIndex; i++) start += Channels[i].NumLeds;
        int count = Channels[channelIndex].NumLeds;
        if (start + count > 16 || 5 + 3 * (start + count) > 65) return true;
        ushort mask = (ushort)(((1 << count) - 1) << start);
        var c = Packet(0x36);
        c[2] = (byte)(mask >> 8);
        c[3] = (byte)(mask & 0xFF);
        c[4] = 0x00;
        for (int i = 0; i < count; i++)
        {
            int o = 5 + 3 * (start + i);
            c[o] = r; c[o + 1] = g; c[o + 2] = b;
        }
        return _dev.Write(c);
    }

    /// <summary>Switches a channel to per-LED direct mode.</summary>
    public bool EnterDirect(int channelIndex) => SetEffect(channelIndex, 0xFF, 0, 0, 0);

    /// <summary>Per-LED colors (0xRRGGBB), max 20 LEDs per packet, last packet applies.</summary>
    public bool SendDirect(int channelIndex, ReadOnlySpan<uint> colors)
    {
        byte device = Channels[channelIndex].DirectChannel;
        int total = colors.Length, sent = 0;
        while (sent < total)
        {
            int n = Math.Min(LedsPerPacket, total - sent);
            byte cmd = device;
            if (sent + n >= total) cmd |= 0x80;            // apply
            if (sent > 255) cmd |= 0x10;                    // 8-bit offset overflow
            var p = Packet(0x40);
            p[2] = cmd;
            p[3] = (byte)(sent & 0xFF);
            p[4] = (byte)n;
            for (int i = 0; i < n; i++)
            {
                uint c = colors[sent + i];
                p[5 + i * 3] = (byte)(c >> 16);
                p[6 + i * 3] = (byte)(c >> 8);
                p[7 + i * 3] = (byte)c;
            }
            if (!_dev.Write(p, 200)) return false;
            sent += n;
        }
        return true;
    }

    public bool Commit()
    {
        var c = Packet(0x3F);
        c[2] = 0x55;
        return _dev.Write(c);
    }

    public void Dispose() => _dev.Dispose();
}
