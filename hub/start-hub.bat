@echo off
rem Start de Hub op Windows. Dubbelklik op dit bestand.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is niet gevonden. Installeer het van https://nodejs.org ^(kies LTS^) en probeer opnieuw.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Eerste keer: onderdelen installeren...
  call npm install --no-audit --no-fund
)
start "" http://localhost:8810
node hub\server.js
pause
