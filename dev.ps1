<#
.SYNOPSIS
    Launches TrackDeck in development mode (Vite dev server + .NET 8 WPF Engine).
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$uiDir = Join-Path $root 'TrackDeck.UI'
$engineDir = Join-Path $root 'TrackDeck.Engine'
$devUrl = 'http://localhost:5173'

Write-Host 'Starting TrackDeck Dev Environment...' -ForegroundColor Cyan

# Verify .NET 8 SDK is installed
$sdks = & dotnet --list-sdks 2>$null
if (-not ($sdks | Where-Object { $_ -match '^8\.' })) {
    Write-Host ''
    Write-Host 'WARNING: .NET 8 SDK was not detected on this machine.' -ForegroundColor Yellow
    Write-Host 'Install it with: winget install Microsoft.DotNet.SDK.8' -ForegroundColor Yellow
    Write-Host ''
}

# Install UI dependencies if missing
if (-not (Test-Path (Join-Path $uiDir 'node_modules'))) {
    Write-Host 'Installing TrackDeck.UI dependencies...' -ForegroundColor DarkGray
    Push-Location $uiDir
    try {
        npm install
    }
    finally {
        Pop-Location
    }
}

# Start Vite dev server in background
Write-Host "Starting Vite dev server at $devUrl ..." -ForegroundColor Green
$viteProc = Start-Process -FilePath 'cmd.exe' `
    -ArgumentList '/c', 'npm run dev' `
    -WorkingDirectory $uiDir `
    -NoNewWindow `
    -PassThru

try {
    # Wait until Vite is reachable (up to ~15s)
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        if ($viteProc.HasExited) {
            throw 'Vite dev server exited unexpectedly.'
        }
        try {
            $resp = Invoke-WebRequest -Uri $devUrl -UseBasicParsing -TimeoutSec 1 -ErrorAction Stop
            if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400) {
                $ready = $true
                break
            }
        }
        catch {
            Start-Sleep -Milliseconds 500
        }
    }

    if (-not $ready) {
        Write-Host 'Vite is still warming up; launching TrackDeck.Engine (it will auto-retry).' -ForegroundColor Yellow
    }

    Write-Host 'Launching TrackDeck.Engine (Debug)...' -ForegroundColor Green
    Push-Location $engineDir
    try {
        & dotnet run --configuration Debug
    }
    finally {
        Pop-Location
    }
}
finally {
    if ($viteProc -and -not $viteProc.HasExited) {
        Write-Host 'Stopping Vite dev server...' -ForegroundColor DarkGray
        & taskkill /PID $viteProc.Id /T /F 2>$null | Out-Null
    }
}
