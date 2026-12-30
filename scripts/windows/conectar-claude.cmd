@echo off
title NoteHub - Claude
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; Invoke-Expression (New-Object Net.WebClient).DownloadString('__WEB__/claude-windows.ps1')"
pause
