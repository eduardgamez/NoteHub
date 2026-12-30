# Connects this Windows computer to NoteHub so that Claude can answer from it. ASCII only: Windows PowerShell 5.1
# guesses the encoding of downloads. No administrator rights are needed; everything stays in the user's profile.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = 'Tls12'
  $web = if ($env:NOTEHUB_WEB) { $env:NOTEHUB_WEB } else { '__WEB__' }
  $origin = if ($env:NOTEHUB_ORIGIN) { $env:NOTEHUB_ORIGIN } else { '__ORIGIN__' }
  $folder = Join-Path $env:LOCALAPPDATA 'NoteHub'
  $node = Join-Path $folder 'node.exe'
  $program = Join-Path $folder 'claude-bridge.mjs'
  New-Item -ItemType Directory -Force $folder | Out-Null

  function Find-Claude {
    $found = Get-Command claude.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { return $found.Source }
    $native = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
    if (Test-Path $native) { return $native }
  }
  $claude = Find-Claude
  if (-not $claude) {
    Write-Host 'Instalando Claude Code...'
    Invoke-RestMethod 'https://claude.ai/install.ps1' | Invoke-Expression
    $claude = Find-Claude
    if (-not $claude) { throw 'No se ha podido instalar Claude Code. Instalalo desde https://code.claude.com y repite.' }
  }

  # A private copy of Node.js, so other installations and updates cannot break the connection.
  if (-not (Test-Path $node)) {
    Write-Host 'Preparando la conexion...'
    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
    $dist = 'https://nodejs.org/dist/latest-v24.x'
    $sums = (Invoke-WebRequest -UseBasicParsing "$dist/SHASUMS256.txt").Content
    if ($sums -is [byte[]]) { $sums = [Text.Encoding]::ASCII.GetString($sums) }
    if ($sums -notmatch "(?m)^([0-9a-f]{64})\s+win-$arch/node\.exe\s*$") { throw 'No se ha encontrado Node.js.' }
    $expected = $Matches[1]
    Invoke-WebRequest -UseBasicParsing "$dist/win-$arch/node.exe" -OutFile "$node.new"
    if ((Get-FileHash "$node.new" -Algorithm SHA256).Hash -ne $expected) { Remove-Item "$node.new"; throw 'La descarga de Node.js esta incompleta. Repite la instalacion.' }
    Move-Item -Force "$node.new" $node
  }
  Invoke-WebRequest -UseBasicParsing "$web/claude-bridge.mjs" -OutFile $program
  # Installing again also updates, so stop the version that is running.
  $bridge = Join-Path $folder 'claude-bridge.'
  Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and $_.CommandLine.Contains($bridge) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Invoke-WebRequest -UseBasicParsing "$web/claude-bridge.cmd" -OutFile (Join-Path $folder 'claude-bridge.cmd')

  $status = (& $claude auth status) -join "`n"
  if ($status -notmatch '"loggedIn"\s*:\s*true') {
    Write-Host 'Inicia sesion en Claude en el navegador que se va a abrir.'
    & $claude auth login
  }

  $code = if ($env:NOTEHUB_PAIR_CODE) { $env:NOTEHUB_PAIR_CODE } else { Read-Host 'Escribe el codigo que muestra NoteHub' }
  & $node $program pair $origin $code
  if ($LASTEXITCODE -ne 0) { throw 'NoteHub no ha aceptado el codigo. Pide uno nuevo en Ajustes y repite.' }

  # Starts when the user signs in to Windows, without a window.
  $runner = Join-Path $folder 'claude-bridge.cmd'
  $command = "conhost.exe --headless cmd.exe /d /s /c `"`"$runner`"`""
  $startup = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
  if (-not (Test-Path $startup)) { New-Item $startup | Out-Null } # New accounts may not have it yet.
  Set-ItemProperty $startup -Name 'NoteHubClaude' -Value $command
  $started = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $command }
  if ($started.ReturnValue -ne 0) { throw 'La conexion no ha podido arrancar. Reinicia el ordenador.' }
  Write-Host 'Listo. Claude ya responde en NoteHub desde este ordenador siempre que este encendido.' -ForegroundColor Green
}
