$repoRoot = Split-Path -Parent $PSScriptRoot
$targets = @(
  (Join-Path $repoRoot "frontend\.office-web.pid"),
  (Join-Path $repoRoot "backend\.office-api.pid")
)
foreach ($pidFile in $targets) {
  if (-not (Test-Path $pidFile)) { continue }
  $processId = [int](Get-Content $pidFile -Raw).Trim()
  $process = Get-Process -Id $processId -ErrorAction SilentlyContinue
  if ($process) {
    Stop-Process -Id $processId -Force
    Write-Host "Stopped $($process.ProcessName) (PID $processId)."
  }
  Remove-Item -LiteralPath $pidFile -Force
}
