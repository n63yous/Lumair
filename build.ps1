<#
  LUMAIR build script.
  Everything heavy (npm packages, Rust/.NET build output) is built in a mirror at
  C:\Users\<you>\.lumair-build, so the source folder stays small and fast.

  .\build.ps1            build engine + app + the single-file installer (dist\LUMAIR-Setup-<version>.exe)
  .\build.ps1 -Engine    engine only
  .\build.ps1 -App       app only
  .\build.ps1 -Setup     installer only, from what is already in dist\

  The installer needs Inno Setup 6.7+ (free): winget install JRSoftware.InnoSetup
#>
param([switch]$Engine, [switch]$App, [switch]$Setup)
$ErrorActionPreference = 'Stop'
$both = -not ($Engine -or $App -or $Setup)
$src = $PSScriptRoot
$work = Join-Path $env:USERPROFILE '.lumair-build'
$mirror = Join-Path $work 'src'
$out = Join-Path $work 'out'
$dist = Join-Path $work 'dist'

$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'; $env:DOTNET_NOLOGO = '1'
$dotnet = (Get-Command dotnet -ErrorAction SilentlyContinue).Source
if (Test-Path "$env:USERPROFILE\.dotnet\dotnet.exe") { $dotnet = "$env:USERPROFILE\.dotnet\dotnet.exe" }
$env:PATH = "$env:USERPROFILE\.cargo\bin;C:\Program Files (x86)\Microsoft Visual Studio\Installer;$env:PATH"

Write-Host "Mirroring source -> $mirror"
robocopy $src $mirror /MIR /XD node_modules target dist bin obj .vite .git /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }

if ($Engine -or $both) {
    Write-Host 'Building engine (NativeAOT)...'
    & $dotnet publish "$mirror\engine\Lumair.Engine.csproj" -c Release -o "$out\engine" --nologo
    if ($LASTEXITCODE) { throw 'engine build failed' }
    Remove-Item "$out\engine\*MonoPosixHelper.dll" -ErrorAction SilentlyContinue   # Linux-only helper, never loaded on Windows
}

if ($App -or $both) {
    Write-Host 'Building app (Tauri)...'
    Push-Location "$mirror\app"
    try {
        if (-not (Test-Path package-lock.json)) {
            # First build: resolve versions once, then keep the lock file in the source so later builds are reproducible.
            cmd /c "npm install --no-audit --no-fund 2>&1"; if ($LASTEXITCODE) { throw 'npm install failed' }
            Copy-Item package-lock.json "$PSScriptRoot\app\package-lock.json" -Force
        } elseif (-not (Test-Path node_modules)) { cmd /c "npm ci --no-audit --no-fund 2>&1"; if ($LASTEXITCODE) { throw 'npm ci failed' } }
        $env:CARGO_TARGET_DIR = "$work\target"
        # Keep build-machine paths (they contain the Windows user name) out of the exe: Rust embeds source paths in panic messages.
        $env:CARGO_ENCODED_RUSTFLAGS = "--remap-path-prefix=$mirror=lumair" + [char]0x1F + "--remap-path-prefix=$env:USERPROFILE=~"
        # Run through cmd so tool chatter on stderr is not treated as a PowerShell error; the exit code still counts.
        cmd /c "npx tauri build --no-bundle 2>&1"
        if ($LASTEXITCODE) { throw 'app build failed' }
    } finally { Pop-Location }
}

New-Item -ItemType Directory -Force $dist | Out-Null
if ($Engine -or $both) { Copy-Item "$out\engine\Lumair.Engine.exe" $dist -Force }
if ($App -or $both) { Copy-Item "$work\target\release\LUMAIR.exe" $dist -Force }
Remove-Item "$dist\Install.*", "$dist\Uninstall.*" -ErrorAction SilentlyContinue   # replaced by the setup exe

if ($Setup -or $both) {
    $iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") |
        Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $iscc) { throw 'Inno Setup 6 not found. Install it with: winget install JRSoftware.InnoSetup' }
    # Microsoft's WebView2 bootstrapper (redistributable), kept outside the repository. The setup runs it only on a PC
    # without the WebView2 Runtime. It is used only if Windows confirms Microsoft's signature on it.
    $redist = Join-Path $work 'redist'
    $wv2 = Join-Path $redist 'MicrosoftEdgeWebview2Setup.exe'
    if (-not (Test-Path $wv2)) {
        New-Item -ItemType Directory -Force $redist | Out-Null
        Write-Host 'Downloading the WebView2 bootstrapper from Microsoft...'
        Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $wv2 -UseBasicParsing
    }
    $sig = Get-AuthenticodeSignature $wv2
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notlike 'CN=Microsoft Corporation,*') {
        Remove-Item $wv2; throw 'The WebView2 bootstrapper is not signed by Microsoft; deleted it.'
    }
    $version = (Get-Content "$mirror\app\src-tauri\tauri.conf.json" -Raw | ConvertFrom-Json).version
    Write-Host "Building installer $version..."
    cmd /c "`"$iscc`" /Q /DAppVersion=$version `"/DDist=$dist`" `"/DOutDir=$dist`" `"/DRedist=$redist`" `"$mirror\installer\LUMAIR.iss`" 2>&1"
    if ($LASTEXITCODE) { throw 'installer build failed' }
    Get-ChildItem "$dist\LUMAIR-Setup-*" | Where-Object { $_.Name -notlike "LUMAIR-Setup-$version.exe*" } | Remove-Item

    # Sign it for in-app updates (installed copies refuse an update without a valid signature).
    $setupExe = "$dist\LUMAIR-Setup-$version.exe"
    if (Test-Path "$env:USERPROFILE\.lumair-keys\update-signing.key") {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$src\tools\signing.ps1" -Sign $setupExe
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$src\tools\signing.ps1" -Verify $setupExe
        if ($LASTEXITCODE) { throw 'signing failed' }
    } else {
        Remove-Item "$setupExe.sig" -ErrorAction SilentlyContinue
        Write-Warning 'No signing key: this setup is unsigned, so installed copies will not accept it as an in-app update.'
    }
}
Write-Host "Done -> $dist"
