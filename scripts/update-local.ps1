param(
  [string]$InstallDir = "D:\Scoop\apps\cadence"
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot

try {
  Write-Host "[1/4] Building Cadence frontend..." -ForegroundColor Cyan
  npm run build
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Write-Host "[2/4] Packaging app.asar locally (no installer, no publish)..." -ForegroundColor Cyan
  npx electron-builder --win dir --publish never
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  $srcAsar = Join-Path $projectRoot "release\win-unpacked\resources\app.asar"
  $srcExe = Join-Path $projectRoot "release\win-unpacked\Cadence.exe"
  $dstAsar = Join-Path $InstallDir "resources\app.asar"
  $exePath = Join-Path $InstallDir "Cadence.exe"

  if (-not (Test-Path $srcAsar)) {
    throw "Built app.asar not found at $srcAsar"
  }
  if (-not (Test-Path $srcExe)) {
    throw "Built Cadence.exe not found at $srcExe"
  }
  if (-not (Test-Path $exePath)) {
    throw "Installed Cadence.exe not found at $exePath"
  }

  Write-Host "[3/4] Closing running Cadence and updating Cadence.exe + resources\app.asar..." -ForegroundColor Cyan
  Get-Process -Name "Cadence" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 800

  Copy-Item -Path $srcAsar -Destination $dstAsar -Force
  Copy-Item -Path $srcExe -Destination $exePath -Force

  Write-Host "[4/4] Relaunching Cadence..." -ForegroundColor Green
  Start-Process -FilePath $exePath
  Write-Host "Done! Updated $InstallDir (local only, settings & login preserved)." -ForegroundColor Green
} finally {
  Pop-Location
}
