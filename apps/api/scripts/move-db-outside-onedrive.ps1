# Run this with API STOPPED to move SQLite DB outside OneDrive (fixes "database is locked")
# Usage: .\scripts\move-db-outside-onedrive.ps1

$Source = Join-Path $PSScriptRoot "..\data\sf2d365.db"
$DestDir = Join-Path $env:LOCALAPPDATA "Orbit"
$Dest = Join-Path $DestDir "sf2d365.db"

if (-not (Test-Path $Source)) {
  Write-Host "Source DB not found: $Source"
  exit 1
}

if (-not (Test-Path $DestDir)) {
  New-Item -ItemType Directory -Path $DestDir -Force
}

Copy-Item $Source $Dest -Force
Write-Host "Copied DB to $Dest"
Write-Host "Add to .env: SQLITE_DB_PATH=$($Dest -replace '\\','/')"
Write-Host "Then restart the API."
