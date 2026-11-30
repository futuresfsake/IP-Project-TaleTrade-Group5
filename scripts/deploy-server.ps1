# Uploads the API and dashboard to the DCISM server and (re)starts it with PM2.
#
#   .\scripts\deploy-server.ps1 -User your-username
#
# Secrets are not uploaded: do the one-time steps in server\DEPLOY.md first.
# You are asked for your password twice (upload, then restart).
param(
  [Parameter(Mandatory = $true)][string]$User,
  [string]$Server = 'ver.dcism.org',
  [int]$Port = 22072,
  # Kept outside the subdomain's web folder so code and settings cannot be downloaded.
  [string]$AppDir = 'taletrade-api'
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$archive = Join-Path ([System.IO.Path]::GetTempPath()) 'taletrade-api.tar.gz'

function Assert-Ok([string]$step) {
  if ($LASTEXITCODE -ne 0) { throw "$step failed (exit code $LASTEXITCODE)." }
}

Write-Host 'Packing server files...'
# Only these are needed to run; .env files and node_modules are never packed.
tar -czf $archive -C (Join-Path $repo 'server') src package.json package-lock.json ecosystem.config.js
Assert-Ok 'Packing'

Write-Host 'Uploading...'
scp -P $Port $archive "${User}@${Server}:taletrade-api.tar.gz"
Assert-Ok 'Upload'

Write-Host 'Installing and restarting...'
$remote = @(
  'set -e',
  "mkdir -p ~/$AppDir",
  "test -f ~/$AppDir/.env || { echo 'Missing ~/$AppDir/.env: see server/DEPLOY.md'; exit 1; }",
  # Replace the old source so deleted files do not linger.
  "rm -rf ~/$AppDir/src",
  "tar -xzf ~/taletrade-api.tar.gz -C ~/$AppDir",
  'rm ~/taletrade-api.tar.gz',
  "cd ~/$AppDir",
  'npm ci --omit=dev --no-audit --no-fund',
  'pm2 startOrReload ecosystem.config.js --update-env',
  'pm2 save',
  # Digits only, so Windows line endings in .env do not matter.
  'PORT=$(sed -n s/^PORT=//p .env | tr -dc 0-9)',
  'curl -fsS --retry 10 --retry-delay 1 --retry-connrefused http://localhost:$PORT/health',
  'echo',
  'echo Deployed.'
) -join '; '
ssh -p $Port "${User}@${Server}" $remote
Assert-Ok 'Remote setup'

Remove-Item $archive -Confirm:$false
