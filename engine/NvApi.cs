using System.Runtime.InteropServices;

namespace Lumair.Engine;

/// <summary>
/// Just enough of NVIDIA's NvAPI (nvapi64.dll, shipped with the driver) to talk to the RGB
/// chip on the graphics card's I2C bus. Function IDs and struct layout per OpenRGB's NVFC (GPL-2.0).
/// </summary>
internal static unsafe class NvApi
{
    [StructLayout(LayoutKind.Sequential)]
    struct I2CInfoV3
    {
        public uint Version;
        public uint DisplayMask;
        public byte IsDdcPort;
        public byte DevAddress;
        public byte* RegAddress;
        public uint RegAddrSize;
        public byte* Data;
        public uint Size;
        public uint Speed;
        public uint SpeedKhz;
        public byte PortId;
        public uint IsPortIdSet;
    }

    static delegate* unmanaged<int> _init;
    static delegate* unmanaged<nint*, int*, int> _enumGpus;
    static delegate* unmanaged<nint, uint*, uint*, uint*, uint*, int> _pciIds;
    static delegate* unmanaged<nint, I2CInfoV3*, uint*, int> _i2cWrite;
    static delegate* unmanaged<nint, I2CInfoV3*, uint*, int> _i2cRead;
    static bool _ready;
    static delegate* unmanaged<uint, nint> _qi;

    public static nint Query(uint id) => _qi == null ? 0 : _qi(id);

    public static bool Init()
    {
        if (_ready) return true;
        if (!NativeLibrary.TryLoad("nvapi64.dll", out var lib)) return false;
        if (!NativeLibrary.TryGetExport(lib, "nvapi_QueryInterface", out var qiPtr)) return false;
        _qi = (delegate* unmanaged<uint, nint>)qiPtr;
        var qi = _qi;
        _init = (delegate* unmanaged<int>)qi(0x0150E828);
        _enumGpus = (delegate* unmanaged<nint*, int*, int>)qi(0xE5AC921F);
        _pciIds = (delegate* unmanaged<nint, uint*, uint*, uint*, uint*, int>)qi(0x2DDFB66E);
        _i2cWrite = (delegate* unmanaged<nint, I2CInfoV3*, uint*, int>)qi(0x283AC65A);
        _i2cRead = (delegate* unmanaged<nint, I2CInfoV3*, uint*, int>)qi(0x4D7B0709);
        if (_init == null || _enumGpus == null || _pciIds == null || _i2cWrite == null || _i2cRead == null) return false;
        _ready = _init() == 0;
        return _ready;
    }

    public readonly record struct Gpu(nint Handle, uint DeviceId, uint SubSystemId);

    public static List<Gpu> EnumGpus()
    {
        var list = new List<Gpu>();
        if (!Init()) return list;
        var handles = stackalloc nint[64];
        int count = 0;
        if (_enumGpus(handles, &count) != 0) return list;
        for (int i = 0; i < count; i++)
        {
            uint dev, sub, rev, ext;
            if (_pciIds(handles[i], &dev, &sub, &rev, &ext) == 0) list.Add(new Gpu(handles[i], dev, sub));
        }
        return list;
    }

    /// <summary>SMBus-style transfer on GPU I2C port 1 (where board-partner RGB chips live).</summary>
    static int Xfer(nint gpu, byte addr, bool read, byte* reg, uint regSize, byte* data, uint size)
    {
        I2CInfoV3 info = default;
        info.Version = (uint)sizeof(I2CInfoV3) | (3u << 16);
        info.IsDdcPort = 0;
        info.DevAddress = (byte)(addr << 1);
        info.RegAddress = reg;
        info.RegAddrSize = regSize;
        info.Data = data;
        info.Size = size;
        info.Speed = 0xFFFF;
        info.SpeedKhz = 0;
        info.PortId = 1;
        info.IsPortIdSet = 1;
        uint unknown = 0;
        return read ? _i2cRead(gpu, &info, &unknown) : _i2cWrite(gpu, &info, &unknown);
    }

    public static int ReadByte(nint gpu, byte addr)
    {
        byte d = 0;
        return Xfer(gpu, addr, true, null, 0, &d, 1) == 0 ? d : -1;
    }

    public static int ReadByteData(nint gpu, byte addr, byte cmd)
    {
        byte d = 0;
        return Xfer(gpu, addr, true, &cmd, 1, &d, 1) == 0 ? d : -1;
    }

    public static bool WriteByteData(nint gpu, byte addr, byte cmd, byte value)
        => Xfer(gpu, addr, false, &cmd, 1, &value, 1) == 0;

    public static bool WriteWordData(nint gpu, byte addr, byte cmd, ushort value)
    {
        byte* d = stackalloc byte[2] { (byte)(value & 0xFF), (byte)(value >> 8) };
        return Xfer(gpu, addr, false, &cmd, 1, d, 2) == 0;
    }

    public static bool WriteBlockData(nint gpu, byte addr, byte cmd, ReadOnlySpan<byte> data)
    {
        byte* d = stackalloc byte[data.Length + 1];
        d[0] = (byte)data.Length;
        for (int i = 0; i < data.Length; i++) d[i + 1] = data[i];
        return Xfer(gpu, addr, false, &cmd, 1, d, (uint)data.Length + 1) == 0;
    }
}
