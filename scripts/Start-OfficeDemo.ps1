$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$frontendDir = Join-Path $repoRoot "frontend"
$backendDir = Join-Path $repoRoot "backend"
$certDir = Join-Path $frontendDir "certs"
$pfxPath = Join-Path $certDir "office-lan.pfx"
$passwordPath = Join-Path $certDir "office-lan.pass"
$publicCertPath = Join-Path $certDir "office-lan.cer"

$defaultRoute = Get-NetRoute -DestinationPrefix "0.0.0.0/0" |
  Sort-Object RouteMetric, InterfaceMetric |
  Select-Object -First 1
if (-not $defaultRoute) { throw "No active Wi-Fi or Ethernet route was found." }
$lanIp = Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $defaultRoute.InterfaceIndex |
  Where-Object { $_.AddressState -eq "Preferred" -and $_.IPAddress -notmatch "^(127\.|169\.254\.)" } |
  Select-Object -ExpandProperty IPAddress -First 1
if (-not $lanIp) { throw "Could not find an office LAN IPv4 address." }

New-Item -ItemType Directory -Path $certDir -Force | Out-Null
$cert = Get-ChildItem Cert:\CurrentUser\My |
  Where-Object { $_.Subject -eq "CN=$lanIp" -and $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date).AddDays(14) } |
  Sort-Object NotBefore -Descending |
  Select-Object -First 1
if (-not $cert) {
  $cert = New-SelfSignedCertificate `
    -Type SSLServerAuthentication `
    -Subject "CN=$lanIp" `
    -TextExtension @("2.5.29.17={text}IPAddress=$lanIp") `
    -CertStoreLocation "Cert:\CurrentUser\My" `
    -KeyAlgorithm RSA `
    -KeyLength 2048 `
    -KeyExportPolicy Exportable `
    -NotAfter (Get-Date).AddYears(2)
}

if (-not (Test-Path $passwordPath)) {
  $passwordBytes = [byte[]]::new(32)
  $randomGenerator = New-Object System.Security.Cryptography.RNGCryptoServiceProvider
  $randomGenerator.GetBytes($passwordBytes)
  $randomGenerator.Dispose()
  [Convert]::ToBase64String($passwordBytes) | Set-Content -Path $passwordPath -NoNewline
}
$pfxPassword = ConvertTo-SecureString (Get-Content $passwordPath -Raw) -AsPlainText -Force
Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $pfxPassword -Force | Out-Null
Export-Certificate -Cert $cert -FilePath $publicCertPath -Force | Out-Null
$trustedCertificate = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 -ArgumentList $publicCertPath
$rootStore = New-Object System.Security.Cryptography.X509Certificates.X509Store -ArgumentList @("Root", "CurrentUser")
$rootStore.Open([System.Security.Cryptography.X509Certificates.OpenFlags]::ReadWrite)
if (-not ($rootStore.Certificates | Where-Object Thumbprint -eq $trustedCertificate.Thumbprint)) {
  $rootStore.Add($trustedCertificate)
}
$rootStore.Close()

$webPortOwner = Get-NetTCPConnection -State Listen -LocalPort 5173 -ErrorAction SilentlyContinue |
  Select-Object -First 1 -ExpandProperty OwningProcess
if ($webPortOwner) {
  $webProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $webPortOwner"
  if ($webProcess.CommandLine -notlike "*$frontendDir*" -or $webProcess.CommandLine -notlike "*vite*") {
    throw "Port 5173 is already used by another app (PID $webPortOwner). Stop that app and run this script again."
  }
  Stop-Process -Id $webPortOwner -Force
  Start-Sleep -Milliseconds 800
}

$apiPortOwner = Get-NetTCPConnection -State Listen -LocalPort 8000 -ErrorAction SilentlyContinue |
  Select-Object -First 1 -ExpandProperty OwningProcess
if (-not $apiPortOwner) {
  $pythonPath = Join-Path $backendDir ".venv\Scripts\python.exe"
  if (-not (Test-Path $pythonPath)) { $pythonPath = (Get-Command python.exe).Source }
  $apiLog = Join-Path $backendDir "office-api.log"
  $apiErrorLog = Join-Path $backendDir "office-api-error.log"
  $api = Start-Process -FilePath $pythonPath `
    -ArgumentList @("-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "8000") `
    -WorkingDirectory $backendDir -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput $apiLog -RedirectStandardError $apiErrorLog
  Set-Content -Path (Join-Path $backendDir ".office-api.pid") -Value $api.Id
}

$nodePath = (Get-Command node.exe).Source
$webLog = Join-Path $frontendDir "office-web.log"
$webErrorLog = Join-Path $frontendDir "office-web-error.log"
$vitePath = Join-Path $frontendDir "node_modules\vite\bin\vite.js"
$web = Start-Process -FilePath $nodePath `
  -ArgumentList @($vitePath, "--host", "0.0.0.0", "--strictPort") `
  -WorkingDirectory $frontendDir -WindowStyle Hidden -PassThru `
  -RedirectStandardOutput $webLog -RedirectStandardError $webErrorLog
Set-Content -Path (Join-Path $frontendDir ".office-web.pid") -Value $web.Id
Start-Sleep -Seconds 2

Write-Host ""
Write-Host "Smart Turf Umpire is available on the office Wi-Fi:"
Write-Host "  https://$($lanIp):5173/session"
Write-Host ""
Write-Host "Share this public certificate with each friend:"
Write-Host "  $publicCertPath"
Write-Host "They must install it for Current User under Trusted Root Certification Authorities, then reopen the HTTPS link."
Write-Host "The certificate is trusted automatically on this computer."
Write-Host ""
Write-Host "To stop the app, run scripts\Stop-OfficeDemo.ps1"
