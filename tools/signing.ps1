<#
  LUMAIR update signing (ECDSA P-256 + SHA-256, Windows CNG). The app only installs an update whose
  signature matches the public key built into it (UPDATE_PUBLIC_KEY in app/src-tauri/src/main.rs).

  .\tools\signing.ps1 -NewKey             create the private key (once). Prints the public key for main.rs.
  .\tools\signing.ps1 -Sign <file>        writes <file>.sig (base64 signature)
  .\tools\signing.ps1 -Verify <file>      checks <file>.sig against the key

  The private key lives in %USERPROFILE%\.lumair-keys\update-signing.key: never commit it, back it up offline.
  If it is lost, installed copies can no longer be updated in-app (users would reinstall from GitHub once).
#>
param([switch]$NewKey, [string]$Sign, [string]$Verify, [string]$KeyFile = "$env:USERPROFILE\.lumair-keys\update-signing.key")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Core
$fmtPriv = [System.Security.Cryptography.CngKeyBlobFormat]::EccPrivateBlob
$fmtPub = [System.Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob

function Get-Key {
    if (-not (Test-Path $KeyFile)) { throw "No signing key at $KeyFile. Create one with -NewKey." }
    [System.Security.Cryptography.CngKey]::Import([IO.File]::ReadAllBytes($KeyFile), $fmtPriv)
}
function New-Ecdsa($key) {
    $ec = New-Object System.Security.Cryptography.ECDsaCng $key
    $ec.HashAlgorithm = [System.Security.Cryptography.CngAlgorithm]::Sha256
    $ec
}

if ($NewKey) {
    if (Test-Path $KeyFile) { throw "A key already exists at $KeyFile. Replacing it would break in-app updates for installed copies." }
    $dir = Split-Path $KeyFile
    New-Item -ItemType Directory -Force $dir | Out-Null
    $p = New-Object System.Security.Cryptography.CngKeyCreationParameters
    $p.ExportPolicy = [System.Security.Cryptography.CngExportPolicies]::AllowPlaintextExport
    $key = [System.Security.Cryptography.CngKey]::Create([System.Security.Cryptography.CngAlgorithm]::ECDsaP256, $null, $p)
    [IO.File]::WriteAllBytes($KeyFile, $key.Export($fmtPriv))
    # Only the current user may read the key file.
    & icacls.exe $dir /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" | Out-Null
    $pub = $key.Export($fmtPub)
    Write-Host "Key created: $KeyFile"
    Write-Host "Public key (72-byte BCRYPT_ECCPUBLIC_BLOB) for main.rs:"
    Write-Host (($pub | ForEach-Object { '0x{0:X2}' -f $_ }) -join ', ')
}
if ($Sign) {
    $ec = New-Ecdsa (Get-Key)
    $sig = $ec.SignData([IO.File]::ReadAllBytes((Resolve-Path $Sign)))
    [IO.File]::WriteAllText("$Sign.sig", [Convert]::ToBase64String($sig))
    Write-Host "Signed: $Sign.sig"
}
if ($Verify) {
    $ec = New-Ecdsa (Get-Key)
    $ok = $ec.VerifyData([IO.File]::ReadAllBytes((Resolve-Path $Verify)), [Convert]::FromBase64String([IO.File]::ReadAllText("$Verify.sig").Trim()))
    if (-not $ok) { throw "Signature does NOT match: $Verify" }
    Write-Host "Signature OK: $Verify"
}
