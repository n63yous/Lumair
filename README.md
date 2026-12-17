<p align="center">
  <img src="assets/logo.png" width="220" alt="LUMAIR Control Center logo" />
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
- **Lighting:** 14 effects: Static, Rainbow Wave, Breathing, Color Cycle, Color Shift, Meteor, Strobe, Comet, Gradient, Fire, Aurora, Reactive (CPU load), Temperature Based and Custom. Device groups, a color wheel, and effects the controller supports run inside it at 0% CPU.
- **RGB Studio:** a drawn PC whose fans, strips, motherboard and graphics card light up with your real zones and settings, using the same effect math as the engine. Click any zone to see its LEDs, colors (with HEX), effect and brightness. It is clearly marked as a preview and always tells you whether the effect is actually applied to your lights.
- **Monitoring:** CPU and GPU temperature, load, clocks, power, fan speeds and 24 h history (in memory) with CSV export. Readings that can't be taken show as unavailable, never as a made-up zero.
- **Fan and ARGB hubs:** tell LUMAIR when several fans share one header through a hub or splitter. Hubs that report the speed of only one fan, or none at all, no longer show up as "stopped" or set off false alarms. Zero RPM stays off for them, since LUMAIR can't see every fan restart. ARGB hubs get the right LED count, mirrored or chained, and effects can flow across all fans or repeat on each one.
- **Profiles:** Gaming, Silent, Productivity and Custom, plus your own. Import and export, a start-up profile, and automatic switching while a chosen program runs.
- **In-app updates:** when a new version is out, LUMAIR shows **Update** in the top bar. One click downloads it, checks its digital signature and installs it. Your settings are kept.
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
- **No telemetry, nothing loaded from the web.** The only network use is the update check: once a day the window asks GitHub's public API whether a newer LUMAIR exists. Nothing about you or your PC is sent, the background engine never goes online, and you can turn it off in Settings. The one other download is the PawnIO driver, and only when you choose to install it: the setup or LUMAIR fetches its official 2.2.0 release and runs it only if its SHA-256 matches the one pinned in LUMAIR. The window's own content is limited to its bundled files.
- **Signed updates:** every release's setup is signed (ECDSA P-256). LUMAIR only installs an update from this repository's releases whose signature matches the key built into the app; anything else is deleted unrun.
- LUMAIR never flashes firmware.

## Supported hardware

| Device | Support |
|---|---|
| Motherboard fan headers (Super I/O chips supported by LibreHardwareMonitor, e.g. Nuvoton NCT6798D) | Read + control (needs PawnIO and admin) |
| NVIDIA graphics card fans | Read + control |
| ASUS Aura USB RGB controller (ARGB and onboard zones) | Hardware and per-LED effects |
| ASUS NVIDIA graphics cards with ENE RGB | Hardware and per-LED effects |
| Intel/AMD CPU sensors | Read |
| Fan hubs and splitters on a motherboard header | Shared speed control; speed from one fan or none (set per header) |
| ARGB hubs on an addressable header | Mirrored or chained, per-fan LED count |
| ARGB hubs with their own remote (Thermalright, HYXN, upHere and similar) | Through the board's ARGB header: plug the hub's 3-pin 5V ARGB input into it and switch the hub to motherboard mode (its R/M, M/B or SYNC button). In remote mode no software can reach it. |
| Stock case and cooler fans (3-pin or 4-pin) | Calibration measures how each one responds and flags fans that can't be slowed (for example a 3-pin fan on a header set to PWM) |
| Gigabyte RGB Fusion 2, ASRock Polychrome, MSI Mystic Light, NZXT, Lian Li lighting | Detected and listed, **not controlled yet** |
| Prebuilt PCs from Dell, Alienware, HP, Lenovo, Acer | Case fans are run by the maker's own controller and **can't be controlled** by LUMAIR (that would need a kernel driver); graphics card fans and supported lighting still work |

Fan headers are named as printed on the board when LibreHardwareMonitor knows the board. Otherwise press **Identify** on a fan and pick its header (CPU_FAN, AIO_PUMP, CHA_FAN1…) from the list for your board's brand.

Other controllers are only added when their protocol is documented. LUMAIR never guesses at a protocol, so it can't damage a device by sending the wrong commands.

## Install

1. Download the latest **`LUMAIR-Setup-<version>.exe`** from [Releases](../../releases). It's a single file.
2. Close other fan or RGB software (FanControl, Armoury Crate lighting, SignalRGB, OpenRGB…). LUMAIR also detects them and can stop them for you.
3. Run it and accept the administrator prompt. Fan control needs admin rights.

Setup installs LUMAIR to `C:\Program Files\LUMAIR` and starts the engine at sign-in through a scheduled task. It also adds a Start menu shortcut, a desktop shortcut (optional) and an entry in **Settings → Apps**.

**Update, repair or uninstall:** run the same setup again and choose **Update or repair** or **Uninstall**. You can also uninstall from **Settings → Apps**. Uninstalling puts every fan back on BIOS control first and asks whether to keep your settings.

### "Windows protected your PC" / "isn't commonly downloaded"

LUMAIR's setup isn't signed with a paid code-signing certificate yet, so Windows and your browser don't recognise the publisher and may warn you. This is normal for new, independent apps. To install:

1. **In the browser** (Edge or Chrome): if the download is flagged, open the downloads list, choose **⋯ → Keep** (Edge may also ask **Show more → Keep anyway**).
2. **In Windows:** when the blue "Windows protected your PC" box appears, click **More info**, check that the file is `LUMAIR-Setup-<version>.exe`, then click **Run anyway**.

To check the file is genuine first, compare its SHA-256 with the one on the release page: in PowerShell run `Get-FileHash .\LUMAIR-Setup-<version>.exe`. Once LUMAIR is installed, its in-app updates are checked with LUMAIR's own digital signature before anything runs.

**Requirements:** Windows 10/11 x64. The setup takes care of the rest: it installs the Microsoft Edge WebView2 Runtime if your PC lacks it (built into Windows 11), and offers to install the free [PawnIO](https://pawnio.eu) driver that motherboard fan control and CPU temperatures need. You can also install PawnIO later from LUMAIR's Hardware page.

On a fresh install nothing changes: every fan stays on BIOS control and your lighting is untouched until you choose otherwise.

## Build from source

Needs the .NET 10 SDK, Rust (MSVC), Node.js 22, Visual Studio Build Tools (C++), and [Inno Setup 6.7+](https://jrsoftware.org/isinfo.php) for the installer (`winget install JRSoftware.InnoSetup`).

```powershell
.\build.ps1           # engine + window + LUMAIR-Setup-<version>.exe → %USERPROFILE%\.lumair-build\dist
.\build.ps1 -Engine   # engine only
.\build.ps1 -App      # window only
.\build.ps1 -Setup    # installer only
```

Try it without touching any hardware:

```powershell
Lumair.Engine.exe --simulate --data "%TEMP%\lumair-sim"   # simulated fans, sensors and LEDs, clearly labelled
LUMAIR.exe
Lumair.Engine.exe --diag                                    # read-only hardware report
```

## Architecture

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
| `installer/` | Single-file installer and uninstaller (Inno Setup script and artwork) |
| `assets/` | Icon and logo |
| `tools/` | Release signing (`signing.ps1`). The private key is kept offline, never in this repository. |

## Support

LUMAIR is free. If it's useful to you, you can [buy me a coffee ☕](https://www.buymeacoffee.com/Lumair).

## License

[MIT](LICENSE) © 2026 n63yous

ASUS, Aura, NVIDIA and other names are trademarks of their owners. LUMAIR is not affiliated with or endorsed by them.
