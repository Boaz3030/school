# Zet de Hub uit (het node programma dat hub\server.js draait).
$gestopt = 0
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like '*hub\server.js*' -or $_.CommandLine -like '*hub/server.js*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force; $gestopt++ }
if ($gestopt) { Write-Host 'De Hub is gestopt.' } else { Write-Host 'De Hub draaide niet.' }
