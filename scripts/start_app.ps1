$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$PyExe = "c:\Users\ramya\AppData\Local\Programs\Python\python314\python.exe"
if (-not (Test-Path $PyExe)) {
    $PyExe = "python"
}

Write-Host "1. Ensuring ETL and ML pipelines are populated..."
Set-Location $Root
& $PyExe -m backend.etl_pipeline
& $PyExe -m backend.ml_engine

Write-Host "2. Starting Flask backend on http://127.0.0.1:5000 ..."
Start-Process -FilePath $PyExe -ArgumentList "-m backend.app" -WorkingDirectory $Root

Write-Host "3. Starting React Vite dev server on http://127.0.0.1:5173 ..."
Set-Location (Join-Path $Root "frontend")
npm.cmd run dev
