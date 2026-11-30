$ErrorActionPreference = "Stop"

Write-Host "Starting StratosCloud Backend (http://127.0.0.1:8000)..." -ForegroundColor Cyan
$backendJob = Start-Process -FilePath "$PSScriptRoot\backend\.venv\Scripts\python.exe" `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" `
    -WorkingDirectory "$PSScriptRoot\backend" `
    -PassThru

Write-Host "Starting StratosCloud Frontend (http://localhost:5173)..." -ForegroundColor Magenta
$frontendJob = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run", "dev" `
    -WorkingDirectory "$PSScriptRoot\frontend" `
    -PassThru

Write-Host "Both servers started! Press Ctrl+C or close windows to stop." -ForegroundColor Green
Write-Host "Dashboard URL: http://localhost:5173" -ForegroundColor Yellow

try {
    Wait-Process -Id $backendJob.Id, $frontendJob.Id
} finally {
    if (!$backendJob.HasExited) { Stop-Process -Id $backendJob.Id -Force }
    if (!$frontendJob.HasExited) { Stop-Process -Id $frontendJob.Id -Force }
}
