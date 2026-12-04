param(
  [Parameter(Mandatory = $true)][string]$Url,
  [Parameter(Mandatory = $true)][string]$Sha256
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$uri = [Uri]$Url
if ($uri.Scheme -ne 'https' -or -not $uri.IsAbsoluteUri -or $Url -match '(?i)latest') {
  throw 'Provide an HTTPS URL for a fixed Windows platform-tools archive, not latest.'
}
if ($Sha256 -notmatch '^[a-fA-F0-9]{64}$') { throw 'Expected SHA256 must contain exactly 64 hexadecimal digits.' }
$root = Split-Path $PSScriptRoot -Parent
$temporary = Join-Path ([IO.Path]::GetTempPath()) ('amoo-adb-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temporary | Out-Null
try {
  $archive = Join-Path $temporary 'platform-tools.zip'
  Invoke-WebRequest -Uri $uri -OutFile $archive
  $actual = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
  if ($actual -ne $Sha256) { throw "Platform-tools SHA256 mismatch: expected $Sha256; got $actual" }
  # Validate the archive paths before extracting even a checksum-approved input.
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::OpenRead($archive)
  try {
    foreach ($entry in $zip.Entries) {
      $name = $entry.FullName.Replace('\', '/')
      if ($name -notmatch '^platform-tools/' -or $name -match '(^|/)\.\.(/|$)' -or $name -match ':') {
        throw "Unexpected archive path: $name"
      }
    }
  } finally { $zip.Dispose() }
  $extract = Join-Path $temporary 'extracted'
  Expand-Archive -LiteralPath $archive -DestinationPath $extract
  $source = Join-Path $extract 'platform-tools'
  & node (Join-Path $PSScriptRoot 'verify-adb.cjs') $source
  if ($LASTEXITCODE -ne 0) { throw 'Downloaded Windows ADB failed executable verification.' }
  $vendor = Join-Path $root 'vendor'
  New-Item -ItemType Directory -Force -Path $vendor | Out-Null
  $destination = Join-Path $vendor 'platform-tools'
  if (Test-Path -LiteralPath $destination) { Remove-Item -LiteralPath $destination -Recurse -Force }
  Copy-Item -LiteralPath $source -Destination $destination -Recurse
  @{ url = $Url; sha256 = $actual.ToLowerInvariant(); verifiedAt = [DateTime]::UtcNow.ToString('o') } |
    ConvertTo-Json | Set-Content -LiteralPath (Join-Path $destination 'AMOO_ARCHIVE_SOURCE.json') -Encoding utf8
  Write-Host "Verified fixed archive SHA256: $actual"
} finally {
  Remove-Item -LiteralPath $temporary -Recurse -Force
}
