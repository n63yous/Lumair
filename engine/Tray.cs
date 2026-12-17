using System.Diagnostics;
using System.Runtime.InteropServices;
using Lumair.Shared;
using static Lumair.Engine.Native;

namespace Lumair.Engine;

/// <summary>Notification-area icon on a plain Win32 window: no UI framework loaded in the engine.</summary>
internal static unsafe class Tray
{
    const uint CallbackMsg = WM_APP + 1, QuitMsg = WM_APP + 2;
    const int IdOpen = 1, IdSettings = 2, IdLights = 3, IdExit = 4, IdCoffee = 5, IdProfileBase = 100;
    static EngineCore _core = null!;
    static nint _hwnd, _icon;
    static uint _taskbarCreated;

    public static void Run(EngineCore core)
    {
        _core = core;
        var inst = GetModuleHandle(0);
        fixed (char* cls = "LumairTrayWnd")
        {
            var wc = new WNDCLASSEXW
            {
                cbSize = (uint)sizeof(WNDCLASSEXW),
                lpfnWndProc = &WndProc,
                hInstance = inst,
                lpszClassName = cls,
            };
            RegisterClassEx(&wc);
            // A real (never shown) top-level window, so we get broadcast messages: power events and TaskbarCreated.
            _hwnd = CreateWindowEx(0, cls, cls, 0, 0, 0, 0, 0, 0, 0, inst, 0);
        }
        _taskbarCreated = RegisterWindowMessage("TaskbarCreated");
        nint large = 0, small = 0;
        ExtractIconEx(Environment.ProcessPath!, 0, &large, &small, 1);
        _icon = small != 0 ? small : (large != 0 ? large : LoadIcon(0, 32512));
        AddIcon();

        MSG msg;
        while (GetMessage(&msg, 0, 0, 0) > 0)
        {
            TranslateMessage(&msg);
            DispatchMessage(&msg);
        }
        RemoveIcon();
    }

    public static void Quit() => PostMessage(_hwnd, QuitMsg, 0, 0);

    static void AddIcon()
    {
        NOTIFYICONDATAW d = default;
        d.cbSize = (uint)sizeof(NOTIFYICONDATAW);
        d.hWnd = _hwnd;
        d.uID = 1;
        d.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP;
        d.uCallbackMessage = CallbackMsg;
        d.hIcon = _icon;
        CopyTo("LUMAIR Control Center", d.szTip, 128);
        Shell_NotifyIcon(NIM_ADD, &d);
    }

    static void RemoveIcon()
    {
        NOTIFYICONDATAW d = default;
        d.cbSize = (uint)sizeof(NOTIFYICONDATAW);
        d.hWnd = _hwnd;
        d.uID = 1;
        Shell_NotifyIcon(NIM_DELETE, &d);
    }

    public static void OpenWindow()
    {
        var ui = Path.Combine(AppContext.BaseDirectory, "LUMAIR.exe");
        if (!File.Exists(ui)) { Log.Warn($"Settings app not found at {ui}"); return; }
        try
        {
            // Started through Explorer so the window runs with normal (non-admin) rights.
            Process.Start(new ProcessStartInfo("explorer.exe", $"\"{ui}\"") { UseShellExecute = false })?.Dispose();
        }
        catch (Exception ex) { Log.Error("Opening settings failed", ex); }
    }

    const string SupportUrl = "https://www.buymeacoffee.com/Lumair";

    /// <summary>Opened through Explorer so the browser never runs with the engine's admin rights.</summary>
    static void OpenSupport()
    {
        try { Process.Start(new ProcessStartInfo("explorer.exe", SupportUrl) { UseShellExecute = false })?.Dispose(); }
        catch (Exception ex) { Log.Error("Opening the support page failed", ex); }
    }

    static void ShowMenu()
    {
        var menu = CreatePopupMenu();
        var profiles = CreatePopupMenu();
        var list = _core.ProfileList();
        var active = _core.ActiveProfileId;
        for (int i = 0; i < list.Count && i < 50; i++)
            AppendMenu(profiles, MF_STRING | (list[i].Id == active ? MF_CHECKED : 0), (nuint)(IdProfileBase + i), list[i].Name);
        AppendMenu(menu, MF_STRING, IdOpen, "Open LUMAIR");
        AppendMenu(menu, MF_POPUP, (nuint)profiles, "Change profile");
        AppendMenu(menu, MF_STRING | (_core.LightingOn ? MF_CHECKED : 0), IdLights, "Lighting");
        AppendMenu(menu, MF_STRING, IdSettings, "Open settings");
        AppendMenu(menu, MF_STRING, IdCoffee, "\u2615 Buy me a coffee");
        AppendMenu(menu, MF_SEPARATOR, 0, null);
        AppendMenu(menu, MF_STRING, IdExit, "Exit (fans back to BIOS control)");

        POINT pt;
        GetCursorPos(&pt);
        SetForegroundWindow(_hwnd);
        int cmd = TrackPopupMenuEx(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, pt.X, pt.Y, _hwnd, 0);
        DestroyMenu(menu);   // also destroys the submenu

        if (cmd == IdOpen) OpenWindow();
        else if (cmd == IdCoffee) OpenSupport();
        else if (cmd == IdSettings) { _core.RequestPage("settings"); OpenWindow(); }
        else if (cmd >= IdProfileBase && cmd < IdProfileBase + list.Count) _core.ActivateProfile(list[cmd - IdProfileBase].Id);
        else if (cmd == IdLights) _core.SetLightingEnabled(!_core.LightingOn);
        else if (cmd == IdExit) Quit();
    }

    /// <summary>Windows notification balloon. Safe to call from any thread.</summary>
    public static void Balloon(string title, string text, bool error)
    {
        if (_hwnd == 0) return;
        NOTIFYICONDATAW d = default;
        d.cbSize = (uint)sizeof(NOTIFYICONDATAW);
        d.hWnd = _hwnd;
        d.uID = 1;
        d.uFlags = NIF_INFO;
        d.dwInfoFlags = error ? 3u : 2u;   // NIIF_ERROR / NIIF_WARNING
        CopyTo(title, d.szInfoTitle, 64);
        CopyTo(text, d.szInfo, 256);
        Shell_NotifyIcon(NIM_MODIFY, &d);
    }


    [UnmanagedCallersOnly]
    static nint WndProc(nint hwnd, uint msg, nint w, nint l)
    {
        try
        {
            switch (msg)
            {
                case CallbackMsg:
                    uint mouse = (uint)(l & 0xFFFF);
                    if (mouse == WM_LBUTTONUP) OpenWindow();
                    else if (mouse == WM_RBUTTONUP || mouse == WM_CONTEXTMENU) ShowMenu();
                    return 0;
                case QuitMsg:
                    DestroyWindow(hwnd);
                    return 0;
                case WM_POWERBROADCAST:
                    if (w == 0x12 /* PBT_APMRESUMEAUTOMATIC */) _core.OnResume();
                    return 1;
                case WM_QUERYENDSESSION:
                    return 1;
                case WM_DESTROY:
                    PostQuitMessage(0);
                    return 0;
            }
            if (msg == _taskbarCreated && _taskbarCreated != 0) { AddIcon(); return 0; }
        }
        catch (Exception ex) { Log.Error("Tray message failed", ex); }
        return DefWindowProc(hwnd, msg, w, l);
    }
}
