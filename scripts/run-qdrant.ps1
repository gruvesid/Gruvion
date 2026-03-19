# Run Qdrant locally on Windows (no Docker).
# Usage: .\scripts\run-qdrant.ps1
# API: http://localhost:6333
# Dashboard: http://localhost:6333/dashboard (after Web UI is installed below)

$QdrantDir = Join-Path $PSScriptRoot ".." ".qdrant"
$ZipPath = Join-Path $env:TEMP "qdrant-x86_64-pc-windows-msvc.zip"
$Version = "v1.16.3"
$Url = "https://github.com/qdrant/qdrant/releases/download/$Version/qdrant-x86_64-pc-windows-msvc.zip"

# Web UI (dashboard) - Windows binary does not include it
$StaticDir = Join-Path $QdrantDir "static"
$WebUiZip = Join-Path $env:TEMP "dist-qdrant.zip"
$WebUiUrl = "https://github.com/qdrant/qdrant-web-ui/releases/download/v0.2.6/dist-qdrant.zip"

if (-not (Test-Path $QdrantDir)) {
    New-Item -ItemType Directory -Path $QdrantDir -Force | Out-Null
}

$ExePath = Join-Path $QdrantDir "qdrant.exe"
if (-not (Test-Path $ExePath)) {
    Write-Host "Downloading Qdrant $Version..."
    Invoke-WebRequest -Uri $Url -OutFile $ZipPath -UseBasicParsing
    Write-Host "Extracting..."
    Expand-Archive -Path $ZipPath -DestinationPath $QdrantDir -Force
    Remove-Item $ZipPath -ErrorAction SilentlyContinue
}

# Install Web UI so http://localhost:6333/dashboard works
if (-not (Test-Path (Join-Path $StaticDir "index.html"))) {
    Write-Host "Downloading Qdrant Web UI (dashboard)..."
    Invoke-WebRequest -Uri $WebUiUrl -OutFile $WebUiZip -UseBasicParsing
    $ExtractTemp = Join-Path $env:TEMP "qdrant-web-ui-extract"
    if (Test-Path $ExtractTemp) { Remove-Item $ExtractTemp -Recurse -Force }
    Expand-Archive -Path $WebUiZip -DestinationPath $ExtractTemp -Force
    if (-not (Test-Path $StaticDir)) { New-Item -ItemType Directory -Path $StaticDir -Force | Out-Null }
    # dist-qdrant.zip may have root files or a single folder
    $distFolder = Join-Path $ExtractTemp "dist"
    if (Test-Path $distFolder) {
        Copy-Item (Join-Path $distFolder "*") $StaticDir -Recurse -Force
    } else {
        $contents = Get-ChildItem $ExtractTemp
        if ($contents.Count -eq 1 -and $contents[0].PSIsContainer) {
            Copy-Item (Join-Path $contents[0].FullName "*") $StaticDir -Recurse -Force
        } else {
            Copy-Item (Join-Path $ExtractTemp "*") $StaticDir -Recurse -Force
        }
    }
    Remove-Item $WebUiZip -ErrorAction SilentlyContinue
    Remove-Item $ExtractTemp -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "Web UI installed. Dashboard will be at http://localhost:6333/dashboard"
}

Write-Host "Starting Qdrant at http://localhost:6333 (storage: $QdrantDir)"
Set-Location $QdrantDir
& .\qdrant.exe
