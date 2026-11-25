<#
.SYNOPSIS  Environment check for Omega Monte Carlo Lab. Prints status only; changes nothing.
#>
$ErrorActionPreference = 'Continue'

$Root       = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $Root 'backend'
$FrontDir   = Join-Path $Root 'frontend'
$VenvPy     = Join-Path $BackendDir '.venv\Scripts\python.exe'

$m = [Environment]::GetEnvironmentVariable('Path', 'Machine')
$u = [Environment]::GetEnvironmentVariable('Path', 'User')
$env:Path = (($m, $u) | Where-Object { $_ }) -join ';'

function Row([string]$k, [string]$v) { '{0,-18} {1}' -f $k, $v }

$py312 = Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'
if (Test-Path $py312) {
  Row 'Python 3.12' "$py312  ($((& $py312 --version) 2>&1))"
} else {
  Row 'Python 3.12' "MISSING (expected $py312)"
}

if (Test-Path $VenvPy) {
  Row 'venv python' "$VenvPy  ($((& $VenvPy --version) 2>&1))"
} else {
  Row 'venv python' 'MISSING (run scripts\dev.ps1 -SetupOnly)'
}

$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) { Row 'node' "$(& node --version)  ($($node.Source))" } else { Row 'node' 'MISSING' }
$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if ($npm) { Row 'npm' "$(& npm.cmd --version)" } else { Row 'npm' 'MISSING' }

Row 'node_modules' $(if (Test-Path (Join-Path $FrontDir 'node_modules')) { 'present' } else { 'MISSING (run scripts\dev.ps1 -SetupOnly)' })

foreach ($p in 8000, 5173) {
  $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { Row "port $p" "IN USE by PID $($c.OwningProcess)" } else { Row "port $p" 'free' }
}

Row '.env' $(if (Test-Path (Join-Path $Root '.env')) { 'exists' } else { 'missing (copy .env.example if you need API keys)' })

try {
  $r = Invoke-WebRequest -Uri 'http://localhost:8000/health' -UseBasicParsing -TimeoutSec 3
  Row 'backend /health' "$($r.StatusCode) $($r.Content)"
} catch {
  Row 'backend /health' 'not reachable'
}
exit 0
