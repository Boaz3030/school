@echo off
rem Zet de Hub uit.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\hub-stop.ps1"
timeout /t 3 >nul
