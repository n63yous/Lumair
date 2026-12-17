@echo off
rem Removes LUMAIR Control Center (asks for administrator permission).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Uninstall.ps1"
