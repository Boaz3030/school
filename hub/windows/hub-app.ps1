# Start de Hub (als hij nog niet draait, zonder zwart venster) en opent hem als app in een eigen venster.
# Wordt gestart door "Hub.bat" of door de snelkoppeling op je bureaublad.
$ErrorActionPreference = 'Stop'
$map = Split-Path -Parent $PSScriptRoot          # de map van de Hub (een niveau boven "windows")
Set-Location $map
$poort = if ($env:HUB_PORT) { $env:HUB_PORT } else { 8810 }
$adres = "http://localhost:$poort"
Add-Type -AssemblyName System.Windows.Forms

function Draait {
  try { Invoke-WebRequest -UseBasicParsing "$adres/api/modules" -TimeoutSec 2 | Out-Null; return $true } catch { return $false }
}

if (-not (Draait)) {
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) {
    [System.Windows.Forms.MessageBox]::Show("Node.js is niet gevonden. Installeer het van https://nodejs.org (kies LTS) en probeer opnieuw.", "Hub") | Out-Null
    exit 1
  }
  if (-not (Test-Path (Join-Path $map 'node_modules'))) {
    # De eerste keer: onderdelen installeren (dit venster blijft even open)
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'npm install --no-audit --no-fund' -WorkingDirectory $map -Wait
  }
  New-Item -ItemType Directory -Force -Path (Join-Path $map 'data') | Out-Null
  Start-Process -FilePath $node.Source -ArgumentList 'hub\server.js' -WorkingDirectory $map -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $map 'data\hub.log') -RedirectStandardError (Join-Path $map 'data\hub-fouten.log')
  for ($i = 0; $i -lt 40 -and -not (Draait); $i++) { Start-Sleep -Milliseconds 500 }
  if (-not (Draait)) {
    [System.Windows.Forms.MessageBox]::Show("De Hub start niet. Kijk in data\hub-fouten.log in de map van de Hub.", "Hub") | Out-Null
    exit 1
  }
}

# Een eigen venster zonder adresbalk: Edge (zit op elke Windows), anders Chrome, anders de gewone browser
$kandidaten = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$browser = $kandidaten | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if ($browser) {
  Start-Process -FilePath $browser -ArgumentList "--app=$adres", '--window-size=1200,860'
} else {
  Start-Process $adres
}
