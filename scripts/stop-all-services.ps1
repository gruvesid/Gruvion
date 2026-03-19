# Stop all local dev services (Windows PowerShell)
# Run from repo root: .\scripts\stop-all-services.ps1
# Or: pnpm stop:all

$ErrorActionPreference = "Continue"
$scriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $PSCommandPath }; $repoRoot = Split-Path -Parent $scriptDir

Write-Host "=== Stopping SF2D365 dev services ===" -ForegroundColor Cyan

$ports = @(3001, 4001, 8001, 8000)  # Web, API, AI (Windows), AI (legacy)
$killed = @()

foreach ($port in $ports) {
    try {
        $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($conn) {
            $procId = $conn.OwningProcess
            $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
            if ($proc) {
                Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
                $killed += "port $port (PID $procId)"
            }
        }
    } catch {
        # Fallback: netstat + taskkill if Get-NetTCPConnection fails
        $line = netstat -ano | Select-String "LISTENING" | Select-String ":\s*$port\s"
        if ($line) {
            $parts = $line -split '\s+'
            $procId = $parts[-1]
            if ($procId -match '^\d+$') {
                Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
                $killed += "port $port (PID $procId)"
            }
        }
    }
}

if ($killed.Count -gt 0) {
    Write-Host "Stopped: $($killed -join ', ')" -ForegroundColor Green
} else {
    Write-Host "No dev processes found on ports 3001, 4001, 8001, 8000." -ForegroundColor Gray
}

# Optional: stop Docker stack
$stopDocker = $args -contains "--docker"
if ($stopDocker -or $env:STOP_DOCKER -eq "1") {
    Set-Location -LiteralPath $repoRoot | Out-Null
    docker compose -f docker/docker-compose.dev.yml down 2>$null
    Write-Host "Docker stack stopped." -ForegroundColor Green
} else {
    Write-Host "Docker left running. To stop: pnpm stop:all -- --docker" -ForegroundColor Gray
}

Write-Host "Done." -ForegroundColor Cyan
