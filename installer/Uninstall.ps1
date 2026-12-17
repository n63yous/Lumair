# Removes LUMAIR Control Center. Fans go back to BIOS control first. Lighting keeps its last state.
# Settings in %ProgramData%\LUMAIR are removed too, unless -KeepSettings is given.
param([switch]$KeepSettings)
$ErrorActionPreference = 'Stop'

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
    $extra = if ($KeepSettings) { ' -KeepSettings' } else { '' }
    Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`"$extra"
    exit
}

$dst = Join-Path $env:ProgramFiles 'LUMAIR'
Write-Host 'Removing LUMAIR Control Center...'
if (Get-Process Lumair.Engine -ErrorAction SilentlyContinue) {
    & taskkill.exe /IM Lumair.Engine.exe | Out-Null
    for ($i = 0; $i -lt 20 -and (Get-Process Lumair.Engine -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 250 }
    Get-Process Lumair.Engine -ErrorAction SilentlyContinue | Stop-Process -Force
}
Get-Process LUMAIR -ErrorAction SilentlyContinue | Stop-Process -Force

Unregister-ScheduledTask -TaskName 'LUMAIR' -Confirm:$false -ErrorAction SilentlyContinue
Remove-Item (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\LUMAIR Control Center.lnk') -ErrorAction SilentlyContinue
Remove-Item 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\LUMAIR' -Recurse -ErrorAction SilentlyContinue
if (-not $KeepSettings) { Remove-Item (Join-Path $env:ProgramData 'LUMAIR') -Recurse -Force -ErrorAction SilentlyContinue }

# This script may be running from inside the folder, so delete the folder after it exits.
Start-Process cmd.exe -WindowStyle Hidden -ArgumentList "/c timeout /t 2 >nul & rmdir /s /q `"$dst`""
Write-Host 'LUMAIR was removed.'
Start-Sleep -Seconds 2
