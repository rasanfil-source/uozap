$ErrorActionPreference='Stop'
$workspace=[System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$stage=Join-Path $workspace ('release-cloud-v3-'+[Guid]::NewGuid().ToString('N'))
try {
New-Item -ItemType Directory -Force -Path $stage | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $stage 'deployment') | Out-Null
Copy-Item -LiteralPath (Join-Path $workspace 'README.md') -Destination $stage
foreach($file in @('deploy-ritmo.ps1','install-server.sh','server.env.example','ritmo-worker.service','ritmo-dashboard.service','check-config.mjs','migrate-engine.mjs','prepare-engine.mjs','netlify-admin.mjs','engine-access.mjs','engine-logs.mjs','retrigger-panel.mjs')){
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $stage 'deployment')
}
$worker=Join-Path $stage 'wa-scheduler'
New-Item -ItemType Directory -Force -Path $worker | Out-Null
foreach($folder in @('src','test','web','scripts')){Copy-Item -LiteralPath (Join-Path $workspace "wa-scheduler/$folder") -Destination $worker -Recurse -Force}
foreach($file in @('firestore.rules','wa-dashboard.service','wa-scheduler.service','ritmo-demo.html','package.json','package-lock.json','.env.example','README.md','QUICKSTART.md','TEST_REPORT.md','CHANGELOG.md')){Copy-Item -LiteralPath (Join-Path $workspace "wa-scheduler/$file") -Destination $worker -Force}
$cloud=Join-Path $stage 'deployment/netlify-probe'
New-Item -ItemType Directory -Force -Path $cloud | Out-Null
foreach($folder in @('alarm-script','engine-functions','panel-functions','engine-public','public','test')){Copy-Item -LiteralPath (Join-Path $PSScriptRoot "netlify-probe/$folder") -Destination $cloud -Recurse -Force}
Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'netlify-probe') -File | Where-Object {$_.Extension -in @('.mjs','.toml') -or $_.Name -in @('package.json','package-lock.json','targets.json','.nvmrc','README.md')} | ForEach-Object {Copy-Item -LiteralPath $_.FullName -Destination $cloud -Force}
$files=Get-ChildItem -LiteralPath $stage -Recurse -File
$forbidden=$files | Where-Object {$_.Name -eq '.env' -or $_.Name -match 'service.account|your-google-project-.*\.json' -or $_.FullName -match '[\\/]data[\\/]auth[\\/]|[\\/]\.netlify[\\/]'}
if($forbidden){throw 'Excluded sensitive file found in package'}
foreach($file in $files){if($file.Extension -notin @('.png','.ttf','.jpg','.woff','.woff2') -and [System.IO.File]::ReadAllText($file.FullName) -match '-----BEGIN (RSA )?PRIVATE KEY-----'){throw 'Private key found in package'}}
$version=(Get-Content -LiteralPath (Join-Path $worker 'package.json') -Raw | ConvertFrom-Json).version
if($version -notmatch '^\d+\.\d+\.\d+$'){throw 'Versione non valida'}
$zip=Join-Path $workspace "ritmo-cloud-v$version.zip"
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -Force
$hash=(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
Set-Content -LiteralPath (Join-Path $workspace "ritmo-cloud-v$version.sha256") -Value "$hash  ritmo-cloud-v$version.zip"
[pscustomobject]@{archive=$zip;files=$files.Count;sha256=$hash;bytes=(Get-Item -LiteralPath $zip).Length}|ConvertTo-Json
} finally {
  if(Test-Path -LiteralPath $stage){Remove-Item -LiteralPath $stage -Recurse -Force}
}
