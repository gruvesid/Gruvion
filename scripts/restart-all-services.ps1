# Restart all local dev services: stop then start (Windows PowerShell)
# Run from repo root: .\scripts\restart-all-services.ps1
# Or: pnpm restart:all

$ErrorActionPreference = "Continue"
$scriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $PSCommandPath }
$repoRoot = Split-Path -Parent $scriptDir

Write-Host "=== Restarting SF2D365 dev services (stop + start) ===" -ForegroundColor Cyan
& (Join-Path $scriptDir "stop-all-services.ps1") @args
Start-Sleep -Seconds 2
Write-Host ""
Set-Location -LiteralPath $repoRoot | Out-Null
& (Join-Path $scriptDir "start-all-services.ps1")
