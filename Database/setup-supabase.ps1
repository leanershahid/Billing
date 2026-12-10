# One-time setup: stores your Supabase connection in .NET user-secrets (outside the repo)
# and applies the schema + seed to your Supabase database.
# Run from D:\Billing:   .\Database\setup-supabase.ps1

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$api = Join-Path $root 'Backend\BillingApi'

Write-Host ''
Write-Host 'Paste your Supabase connection string (URI).' -ForegroundColor Cyan
Write-Host 'Supabase dashboard > Connect > Session pooler, e.g.'
Write-Host '  postgresql://postgres.abcd1234:[YOUR-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:5432/postgres'
Write-Host 'Replace [YOUR-PASSWORD] with your database password. Input is hidden.'
$secure = Read-Host 'Connection string' -AsSecureString
$uriText = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)).Trim()

try { $uri = [Uri]$uriText } catch { throw 'That does not look like a postgresql:// URI.' }
if ($uri.Scheme -notin 'postgres', 'postgresql') { throw 'The connection string must start with postgresql://' }
$userInfo = $uri.UserInfo.Split(':', 2)
if ($userInfo.Count -lt 2 -or $userInfo[1] -match '^\[?YOUR-PASSWORD\]?$') { throw 'The connection string has no password in it.' }
$user = [Uri]::UnescapeDataString($userInfo[0])
$pass = [Uri]::UnescapeDataString($userInfo[1])
$db = $uri.AbsolutePath.TrimStart('/'); if (-not $db) { $db = 'postgres' }
$port = if ($uri.Port -gt 0) { $uri.Port } else { 5432 }
$npgsql = "Host=$($uri.Host);Port=$port;Database=$db;Username=$user;Password=$pass;SSL Mode=Require;Trust Server Certificate=true"

Write-Host ''
$adminSecure = Read-Host 'Choose a password for the first admin login (admin@example.com)' -AsSecureString
$adminPass = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($adminSecure))
if ($adminPass.Length -lt 8) { throw 'Use at least 8 characters for the admin password.' }
$pinSecure = Read-Host 'Choose a 4-6 digit manager PIN for the admin' -AsSecureString
$pin = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($pinSecure))
if ($pin -notmatch '^\d{4,6}$') { throw 'The PIN must be 4-6 digits.' }

Push-Location $api
dotnet user-secrets set 'ConnectionStrings:Supabase' $npgsql | Out-Null
dotnet user-secrets set 'Seed:AdminPassword' $adminPass | Out-Null
dotnet user-secrets set 'Seed:AdminPin' $pin | Out-Null
Pop-Location
Write-Host 'Saved connection and admin login to .NET user-secrets.' -ForegroundColor Green

Write-Host ''
Write-Host 'Applying schema and seed data to Supabase...' -ForegroundColor Cyan
Push-Location (Join-Path $root 'Database')
$env:SUPABASE_DB_URL = $uriText
try { node apply-migrations.mjs } finally { Remove-Item Env:SUPABASE_DB_URL -ErrorAction SilentlyContinue; Pop-Location }
if ($LASTEXITCODE -ne 0) { throw 'Migration failed - see the message above.' }

Write-Host ''
Write-Host 'Supabase setup complete.' -ForegroundColor Green
