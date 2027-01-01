param([Parameter(Mandatory)][ValidateSet('Engine','Panel')][string]$Target,[switch]$Production,[switch]$AlarmReady,[switch]$MinuteFallback)
$ErrorActionPreference='Stop'
if ($MinuteFallback -and ($AlarmReady -or $Target -ne 'Engine')) { throw 'MinuteFallback richiede Engine senza AlarmReady.' }
$project=Join-Path $PSScriptRoot 'netlify-probe'
$stage=$null
if (!$Production) { throw 'Anteprime remote disabilitate. Eseguire i test locali.' }
$node=(Get-Command node.exe -ErrorAction Stop).Source
$cli=(Get-Command netlify.cmd -ErrorAction Stop).Source
$Target=if ($Target -eq 'Panel') {'Panel'} else {'Engine'}
$siteId=(Get-Content -LiteralPath (Join-Path $project 'targets.json') -Raw | ConvertFrom-Json).panelId
$entered=$false
try {
  # Run checks before the CLI can start a billable deployment.
  foreach($suite in @((Join-Path $PSScriptRoot '../wa-scheduler'),$project)) {
    Push-Location $suite
    try {
      if ($suite -ne $project) {
        & $node scripts/check.mjs
        if($LASTEXITCODE -ne 0){throw 'Anteprima o sintassi non valida.'}
      }
      $files=@(Get-ChildItem -LiteralPath 'test' -File | Where-Object { $_.Name -match '\.test\.m?js$' } | ForEach-Object { $_.FullName })
      if(!$files.Count){throw 'Test mancanti'}
      & $node --test --test-timeout=60000 @files
      if($LASTEXITCODE -ne 0){throw 'Test non superati. Pubblicazione annullata.'}
    } finally { Pop-Location }
  }
  $destination=Join-Path ([System.IO.Path]::GetTempPath()) ('ritmo-stage-'+[Guid]::NewGuid().ToString('N'))
  & $node (Join-Path $project 'stage-release.mjs') $destination
  if($LASTEXITCODE -ne 0){throw 'Preparazione temporanea non riuscita.'}
  $stage=$destination
  $project=Join-Path $stage 'deployment/netlify-probe'
  $config=Join-Path $project 'netlify.toml'
  $clockPath=Join-Path $project 'engine-functions/clock.mjs'
  $clock=[System.IO.File]::ReadAllText($clockPath)
  if($Target -eq 'Engine') {
    # AlarmReady remains accepted for existing scripts. Only an explicit
    # emergency override may replace the normal 30-minute schedule.
    $policy=Join-Path $project 'timing.mjs'
    $cron=& $node --input-type=module -e "import {pathToFileURL} from 'node:url'; console.log((await import(pathToFileURL(process.argv[1]))).safetyCron)" $policy
    if($LASTEXITCODE -ne 0 -or $cron -ne '*/30 * * * *' -or !$clock.Contains("schedule:'$cron'")){throw 'Configurazione timer inattesa'}
    if($MinuteFallback){
      [System.IO.File]::WriteAllText($clockPath,$clock.Replace("schedule:'$cron'","schedule:'* * * * *'"))
    }
    $siteId=(Get-Content -Raw (Join-Path $PSScriptRoot 'engine.json') | ConvertFrom-Json).id
    [System.IO.File]::WriteAllText($config,[System.IO.File]::ReadAllText((Join-Path $project 'netlify.engine.toml')))
  }
  & $node (Join-Path $project 'check-target.mjs') $Target $siteId
  if ($LASTEXITCODE -ne 0) { throw 'Configurazione incoerente' }
  Push-Location $project
  $entered=$true
  $arguments=@('deploy','--build','--skip-functions-cache','--context','production','--site',$siteId,'--json','--message',"Ritmo $Target authenticated scheduler")
  $arguments+='--prod'
  & $cli @arguments
  if($LASTEXITCODE -ne 0){throw "Deployment failed: $LASTEXITCODE"}
} finally {
  if ($entered) { Pop-Location }
  if ($stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
}
