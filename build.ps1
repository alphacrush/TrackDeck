<#
.SYNOPSIS
    Builds a standalone Release package of TrackDeck into ./Release/
    1. Builds TrackDeck.UI (Vite production bundle)
    2. Copies TrackDeck.UI/dist into TrackDeck.Engine/wwwroot
    3. Publishes TrackDeck.Engine (Release, win-x64, self-contained) into Release/
    4. Copies VirtualDJ/ XML files into Release/VirtualDJ/
    5. Compiles Installer/TrackDeck.iss into Installer/Output/TrackDeck-Setup.exe if Inno Setup 6 is installed
#>
[CmdletBinding()]
param(
    [switch]$FrameworkDependent
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$uiDir = Join-Path $root 'TrackDeck.UI'
$uiDist = Join-Path $uiDir 'dist'
$engineDir = Join-Path $root 'TrackDeck.Engine'
$wwwrootDir = Join-Path $engineDir 'wwwroot'
$vdjDir = Join-Path $root 'VirtualDJ'
$releaseDir = Join-Path $root 'Release'

Write-Host '=== TrackDeck Standalone Release Build ===' -ForegroundColor Cyan

# Ensure .NET 8 SDK is installed before publishing
$sdks = & dotnet --list-sdks 2>$null
if (-not ($sdks | Where-Object { $_ -match '^8\.' })) {
    throw '.NET 8 SDK is required to publish TrackDeck.Engine. Install it with: winget install Microsoft.DotNet.SDK.8'
}

# 1. Build TrackDeck.UI
Write-Host '[1/4] Building TrackDeck.UI (npm run build)...' -ForegroundColor Green
Push-Location $uiDir
try {
    if (-not (Test-Path (Join-Path $uiDir 'node_modules'))) {
        npm install
        if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
    }
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'TrackDeck.UI build failed.' }
}
finally {
    Pop-Location
}

if (-not (Test-Path (Join-Path $uiDist 'index.html'))) {
    throw "Expected Vite output not found at $uiDist\index.html"
}

# 2. Copy dist -> TrackDeck.Engine/wwwroot
Write-Host '[2/4] Copying TrackDeck.UI/dist -> TrackDeck.Engine/wwwroot...' -ForegroundColor Green
if (Test-Path $wwwrootDir) {
    Remove-Item -Path $wwwrootDir -Recurse -Force
}
New-Item -ItemType Directory -Path $wwwrootDir -Force | Out-Null
Copy-Item -Path (Join-Path $uiDist '*') -Destination $wwwrootDir -Recurse -Force

# 3. Publish TrackDeck.Engine -> Release/
$publishSelfContained = if ($FrameworkDependent) { 'false' } else { 'true' }
Write-Host "[3/4] Publishing TrackDeck.Engine (Release, win-x64, self-contained=$publishSelfContained)..." -ForegroundColor Green
if (Test-Path $releaseDir) {
    Remove-Item -Path $releaseDir -Recurse -Force
}
New-Item -ItemType Directory -Path $releaseDir -Force | Out-Null

Push-Location $engineDir
try {
    & dotnet publish -c Release -r win-x64 --self-contained $publishSelfContained -o $releaseDir
    if ($LASTEXITCODE -ne 0) { throw 'dotnet publish failed.' }
}
finally {
    Pop-Location
}

# 4. Ensure VirtualDJ XMLs are present beside the executable
Write-Host '[4/4] Copying VirtualDJ XML definitions into Release/VirtualDJ/...' -ForegroundColor Green
$releaseVdjDir = Join-Path $releaseDir 'VirtualDJ'
New-Item -ItemType Directory -Path $releaseVdjDir -Force | Out-Null
Copy-Item -Path (Join-Path $vdjDir '*.xml') -Destination $releaseVdjDir -Force

Write-Host ''
Write-Host "Build complete! Standalone package ready at: $releaseDir" -ForegroundColor Cyan
Write-Host 'Run Release\TrackDeck.Engine.exe after creating loopMIDI port "TrackDeck".' -ForegroundColor DarkGray
Write-Host ''
# Auto-compile TrackDeck-Setup.exe when Inno Setup 6 is installed
$isccCandidates = @(
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
)
$iscc = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($iscc) {
    Write-Host '[5/5] Compiling all-in-one installer (TrackDeck-Setup.exe)...' -ForegroundColor Green
    & $iscc (Join-Path $root 'Installer\TrackDeck.iss')
    if ($LASTEXITCODE -ne 0) { throw 'Inno Setup compilation failed.' }
    Write-Host "Installer ready: $(Join-Path $root 'Installer\Output\TrackDeck-Setup.exe')" -ForegroundColor Cyan
} else {
    Write-Host 'Optional Windows Installer (requires Inno Setup 6):' -ForegroundColor DarkGray
    Write-Host '  "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" Installer\TrackDeck.iss' -ForegroundColor DarkGray
    Write-Host '  Output: Installer\Output\TrackDeck-Setup.exe' -ForegroundColor DarkGray
}
