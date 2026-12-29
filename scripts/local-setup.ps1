#Requires -Version 7
<#
  Lokal bazani bir marta tayyorlaydi: baza va foydalanuvchi, jadvallar, birinchi admin.
  Ulanish manzili .env dagi DATABASE_URL dan olinadi va faqat shu kompyuter (127.0.0.1) qabul qilinadi.
  Qayta ishga tushirish xavfsiz: mavjud ma'lumotga tegmaydi.

  pwsh -File scripts/local-setup.ps1
#>
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
Set-Location (Split-Path $PSScriptRoot -Parent)

function Assert-Ok([string] $What) { if ($LASTEXITCODE -ne 0) { throw "$What bajarilmadi (kod $LASTEXITCODE)" } }
function Read-Secret([string] $EnvName, [string] $Prompt) {
  $value = [Environment]::GetEnvironmentVariable($EnvName)
  if ($value) { return $value }
  return Read-Host $Prompt -MaskInput
}

$line = Get-Content .env | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
$dbUrl = if ($env:DATABASE_URL) { $env:DATABASE_URL } else { ($line -replace '^DATABASE_URL=', '').Trim('"', "'", ' ') }
$uri = [Uri] $dbUrl
if ($uri.Host -notin '127.0.0.1', 'localhost') { throw "DATABASE_URL lokal emas ($($uri.Host)). To'xtatildi." }
$user, $password = $uri.UserInfo.Split(':', 2)
$database = $uri.AbsolutePath.Trim('/')
foreach ($name in $user, $database, $password) { if ($name -notmatch '^[A-Za-z0-9_]+$') { throw 'DATABASE_URL dagi nom va parol faqat harf/raqam bo''lsin.' } }

$psql = (Get-Command psql -ErrorAction SilentlyContinue)?.Source
if (-not $psql) { $psql = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\psql.exe' | Select-Object -Last 1 -ExpandProperty FullName }
if (-not $psql) { throw 'PostgreSQL (psql) topilmadi.' }

Write-Host "== 1/3 Baza: $database ($($uri.Host):$($uri.Port))" -ForegroundColor Cyan
$previous = $env:PGPASSWORD
try {
  $env:PGPASSWORD = Read-Secret 'PGPASSWORD' "PostgreSQL 'postgres' foydalanuvchisi paroli"
  @"
SELECT 'CREATE ROLE $user LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$user') \gexec
ALTER ROLE $user PASSWORD '$password';
SELECT 'CREATE DATABASE $database OWNER $user' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '$database') \gexec
"@ | & $psql -h $uri.Host -p $uri.Port -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 -f -
  Assert-Ok 'Baza yaratish (parol noto''g''ri bo''lishi mumkin)'
} finally { $env:PGPASSWORD = $previous }

Write-Host '== 2/3 Jadvallar' -ForegroundColor Cyan
bunx prisma migrate deploy --schema=prisma/schema
Assert-Ok 'Migratsiya'

Write-Host '== 3/3 Birinchi admin' -ForegroundColor Cyan
$email = if ($env:ADMIN_EMAIL) { $env:ADMIN_EMAIL } else { Read-Host 'Admin email' }
$adminPassword = Read-Secret 'ADMIN_PASSWORD' 'Admin paroli (kamida 12 belgi)'
if ($adminPassword.Length -lt 12) { throw 'Parol kamida 12 belgi bo''lishi kerak. Skriptni qayta ishga tushiring.' }
$oldEmail, $oldPassword = $env:ADMIN_EMAIL, $env:ADMIN_PASSWORD
try {
  $env:ADMIN_EMAIL = $email; $env:ADMIN_PASSWORD = $adminPassword
  bun run create-admin
  Assert-Ok 'Admin yaratish'
} finally { $env:ADMIN_EMAIL = $oldEmail; $env:ADMIN_PASSWORD = $oldPassword }

Write-Host "`nTayyor. Endi: bun run local" -ForegroundColor Green
