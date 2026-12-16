<#
  Share the lab from this PC with a temporary public link (Cloudflare quick tunnel).

  Run from the repo root in PowerShell:
      powershell -ExecutionPolicy Bypass -File deploy\tunnel.ps1

  It builds the dashboard, starts one local server (dashboard + API) on 127.0.0.1 only,
  warms it up with one SPY run, then opens a Cloudflare tunnel and prints the
  https://....trycloudflare.com link (also copied to the clipboard).
  Keep this window open while you present. Press Ctrl+C to stop everything.
  The link changes every time you run this script.

  Needs: cloudflared (winget install --id Cloudflare.cloudflared), Node.js, and the
  backend venv at backend\.venv (see the main README).
#>
$ErrorActionPreference = 'Stop'
$Root     = Split-Path -Parent $PSScriptRoot
$Backend  = Join-Path $Root 'backend'
$Frontend = Join-Path $Root 'frontend'
$Python   = Join-Path $Backend '.venv\Scripts\python.exe'
$Serve    = Join-Path $PSScriptRoot 'serve.py'
$Port     = 7860
$LogDir   = Join-Path $env:TEMP 'monte-carlo-lab-tunnel'
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

# 0) Checks
$cf = Get-Command cloudflared -ErrorAction SilentlyContinue
if (-not $cf) {
    Write-Host 'cloudflared is not installed. Install it with:' -ForegroundColor Yellow
    Write-Host '    winget install --id Cloudflare.cloudflared' -ForegroundColor Yellow
    Write-Host 'then close and reopen PowerShell and run this script again.'
    exit 1
}
if (-not (Test-Path $Python)) { throw "Python venv not found at $Python (see the main README for setup)." }

# 1) Build the dashboard
Write-Host 'Building the dashboard...' -ForegroundColor Cyan
Push-Location $Frontend
try {
    if (-not (Test-Path (Join-Path $Frontend 'node_modules'))) { npm ci --no-audit --no-fund; if ($LASTEXITCODE) { throw 'npm ci failed' } }
    npm run build; if ($LASTEXITCODE) { throw 'npm run build failed' }
} finally { Pop-Location }

$server = $null; $tunnel = $null
try {
    # 2) Start the server on this PC only (the tunnel is the only way in from outside)
    Write-Host 'Starting the lab server...' -ForegroundColor Cyan
    $env:HOST = '127.0.0.1'
    $env:PORT = "$Port"
    $env:ALLOWED_HOSTS = 'localhost,127.0.0.1,*.trycloudflare.com'
    $server = Start-Process -FilePath $Python -ArgumentList "`"$Serve`"" -WorkingDirectory $Backend `
        -NoNewWindow -PassThru `
        -RedirectStandardOutput (Join-Path $LogDir 'server.out.log') `
        -RedirectStandardError  (Join-Path $LogDir 'server.err.log')

    $ok = $false
    for ($i = 0; $i -lt 90; $i++) {
        Start-Sleep -Seconds 2
        if ($server.HasExited) { break }
        try { Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 3 | Out-Null; $ok = $true; break } catch { }
    }
    if (-not $ok) { throw "The server did not start. See $LogDir\server.err.log" }

    # 3) Warm up: one SPY run downloads prices and compiles the fast code paths
    Write-Host 'Warming up with one SPY run...' -ForegroundColor Cyan
    try {
        $body = '{"data":{"symbol":"SPY"},"engine":"gbm","n_paths":2000}'
        Invoke-RestMethod "http://127.0.0.1:$Port/api/simulate" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 180 | Out-Null
        Write-Host 'Warm-up done.' -ForegroundColor Green
    } catch { Write-Host "Warm-up run failed (the app may still work): $($_.Exception.Message)" -ForegroundColor Yellow }

    # 4) Open the tunnel and show the link
    Write-Host 'Opening the Cloudflare tunnel...' -ForegroundColor Cyan
    $cfLog = Join-Path $LogDir 'cloudflared.log'
    if (Test-Path $cfLog) { Remove-Item $cfLog -Force }
    $tunnel = Start-Process -FilePath $cf.Source -ArgumentList "tunnel --no-autoupdate --url http://127.0.0.1:$Port" `
        -NoNewWindow -PassThru `
        -RedirectStandardOutput (Join-Path $LogDir 'cloudflared.out.log') -RedirectStandardError $cfLog

    $url = $null
    for ($i = 0; $i -lt 60 -and -not $url; $i++) {
        Start-Sleep -Seconds 1
        if (Test-Path $cfLog) {
            $text = Get-Content -Path $cfLog -Raw -ErrorAction SilentlyContinue
            if ($text -match 'https://[a-z0-9-]+\.trycloudflare\.com') { $url = $Matches[0] }
        }
    }
    if (-not $url) { throw "No tunnel link appeared. See $cfLog" }

    try { Set-Clipboard -Value $url } catch { }
    Write-Host ''
    Write-Host '  Your lab is live at:' -ForegroundColor Green
    Write-Host "  $url" -ForegroundColor Green
    Write-Host '  (copied to the clipboard)'
    Write-Host ''
    Write-Host '  Keep this window open while you present. Press Ctrl+C to stop.'
    while (-not $server.HasExited -and -not $tunnel.HasExited) { Start-Sleep -Seconds 2 }
    Write-Host 'The server or the tunnel stopped. See the logs in' $LogDir -ForegroundColor Yellow
}
finally {
    foreach ($p in @($tunnel, $server)) { if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }
    Write-Host 'Stopped the lab server and the tunnel.'
}
