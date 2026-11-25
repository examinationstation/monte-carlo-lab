<#
.SYNOPSIS
  One-command launcher for Omega Monte Carlo Lab (backend :8000 + frontend :5173).

.DESCRIPTION
  Run from anywhere:  powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
  First run creates backend\.venv (Python 3.12) and installs deps (pip + npm ci).

.PARAMETER NoBrowser   Do not open the default browser.
.PARAMETER SetupOnly   Do first-run setup, then exit 0.
.PARAMETER Detach      Start both servers, write PIDs to backend\.cache\dev.pids, return.
.PARAMETER Stop        Stop the servers recorded by a previous -Detach run.
#>
[CmdletBinding()]
param(
  [switch]$NoBrowser,
  [switch]$SetupOnly,
  [switch]$Detach,
  [switch]$Stop
)

$ErrorActionPreference = 'Stop'

$Root       = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $Root 'backend'
$FrontDir   = Join-Path $Root 'frontend'
$VenvDir    = Join-Path $BackendDir '.venv'
$VenvPy     = Join-Path $VenvDir 'Scripts\python.exe'
$CacheDir   = Join-Path $BackendDir '.cache'
$PidFile    = Join-Path $CacheDir 'dev.pids'
$BackendPort  = 8000
$FrontendPort = 5173
$HealthUrl    = "http://localhost:$BackendPort/health"
$FrontUrl     = "http://localhost:$FrontendPort"

function Fail([string]$msg) {
  Write-Host "ERROR: $msg" -ForegroundColor Red
  exit 1
}

function Invoke-Native([string]$Exe, [string[]]$Arguments) {
  # Windows PowerShell 5.1 turns a native tool's stderr (e.g. an npm or pip *warning*) into a
  # terminating error under $ErrorActionPreference='Stop' when output is redirected. Judge
  # native tools by their exit code only (found by the Wave 6 fresh-clone test).
  $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try {
    & $Exe @Arguments 2>&1 | ForEach-Object { Write-Host "$_" }
    return $LASTEXITCODE
  } finally { $ErrorActionPreference = $prev }
}

function Update-PathFromRegistry {
  $m = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $u = [Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = (($m, $u) | Where-Object { $_ }) -join ';'
}

function Stop-Tree([int]$ProcId) {
  # Kills a process tree we started. Never by name.
  try {
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    & taskkill.exe /PID $ProcId /T /F 2>&1 | Out-Null
  } catch { } finally { $ErrorActionPreference = $prev }
}

function Get-PortOwner([int]$Port) {
  $c = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return [int]$c.OwningProcess }
  return $null
}

function Wait-Url([string]$Url, [string]$Name, $Proc, [int]$TimeoutSec = 60) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    if ($Proc -and $Proc.HasExited) {
      throw "$Name process exited early (code $($Proc.ExitCode)). See logs in $CacheDir"
    }
    try {
      $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3
      if ($r.StatusCode -eq 200) { return }
    } catch { }
    Start-Sleep -Milliseconds 500
  }
  throw "$Name did not return HTTP 200 at $Url within $TimeoutSec s. See logs in $CacheDir"
}

# ---------------------------------------------------------------- -Stop
if ($Stop) {
  if (-not (Test-Path $PidFile)) {
    Write-Host 'No dev.pids file; nothing to stop.'
    exit 0
  }
  foreach ($line in Get-Content $PidFile) {
    # Format: name=PID|startTimeISO|exePath
    if ($line -match '^(\w+)=(\d+)\|([^|]*)\|(.*)$') {
      $name = $Matches[1]; $procId = [int]$Matches[2]; $recStart = $Matches[3]; $recExe = $Matches[4]
      try {
        $cur = Get-Process -Id $procId -ErrorAction Stop
        $curStart = $cur.StartTime.ToString('o')
        $curExe = $cur.Path
        if ($curStart -eq $recStart -and $curExe -eq $recExe) {
          Write-Host "Stopping $name (PID $procId)"
          Stop-Tree $procId
        } else {
          Write-Host "skipping PID ${procId}: not the process dev.ps1 started"
        }
      } catch {
        Write-Host "PID $procId ($name) is not running; nothing to stop."
      }
    } elseif ($line.Trim()) {
      Write-Host "skipping unrecognised line in dev.pids: $line"
    }
  }
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
  Write-Host 'Stopped.'
  exit 0
}

Update-PathFromRegistry

# ---------------------------------------------------------------- setup
function Find-Python312 {
  $cand = Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'
  if (Test-Path $cand) { return $cand }
  $py = Get-Command py -ErrorAction SilentlyContinue
  if ($py) {
    try {
      $p = & $py.Source -3.12 -c 'import sys; print(sys.executable)' 2>$null
      if ($LASTEXITCODE -eq 0 -and $p -and (Test-Path $p.Trim())) { return $p.Trim() }
    } catch { }
  }
  return $null
}

if (-not (Test-Path $VenvPy)) {
  $py312 = Find-Python312
  if (-not $py312) {
    Fail "Python 3.12 not found. Expected $env:LOCALAPPDATA\Programs\Python\Python312\python.exe (or 'py -3.12'). Install Python 3.12 from python.org and re-run."
  }
  Write-Host "Creating venv with $py312"
  $rc = Invoke-Native $py312 @('-m', 'venv', $VenvDir)
  if ($rc -ne 0 -or -not (Test-Path $VenvPy)) { Fail 'venv creation failed.' }
  Write-Host 'Installing backend requirements (requirements.lock)...'
  $rc = Invoke-Native $VenvPy @('-m', 'pip', 'install', '--disable-pip-version-check', '-r', (Join-Path $BackendDir 'requirements.lock'))
  if ($rc -ne 0) { Fail 'pip install failed.' }
} else {
  Write-Host 'Backend venv present.'
}

$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npm) { Fail 'npm not found on PATH. Install Node.js LTS from nodejs.org and re-run.' }

if (-not (Test-Path (Join-Path $FrontDir 'node_modules'))) {
  Write-Host 'Installing frontend dependencies (npm ci)...'
  Push-Location $FrontDir
  try {
    $rc = Invoke-Native $npm.Source @('ci')
    if ($rc -ne 0) { Fail 'npm ci failed.' }
  } finally { Pop-Location }
} else {
  Write-Host 'Frontend node_modules present.'
}

if ($SetupOnly) {
  Write-Host 'Setup complete.' -ForegroundColor Green
  exit 0
}

# ---------------------------------------------------------------- ports
$busy = $false
foreach ($p in @($BackendPort, $FrontendPort)) {
  $owner = Get-PortOwner $p
  if ($owner) {
    $busy = $true
    $pn = (Get-Process -Id $owner -ErrorAction SilentlyContinue).ProcessName
    Write-Host "Port $p is already in use by PID $owner ($pn)." -ForegroundColor Red
  }
}
if ($busy) {
  Fail "Free the port(s) above (e.g. 'scripts\dev.ps1 -Stop' if started with -Detach, or 'taskkill /PID <pid> /T /F') and re-run."
}

# ---------------------------------------------------------------- start
New-Item -ItemType Directory -Force $CacheDir | Out-Null
$beProc = $null
$feProc = $null
$handedOff = $false

try {
  Write-Host 'Starting backend...'
  $beProc = Start-Process -FilePath $VenvPy `
    -ArgumentList @('-m', 'uvicorn', 'api.main:app', '--port', "$BackendPort") `
    -WorkingDirectory $BackendDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $CacheDir 'dev-backend.out.log') `
    -RedirectStandardError  (Join-Path $CacheDir 'dev-backend.err.log')

  Write-Host 'Starting frontend...'
  $feProc = Start-Process -FilePath $npm.Source `
    -ArgumentList @('run', 'dev') `
    -WorkingDirectory $FrontDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $CacheDir 'dev-frontend.out.log') `
    -RedirectStandardError  (Join-Path $CacheDir 'dev-frontend.err.log')

  Wait-Url $HealthUrl 'Backend' $beProc 60
  Write-Host "Backend ready:  $HealthUrl" -ForegroundColor Green
  Wait-Url $FrontUrl 'Frontend' $feProc 60
  Write-Host "Frontend ready: $FrontUrl" -ForegroundColor Green

  if ($Detach) {
    $recs = foreach ($pair in @(@('backend', $beProc), @('frontend', $feProc))) {
      $gp = Get-Process -Id $pair[1].Id -ErrorAction Stop
      "$($pair[0])=$($gp.Id)|$($gp.StartTime.ToString('o'))|$($gp.Path)"
    }
    Set-Content -Path $PidFile -Encoding ASCII -Value @($recs)
    $handedOff = $true
    Write-Host "Detached. PIDs written to $PidFile. Stop with: scripts\dev.ps1 -Stop"
    Write-Host "Open $FrontUrl"
    exit 0
  }

  Write-Host ''
  Write-Host "Omega Monte Carlo Lab: $FrontUrl   (Ctrl+C to stop)" -ForegroundColor Cyan
  if (-not $NoBrowser) { Start-Process $FrontUrl }

  while ($true) {
    if ($beProc.HasExited) { throw "Backend exited (code $($beProc.ExitCode))." }
    if ($feProc.HasExited) { throw "Frontend exited (code $($feProc.ExitCode))." }
    Start-Sleep -Seconds 1
  }
}
catch {
  Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
  $script:failed = $true
}
finally {
  if (-not $handedOff) {
    Write-Host 'Stopping servers...'
    if ($beProc) { Stop-Tree $beProc.Id }
    if ($feProc) { Stop-Tree $feProc.Id }
  }
}
if ($script:failed) { exit 1 }
