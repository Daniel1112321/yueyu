[CmdletBinding()]
param()

$workspace = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not $workspace.StartsWith('F:\', [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "This project must be located on F: to keep all generated data there. Current path: $workspace"
}

$cacheRoot = Join-Path $workspace '.cache'
$directories = @(
  (Join-Path $cacheRoot 'npm'),
  (Join-Path $cacheRoot 'electron'),
  (Join-Path $cacheRoot 'electron-builder'),
  (Join-Path $cacheRoot 'temp'),
  (Join-Path $workspace 'data')
)
$directories | ForEach-Object { New-Item -ItemType Directory -Force -Path $_ | Out-Null }

$env:npm_config_cache = Join-Path $cacheRoot 'npm'
$env:ELECTRON_CACHE = Join-Path $cacheRoot 'electron'
$env:ELECTRON_BUILDER_CACHE = Join-Path $cacheRoot 'electron-builder'
if (-not $env:ELECTRON_MIRROR) {
  $env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
}
$env:TEMP = Join-Path $cacheRoot 'temp'
$env:TMP = $env:TEMP

Write-Host "YueYu environment ready. Caches and data will stay under $workspace"
Write-Host 'Run npm install, npm run dev:app, npm test, or npm run build:portable in this PowerShell session.'
