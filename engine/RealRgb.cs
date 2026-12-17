using Lumair.Shared;

namespace Lumair.Engine;

/// <summary>ASUS Aura USB (motherboard + ARGB headers) and the ENE chip on ASUS graphics cards.</summary>
internal sealed class RealRgb : IRgbHardware
{
    AuraUsb? _aura;
    EneGpu? _gpu;
    readonly object _io = new();
    public List<RgbZone> Zones { get; } = new();
    public List<DeviceInfo> Devices { get; } = new();

    public void Open()
    {
        OpenAura();
        OpenGpu();
        Devices.AddRange(UnsupportedRgb.Find());
    }

    void OpenAura()
    {
        var dev = Devices.FirstOrDefault(d => d.Id == "aura-usb");
        try { _aura = AuraUsb.Open(); }
        catch (Exception ex) { Log.Error("Aura USB init failed", ex); _aura = null; }
        if (_aura == null)
        {
            if (dev != null) dev.Status = "disconnected";
            else Log.Info("No ASUS Aura USB controller found");
            foreach (var z in Zones.Where(z => z.DeviceId == "aura-usb")) z.Connected = false;
            return;
        }
        if (dev == null)
        {
            dev = new DeviceInfo
            {
                Id = "aura-usb", Name = "ASUS AURA LED Controller", Manufacturer = "ASUS",
                Model = $"Aura USB mainboard controller (0B05:{_aura.Pid:X4})", Kind = "rgb-controller",
                Connection = "USB HID", Firmware = _aura.Firmware, CanRelease = true,
                Features = new() { "Hardware effects (no CPU use)", "Per-LED direct mode", "Saves lighting to the controller" },
                Notes = "Addressable headers don't report how many LEDs are attached. Set the count to use per-LED software effects. " +
                        "Fans on an ARGB hub with a remote (Thermalright, HYXN, upHere and similar) light up only when the hub's 3-pin 5V ARGB input " +
                        "is plugged into one of these headers and the hub is in motherboard mode (the R/M, M/B or SYNC button). Press Identify on each " +
                        "header to find it. A hub copies one signal to every fan, so set the count to the LEDs of one fan.",
            };
            Devices.Add(dev);
            for (int i = 0; i < _aura.Channels.Count; i++)
            {
                var ch = _aura.Channels[i];
                Zones.Add(new RgbZone
                {
                    Id = ch.Id, Name = ch.Name, DeviceId = dev.Id,
                    NativeLedCount = ch.Addressable ? 0 : ch.NumLeds, LedCount = ch.Addressable ? 24 : ch.NumLeds,
                    Configurable = ch.Addressable, Tag = i,
                });
                dev.RgbChannels.Add(ch.Id);
            }
        }
        dev.Status = "connected";
        foreach (var z in Zones.Where(z => z.DeviceId == "aura-usb")) { z.Connected = true; z.InDirect = false; }
    }

    void OpenGpu()
    {
        try { _gpu = EneGpu.Detect(); }
        catch (Exception ex) { Log.Error("GPU RGB init failed", ex); _gpu = null; }
        if (_gpu == null) { Log.Info("No supported GPU RGB controller found"); return; }
        if (Devices.Any(d => d.Id == "gpu-rgb")) return;
        var dev = new DeviceInfo
        {
            Id = "gpu-rgb", Name = "Graphics card lighting", Manufacturer = "ASUS (ENE controller)",
            Model = $"ENE RGB controller, I2C address 0x67", Kind = "rgb-controller",
            Connection = "I2C over NVIDIA NvAPI", Firmware = _gpu.Version, CanRelease = true,
            Features = new() { "Hardware effects with speed control", "Per-LED direct mode", "Saves lighting to the card" },
        };
        Devices.Add(dev);
        Zones.Add(new RgbZone { Id = "gpu-rgb:0", Name = "Graphics card", DeviceId = dev.Id, LedCount = _gpu.LedCount, NativeLedCount = _gpu.LedCount, SupportsSpeed = true });
        dev.RgbChannels.Add("gpu-rgb:0");
    }

    static (byte, byte, byte) Split(uint c) => ((byte)(c >> 16), (byte)(c >> 8), (byte)c);

    bool Released(RgbZone z) => Devices.FirstOrDefault(d => d.Id == z.DeviceId)?.Status == "released";

    public bool SetEffect(RgbZone z, byte mode, uint color, int speed)
    {
        if (!z.Connected || Released(z)) return true;
        var (r, g, b) = Split(color);
        lock (_io)
        {
            z.InDirect = false;
            if (z.Tag is int idx && _aura != null) return Check(z, _aura.SetEffect(idx, mode, r, g, b));
            if (z.DeviceId == "gpu-rgb" && _gpu != null) { _gpu.SetEffect(mode, speed, r, g, b); return true; }
        }
        return true;
    }

    public bool SetColor(RgbZone z, uint color)
    {
        if (!z.Connected || Released(z)) return true;
        var (r, g, b) = Split(color);
        lock (_io)
        {
            if (z.Tag is int idx && _aura != null) return Check(z, _aura.SetColor(idx, r, g, b));
            if (z.DeviceId == "gpu-rgb" && _gpu != null) { _gpu.SetColor(r, g, b); return true; }
        }
        return true;
    }

    public bool WriteDirect(RgbZone z, ReadOnlySpan<uint> colors)
    {
        if (!z.Connected || Released(z)) return true;
        lock (_io)
        {
            if (z.Tag is int idx && _aura != null)
            {
                if (!z.InDirect) { if (!Check(z, _aura.EnterDirect(idx))) return false; z.InDirect = true; }
                return Check(z, _aura.SendDirect(idx, colors));
            }
            if (z.DeviceId == "gpu-rgb" && _gpu != null) { _gpu.WriteDirect(colors); z.InDirect = true; return true; }
        }
        return true;
    }

    /// <summary>A failed USB write means the controller went away (unplugged, or another app grabbed it).</summary>
    bool Check(RgbZone z, bool ok)
    {
        if (ok) return true;
        foreach (var zz in Zones.Where(x => x.DeviceId == z.DeviceId)) zz.Connected = false;
        var dev = Devices.FirstOrDefault(d => d.Id == z.DeviceId);
        if (dev != null) dev.Status = "disconnected";
        _aura?.Dispose();
        _aura = null;
        return false;
    }

    public void Save()
    {
        lock (_io)
        {
            try
            {
                if (_aura != null && Devices.First(d => d.Id == "aura-usb").Status == "connected") _aura.Commit();
                if (_gpu != null && Devices.FirstOrDefault(d => d.Id == "gpu-rgb")?.Status == "connected") _gpu.Save();
            }
            catch (Exception ex) { Log.Error("Saving lighting to devices failed", ex); }
        }
    }

    public void Release(string deviceId)
    {
        lock (_io)
        {
            var dev = Devices.FirstOrDefault(d => d.Id == deviceId);
            if (dev == null) return;
            dev.Status = "released";
            if (deviceId == "aura-usb") { _aura?.Dispose(); _aura = null; }
            foreach (var z in Zones.Where(z => z.DeviceId == deviceId)) z.Connected = false;
        }
    }

    public bool Reconnect(string deviceId)
    {
        lock (_io)
        {
            if (deviceId == "aura-usb") { OpenAura(); return _aura != null; }
            if (deviceId == "gpu-rgb")
            {
                var dev = Devices.FirstOrDefault(d => d.Id == deviceId);
                if (dev != null && _gpu != null) { dev.Status = "connected"; foreach (var z in Zones.Where(z => z.DeviceId == deviceId)) z.Connected = true; return true; }
            }
        }
        return false;
    }

    public void Dispose() => _aura?.Dispose();
}
