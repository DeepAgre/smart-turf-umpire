param(
  [Parameter(Mandatory = $true)]
  [string]$CertificatePath
)

$ErrorActionPreference = "Stop"
$certificateFile = (Resolve-Path -LiteralPath $CertificatePath).Path
$certificate = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 -ArgumentList $certificateFile
Write-Host "Certificate for: $($certificate.Subject)"
$sha = [System.Security.Cryptography.SHA256]::Create()
$fingerprint = [BitConverter]::ToString($sha.ComputeHash($certificate.RawData)).Replace("-", "")
$sha.Dispose()
Write-Host "SHA-256: $fingerprint"
$confirmation = Read-Host "Only continue if your office host gave you this certificate. Install it as a trusted office server certificate? (y/N)"
if ($confirmation -notmatch "^(y|yes)$") { Write-Host "No changes made."; exit 0 }

$rootStore = New-Object System.Security.Cryptography.X509Certificates.X509Store -ArgumentList @("Root", "CurrentUser")
$rootStore.Open([System.Security.Cryptography.X509Certificates.OpenFlags]::ReadWrite)
if (-not ($rootStore.Certificates | Where-Object Thumbprint -eq $certificate.Thumbprint)) {
  $rootStore.Add($certificate)
}
$rootStore.Close()
Write-Host "Trusted for the current Windows user. Reopen the office HTTPS link in your browser."
