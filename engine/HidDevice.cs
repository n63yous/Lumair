using Microsoft.Win32.SafeHandles;
using System.Runtime.InteropServices;
using static Lumair.Engine.Native;

namespace Lumair.Engine;

/// <summary>Minimal overlapped HID read/write with timeouts. No third-party HID library.</summary>
internal sealed unsafe class HidDevice : IDisposable
{
    readonly SafeFileHandle _h;
    readonly NativeOverlapped* _ov;
    readonly nint _event;
    public int OutputLength { get; }
    public int InputLength { get; }
    public string Path { get; }

    HidDevice(SafeFileHandle h, string path, int inLen, int outLen)
    {
        _h = h; Path = path; InputLength = inLen; OutputLength = outLen;
        _event = CreateEvent(0, true, false, 0);
        _ov = (NativeOverlapped*)NativeMemory.AllocZeroed((nuint)sizeof(NativeOverlapped));
    }

    /// <summary>Finds and opens the first HID interface matching VID/PID and usage page.</summary>
    public static HidDevice? Open(ushort vid, ushort pid, ushort usagePage)
    {
        string key = $"vid_{vid:x4}&pid_{pid:x4}";
        foreach (var path in GetDeviceInterfaces(HidGuid))
        {
            if (!path.Contains(key, StringComparison.OrdinalIgnoreCase)) continue;
            var h = CreateFile(path, GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, 0, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, 0);
            if (h.IsInvalid) continue;
            nint pp;
            if (!HidD_GetPreparsedData(h, &pp)) { h.Dispose(); continue; }
            HidpCaps caps;
            HidP_GetCaps(pp, &caps);
            HidD_FreePreparsedData(pp);
            if (caps.UsagePage != usagePage) { h.Dispose(); continue; }
            return new HidDevice(h, path, caps.InputReportByteLength, caps.OutputReportByteLength);
        }
        return null;
    }

    public void Flush() => HidD_FlushQueue(_h);

    public bool Write(ReadOnlySpan<byte> data, uint timeoutMs = 1000)
    {
        Span<byte> buf = stackalloc byte[OutputLength];
        buf.Clear();
        data[..Math.Min(data.Length, OutputLength)].CopyTo(buf);
        fixed (byte* p = buf) return Io(p, OutputLength, write: true, timeoutMs) == OutputLength;
    }

    /// <summary>Reads one input report. Returns bytes read, 0 on timeout.</summary>
    public int Read(Span<byte> buf, uint timeoutMs = 500)
    {
        if (buf.Length < InputLength) throw new ArgumentException("buffer too small");
        fixed (byte* p = buf) return Io(p, InputLength, write: false, timeoutMs);
    }

    int Io(byte* p, int len, bool write, uint timeoutMs)
    {
        *_ov = default;
        ResetEvent(_event);
        _ov->EventHandle = _event;
        int n = 0;
        bool ok = write ? WriteFile(_h, p, len, &n, _ov) : ReadFile(_h, p, len, &n, _ov);
        if (!ok)
        {
            if (Marshal.GetLastPInvokeError() != ERROR_IO_PENDING) return -1;
            if (WaitForSingleObject(_event, timeoutMs) != WAIT_OBJECT_0)
            {
                CancelIoEx(_h, _ov);
                GetOverlappedResult(_h, _ov, &n, true);
                return 0;
            }
            if (!GetOverlappedResult(_h, _ov, &n, false)) return -1;
        }
        return n;
    }

    public void Dispose()
    {
        _h.Dispose();
        CloseHandle(_event);
        NativeMemory.Free(_ov);
    }
}
