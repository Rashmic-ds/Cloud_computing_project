$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$MySqlBin = Join-Path $Root "mysql_portable\mysql-8.4.9-winx64\bin\mysqld.exe"
$BaseDir = Join-Path $Root "mysql_portable\mysql-8.4.9-winx64"
$DataDir = Join-Path $Root "mysql_portable\data"

if (-not (Test-Path $MySqlBin)) {
    Write-Error "Portable MySQL binary not found at $MySqlBin. Please ensure MySQL 8.x is installed or configure .env."
}

Write-Host "Starting MySQL 8.4.9 on 127.0.0.1:3306..."
& $MySqlBin --basedir="$BaseDir" --datadir="$DataDir" --port=3306 --bind-address=127.0.0.1 --console --innodb_buffer_pool_size=512M --max_allowed_packet=64M
