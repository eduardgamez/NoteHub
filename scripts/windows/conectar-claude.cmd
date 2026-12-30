@echo off
title NoteHub - Claude
rem Opened from PowerShell 7, its modules would replace the ones Windows PowerShell needs.
set "PSModulePath="
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; Invoke-Expression (New-Object Net.WebClient).DownloadString('__WEB__/claude-windows.ps1')"
pause
