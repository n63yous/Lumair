using System.Text;

namespace Lumair.Engine;

/// <summary>
/// ENE RGB controller on ASUS graphics cards (TUF / ROG STRIX RTX 30-series, I2C address 0x67),
/// reached through NvAPI. Register map per OpenRGB's ENESMBusController (GPL-2.0).
/// Effects run on the card itself.
/// </summary>
internal sealed class EneGpu
{
    const ushort RegDeviceName = 0x1000, RegConfigTable = 0x1C00, RegColorsDirect = 0x8000, RegColorsDirectV2 = 0x8100,
        RegColorsEffect = 0x8010, RegDirect = 0x8020, RegMode = 0x8021, RegSpeed = 0x8022,
        RegDirection = 0x8023, RegApply = 0x80A0, RegColorsEffectV2 = 0x8160;
    const byte ApplyVal = 0x01, SaveVal = 0xAA;

    readonly nint _gpu;
    readonly byte _addr;
    ushort _effectReg, _directReg;
    bool _direct;
    public int LedCount { get; private set; }
    public string Version { get; private set; } = "";
    public string Name { get; }

    EneGpu(nint gpu, byte addr, string name) { _gpu = gpu; _addr = addr; Name = name; }

    /// <summary>Probes every NVIDIA GPU made by ASUS for an ENE chip at 0x67.</summary>
    public static EneGpu? Detect()
    {
        foreach (var g in NvApi.EnumGpus())
        {
            uint subVendor = g.SubSystemId & 0xFFFF;
            if (subVendor != 0x1043) continue; // ASUS board partner only
            const byte addr = 0x67;
            if (!Probe(g.Handle, addr)) continue;
            var ene = new EneGpu(g.Handle, addr, "Graphics card");
            ene.Init();
            Log.Info($"ENE GPU RGB: version '{ene.Version}', {ene.LedCount} LEDs (PCI {g.DeviceId:X8}/{g.SubSystemId:X8})");
            return ene;
        }
        return null;
    }

    /// <summary>ENE chips answer registers 0xA0..0xAF with 0x00..0x0F; anything else is not ours.</summary>
    static bool Probe(nint gpu, byte addr)
    {
        int res = NvApi.ReadByte(gpu, addr);
        if (res < 0) res = NvApi.ReadByteData(gpu, addr, 0x00);
        if (res < 0) return false;
        for (int i = 0xA0; i < 0xB0; i++)
            if (NvApi.ReadByteData(gpu, addr, (byte)i) != i - 0xA0) return false;
        return true;
    }

    void SetPointer(ushort reg) =>
        NvApi.WriteWordData(_gpu, _addr, 0x00, (ushort)(((reg << 8) & 0xFF00) | ((reg >> 8) & 0x00FF)));

    int Read(ushort reg) { SetPointer(reg); return NvApi.ReadByteData(_gpu, _addr, 0x81); }

    void Write(ushort reg, byte v) { SetPointer(reg); NvApi.WriteByteData(_gpu, _addr, 0x01, v); }

    void WriteBlock(ushort reg, ReadOnlySpan<byte> data)
    {
        SetPointer(reg);
        if (!NvApi.WriteBlockData(_gpu, _addr, 0x03, data))
            foreach (var b in data) NvApi.WriteByteData(_gpu, _addr, 0x01, b);
    }

    void Init()
    {
        var name = new byte[16];
        for (int i = 0; i < 16; i++) name[i] = (byte)Math.Max(0, Read((ushort)(RegDeviceName + i)));
        Version = Encoding.ASCII.GetString(name).Split('\0')[0];
        var cfg = new byte[64];
        for (int i = 0; i < 64; i++) cfg[i] = (byte)Math.Max(0, Read((ushort)(RegConfigTable + i)));

        bool v2 = Version.StartsWith("AUMA0-E6K5", StringComparison.Ordinal) || Version.StartsWith("AUDA0-E6K5", StringComparison.Ordinal);
        _effectReg = v2 ? RegColorsEffectV2 : RegColorsEffect;
        _directReg = v2 ? RegColorsDirectV2 : RegColorsDirect;
        bool countAt3 = Version is "AUMA0-E6K5-0107" or "AUMA0-E6K5-1110" or "AUMA0-E6K5-1111" or "AUMA0-E6K5-1107"
            or "AUMA0-E6K5-0008" or "AUMA0-E6K5-1113" or "AUMA0-E6K5-1114";
        LedCount = countAt3 ? cfg[3] : cfg[2];
        if (LedCount is <= 0 or > 40) LedCount = Math.Clamp((int)cfg[2], 1, 40);
    }

    /// <summary>speed: 0 = slowest … 4 = fastest.</summary>
    public void SetEffect(byte mode, int speed, byte r, byte g, byte b)
    {
        Write(RegMode, mode);
        Write(RegSpeed, (byte)(4 - Math.Clamp(speed, 0, 4)));
        Write(RegDirection, 0);
        Write(RegApply, ApplyVal);
        Write(RegDirect, 0);
        Write(RegApply, ApplyVal);
        _direct = false;
        SetColor(r, g, b);
    }

    public void SetColor(byte r, byte g, byte b)
    {
        // ENE stores colors as R, B, G. Blocks are limited to 3 bytes (one LED) on this bus.
        ReadOnlySpan<byte> rbg = stackalloc byte[3] { r, b, g };
        for (int i = 0; i < LedCount; i++) WriteBlock((ushort)(_effectReg + 3 * i), rbg);
        Write(RegApply, ApplyVal);
    }

    public int ReadMode() => Read(RegMode);

    /// <summary>Per-LED colors (0xRRGGBB). Switches the chip to direct mode on first use.</summary>
    public void WriteDirect(ReadOnlySpan<uint> colors)
    {
        if (!_direct) { Write(RegDirect, 1); Write(RegApply, ApplyVal); _direct = true; }
        Span<byte> rbg = stackalloc byte[3];
        for (int i = 0; i < LedCount && i < colors.Length; i++)
        {
            uint c = colors[i];
            rbg[0] = (byte)(c >> 16); rbg[1] = (byte)c; rbg[2] = (byte)(c >> 8);
            WriteBlock((ushort)(_directReg + 3 * i), rbg);
        }
    }

    public void Save() => Write(RegApply, SaveVal);
}
