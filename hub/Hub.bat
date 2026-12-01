@echo off
rem Start de Hub en opent hem als app (eigen venster).
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0windows\hub-app.ps1"
