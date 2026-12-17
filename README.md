<p align="center">
  <img src="assets/icon.ico" width="72" alt="LUMAIR logo" />
</p>

<h1 align="center">LUMAIR Control Center</h1>
<p align="center"><b>LIGHT. AIR. CONTROL.</b><br/>Fan, pump and RGB control for Windows in one small, quiet app.</p>

<p align="center">
  <a href="https://www.buymeacoffee.com/Lumair"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy me a coffee" /></a>
</p>

---

## What it does

- **Cooling:** Auto (BIOS), Manual and Curve modes per fan, pump or graphics-card fan. Silent, Balanced, Performance and Extreme presets. A curve editor with drag, add, delete and exact values. Hysteresis, response delay, minimum and maximum speed, start-up boost, zero RPM (only after calibration proves the fan restarts) and fan calibration.
- **Safety first:** a fan runs at 100% if its temperature can't be read or reaches the critical level. Pumps never go below a minimum and are never stopped or calibrated. If LUMAIR closes or crashes, every fan goes back to BIOS or driver control.
- **Lighting:** 14 effects: Static, Rainbow Wave, Breathing, Color Cycle, Color Shift, Meteor, Strobe, Comet, Gradient, Fire, Aurora, Reactive (CPU load), Temperature Based and Custom. Device groups, a color wheel, and a live preview that never touches your hardware. Effects the controller supports run inside it at 0% CPU.
- **Monitoring:** CPU and GPU temperature, load, clocks, power, fan speeds and 24 h history (in memory) with CSV export. Readings that can't be taken show as unavailable, never as a made-up zero.
- **Profiles:** Gaming, Silent, Productivity and Custom, plus your own. Import and export, a start-up profile, and automatic switching while a chosen program runs.
- **Hardware page, notifications, tray menu, first-run setup wizard, dark and light themes.**

## Light on your PC

| | Measured |
|---|---|
| Tray engine (always running) | ~9–12 MB RAM, well under 0.1% CPU |
| Per-LED software effect at 30 fps | ~0.05% of one CPU core |
| Window, only while open | ~1–3% of one core, ~250 MB (Microsoft WebView2). Closing it frees all of it. |

## Safe with anti-cheat and antivirus

- No code injection and no reading of other programs' memory. Automatic profile switching only looks at process **names**.
- No kernel driver of its own. Motherboard fans go through the signed [PawnIO](https://pawnio.eu) driver (via LibreHardwareMonitor), the graphics card through NVIDIA's own driver API, and lighting through standard USB HID.
- **No internet use at all:** no telemetry, no update checks, nothing loaded from the web. The window is limited to its own bundled files.
- LUMAIR never flashes firmware.

## Supported hardware (v1.0)

| Device | Support |
|---|---|
| Motherboard fan headers (Super I/O chips supported by LibreHardwareMonitor, e.g. Nuvoton NCT6798D) | Read + control (needs PawnIO and admin) |
| NVIDIA graphics card fans | Read + control |
| ASUS Aura USB RGB controller (ARGB and onboard zones) | Hardware and per-LED effects |
| ASUS NVIDIA graphics cards with ENE RGB | Hardware and per-LED effects |
| Intel/AMD CPU sensors | Read |

Other controllers are only added when their protocol is documented. LUMAIR never guesses at a protocol, so it can't damage a device by sending the wrong commands.

## Install

1. Download `LUMAIR-1.0.0-win-x64.zip` from [Releases](../../releases) and unzip it.
2. Close other fan or RGB software (FanControl, Armoury Crate lighting, SignalRGB, OpenRGB…). LUMAIR also detects them and can stop them for you.
3. Double-click **`Install.cmd`** and accept the administrator prompt. Fan control needs admin rights.

The installer copies LUMAIR to `C:\Program Files\LUMAIR` and starts the engine at sign-in through a scheduled task. It also adds a Start Menu shortcut and an entry in **Settings → Apps**, where you can uninstall it.

**Requirements:** Windows 10/11 x64, the Microsoft Edge WebView2 Runtime (built into Windows 11), and the [PawnIO](https://pawnio.eu) driver for motherboard fan control.

On a fresh install nothing changes: every fan stays on BIOS control and your lighting is untouched until you choose otherwise.

## Build from source

Needs the .NET 10 SDK, Rust (MSVC), Node.js 22, and Visual Studio Build Tools (C++).

```powershell
.\build.ps1           # engine + window → %USERPROFILE%\.lumair-build\dist
.\build.ps1 -Engine   # engine only
.\build.ps1 -App      # window only
```

Try it without touching any hardware:

```powershell
Lumair.Engine.exe --simulate --data "%TEMP%\lumair-sim"   # simulated fans, sensors and LEDs, clearly labelled
LUMAIR.exe
Lumair.Engine.exe --diag                                    # read-only hardware report
```

## How it's built

```
LUMAIR.exe  (window: Tauri 2 + React + TypeScript + Tailwind + Recharts, only while open)
    │  JSON lines over a local named pipe, restricted to the signed-in user
    ▼
Lumair.Engine.exe  (tray: C# .NET 10 NativeAOT, ~8 MB, runs as admin)
    ├─ fans and sensors: LibreHardwareMonitor + PawnIO, NVIDIA NvAPI
    ├─ lighting: ASUS Aura USB HID, ENE over NvAPI I²C
    └─ simulated hardware for testing (--simulate)
```

| Folder | Contents |
|---|---|
| `engine/` | Background engine: hardware layer, fan loop, lighting, history, notifications, tray, pipe |
| `shared/` | Settings models, effect math and presets shared by the engine (mirrored in `app/src/lib`) |
| `app/` | The window (`src/`) and its small Rust bridge (`src-tauri/`) |
| `installer/` | Install and uninstall scripts |

## Support

LUMAIR is free. If it's useful to you, you can [buy me a coffee ☕](https://www.buymeacoffee.com/Lumair).

ASUS, Aura, NVIDIA and other names are trademarks of their owners. LUMAIR is not affiliated with or endorsed by them.
