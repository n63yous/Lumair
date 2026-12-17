# LUMAIR Control Center installer.
# Copies LUMAIR to Program Files, starts the engine at sign-in (with admin rights, needed for fan control),
# and adds a Start Menu shortcut plus an entry in Settings > Apps. Nothing is downloaded.
$ErrorActionPreference = 'Stop'

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
    Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    exit
}

$src = $PSScriptRoot
$dst = Join-Path $env:ProgramFiles 'LUMAIR'
$files = 'Lumair.Engine.exe', 'LUMAIR.exe'
foreach ($f in $files) { if (-not (Test-Path (Join-Path $src $f))) { throw "$f is missing next to the installer." } }

function Stop-Lumair {
    # A normal close lets the engine hand every fan back to the BIOS before it exits.
    if (Get-Process Lumair.Engine -ErrorAction SilentlyContinue) {
        & taskkill.exe /IM Lumair.Engine.exe | Out-Null
        for ($i = 0; $i -lt 20 -and (Get-Process Lumair.Engine -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 250 }
        Get-Process Lumair.Engine -ErrorAction SilentlyContinue | Stop-Process -Force
    }
    Get-Process LUMAIR -ErrorAction SilentlyContinue | Stop-Process -Force
}

Write-Host 'Installing LUMAIR Control Center...'
Stop-Lumair
New-Item -ItemType Directory -Force $dst | Out-Null
foreach ($f in $files + 'Uninstall.ps1', 'Uninstall.cmd') {
    $p = Join-Path $src $f
    if (Test-Path $p) { Copy-Item $p $dst -Force }
}

# Start-at-sign-in task for the signed-in user (also correct when a different admin approved the UAC prompt).
$user = (Get-CimInstance Win32_ComputerSystem).UserName
if (-not $user) { $user = "$env:USERDOMAIN\$env:USERNAME" }
$action = New-ScheduledTaskAction -Execute (Join-Path $dst 'Lumair.Engine.exe') -WorkingDirectory $dst
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew -StartWhenAvailable -Priority 5
Register-ScheduledTask -TaskName 'LUMAIR' -Description 'LUMAIR Control Center engine: fan curves and lighting.' `
    -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null

# Start Menu shortcut (all users).
$lnk = Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\LUMAIR Control Center.lnk'
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = Join-Path $dst 'LUMAIR.exe'
$s.WorkingDirectory = $dst
$s.Description = 'LUMAIR Control Center'
$s.Save()

# Settings > Apps entry.
$key = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\LUMAIR'
New-Item -Path $key -Force | Out-Null
$size = [int]((Get-ChildItem $dst -File | Measure-Object Length -Sum).Sum / 1KB)
$props = @{
    DisplayName = 'LUMAIR Control Center'; DisplayVersion = '1.0.0'; Publisher = 'LUMAIR'
    DisplayIcon = (Join-Path $dst 'Lumair.Engine.exe'); InstallLocation = $dst
    UninstallString = "`"$dst\Uninstall.cmd`""; NoModify = 1; NoRepair = 1; EstimatedSize = $size
}
foreach ($k in $props.Keys) { New-ItemProperty -Path $key -Name $k -Value $props[$k] -Force | Out-Null }

if (-not (Get-Service PawnIO -ErrorAction SilentlyContinue)) {
    Write-Warning 'The PawnIO driver is not installed. Motherboard fans will be read-only until it is (https://pawnio.eu).'
}

Start-ScheduledTask -TaskName 'LUMAIR'
Start-Sleep -Seconds 2
# Open the window as the normal (non-admin) user.
Start-Process explorer.exe -ArgumentList "`"$(Join-Path $dst 'LUMAIR.exe')`""
Write-Host "Done. LUMAIR is installed in $dst and runs in the tray."
Start-Sleep -Seconds 3
