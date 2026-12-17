<#
  LUMAIR build script.
  Source lives in the Obsidian vault; everything heavy (npm packages, Rust/.NET build output)
  is built in C:\Users\<you>\.lumair-build so the vault stays small and fast.

  .\build.ps1            build engine + app, assemble dist\
  .\build.ps1 -Engine    engine only
  .\build.ps1 -App       app only
#>
param([switch]$Engine, [switch]$App)
$ErrorActionPreference = 'Stop'
$both = -not ($Engine -or $App)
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
robocopy $src $mirror /MIR /XD node_modules target dist bin obj .vite /NFL /NDL /NJH /NJS /NP | Out-Null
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
            # First build: resolve versions once, then keep the lock file in the vault so later builds are reproducible.
            cmd /c "npm install --no-audit --no-fund 2>&1"; if ($LASTEXITCODE) { throw 'npm install failed' }
            Copy-Item package-lock.json "$PSScriptRoot\app\package-lock.json" -Force
        } elseif (-not (Test-Path node_modules)) { cmd /c "npm ci --no-audit --no-fund 2>&1"; if ($LASTEXITCODE) { throw 'npm ci failed' } }
        $env:CARGO_TARGET_DIR = "$work\target"
        # Run through cmd so tool chatter on stderr is not treated as a PowerShell error; the exit code still counts.
        cmd /c "npx tauri build --no-bundle 2>&1"
        if ($LASTEXITCODE) { throw 'app build failed' }
    } finally { Pop-Location }
}

New-Item -ItemType Directory -Force $dist | Out-Null
if ($Engine -or $both) { Copy-Item "$out\engine\Lumair.Engine.exe" $dist -Force }
if ($App -or $both) { Copy-Item "$work\target\release\LUMAIR.exe" $dist -Force }
Copy-Item "$mirror\installer\*" $dist -Force -ErrorAction SilentlyContinue
Write-Host "Done -> $dist"
