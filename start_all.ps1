# SIH26138 - Quantum-Inspired Green Fleet Optimization
# Unified Single-Server Startup Script (Port 8000)

param(
    [switch]$RebuildFrontend,
    [switch]$DevFrontend
)

$root = $PSScriptRoot
Set-Location $root

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  Starting GreenFleet AI (Unified Single-Server Stack)     " -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Cyan

$distIndex = Join-Path $root "frontend\dist\index.html"
if ($RebuildFrontend -or -not (Test-Path $distIndex)) {
    Write-Host "`n[1/2] Building React Frontend Bundle into frontend/dist..." -ForegroundColor Yellow
    npm --prefix "$root\frontend" run build
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Frontend build failed. Aborting startup." -ForegroundColor Red
        exit 1
    }
} else {
    Write-Host "`n[1/2] Using existing frontend/dist bundle (pass -RebuildFrontend to rebuild)." -ForegroundColor DarkGray
}

if ($DevFrontend) {
    Write-Host "[Dev Mode] Launching optional Vite HMR server on http://localhost:5173..." -ForegroundColor Yellow
    Start-Process powershell -ArgumentList "-ExecutionPolicy Bypass -NoExit -Command `"Set-Location '$root\frontend'; npm run dev`""
}

Write-Host "[2/2] Launching Unified FastAPI Server on http://localhost:8000..." -ForegroundColor Yellow
Write-Host "      - Web UI & Embedded Map:  http://localhost:8000" -ForegroundColor White
Write-Host "      - API Documentation:      http://localhost:8000/docs" -ForegroundColor White
Write-Host "      - Health Probe:           http://localhost:8000/health" -ForegroundColor White
Write-Host "==========================================================`n" -ForegroundColor Cyan

& "$root\.venv\Scripts\python.exe" -m uvicorn backend.app.main:app --reload --port 8000
