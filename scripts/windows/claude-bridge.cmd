@echo off
rem Runs hidden while the user is signed in to Windows, and brings the connection back if it ever stops.
:loop
for %%F in ("%~dp0claude-bridge.log") do if %%~zF GTR 1000000 del "%~dp0claude-bridge.log"
"%~dp0node.exe" "%~dp0claude-bridge.mjs" >> "%~dp0claude-bridge.log" 2>&1
ping -n 11 127.0.0.1 >nul
goto loop
