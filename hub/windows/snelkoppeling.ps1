# Zet een "School Hub" snelkoppeling met het Hub icoon op je bureaublad en in het Startmenu.
$map = Split-Path -Parent $PSScriptRoot
$doel = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$argumenten = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $PSScriptRoot 'hub-app.ps1') + '"'
$icoon = Join-Path $map 'public\iconen\hub.ico'
$shell = New-Object -ComObject WScript.Shell

$plekken = @(
  [Environment]::GetFolderPath('Desktop'),
  (Join-Path ([Environment]::GetFolderPath('StartMenu')) 'Programs')
)
foreach ($plek in $plekken) {
  $link = $shell.CreateShortcut((Join-Path $plek 'School Hub.lnk'))
  $link.TargetPath = $doel
  $link.Arguments = $argumenten
  $link.WorkingDirectory = $map
  $link.IconLocation = $icoon
  $link.WindowStyle = 7          # geminimaliseerd: geen zwart venster
  $link.Description = 'School Hub: je modules vinden en bedienen'
  $link.Save()
}
Write-Host "Klaar: 'School Hub' staat op je bureaublad en in het Startmenu."
