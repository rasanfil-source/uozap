param([Parameter(Mandatory)][ValidateSet('Engine','Panel')][string]$Target,[switch]$Production,[switch]$AlarmReady,[switch]$MinuteFallback)
$ErrorActionPreference='Stop'
if ($MinuteFallback -and ($AlarmReady -or $Target -ne 'Engine')) { throw 'MinuteFallback richiede Engine senza AlarmReady.' }
$project=Join-Path $PSScriptRoot 'netlify-probe'
$config=Join-Path $project 'netlify.toml'
$original=[System.IO.File]::ReadAllText($config)
$clockPath=Join-Path $project 'engine-functions/clock.mjs'
$clock=[System.IO.File]::ReadAllText($clockPath)
if (!$Production) { throw 'Anteprime remote disabilitate. Eseguire i test locali.' }
$node=(Get-Command node.exe -ErrorAction Stop).Source
$cli=(Get-Command netlify.cmd -ErrorAction Stop).Source
$Target=if ($Target -eq 'Panel') {'Panel'} else {'Engine'}
$siteId='0046ce11-e178-4ec1-9e7e-27b66da28b72'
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
      & $node --test --test-timeout=20000 @files
      if($LASTEXITCODE -ne 0){throw 'Test non superati. Pubblicazione annullata.'}
    } finally { Pop-Location }
  }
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
  # These are generated bundles only. Check absolute targets before deleting.
  $generatedRoot=[System.IO.Path]::GetFullPath((Join-Path $project '.netlify'))
  foreach($leaf in @('functions','functions-internal','netlify.toml')) {
    $generated=[System.IO.Path]::GetFullPath((Join-Path $generatedRoot $leaf))
    if(!$generated.StartsWith($generatedRoot+[System.IO.Path]::DirectorySeparatorChar)){throw 'Unsafe generated path'}
    if(Test-Path -LiteralPath $generated){Remove-Item -LiteralPath $generated -Recurse -Force}
  }
  Push-Location $project
  $entered=$true
  $arguments=@('deploy','--build','--skip-functions-cache','--context','production','--site',$siteId,'--json','--message',"Ritmo $Target authenticated scheduler")
  if($Production){$arguments+='--prod'}
  & $cli @arguments
  if($LASTEXITCODE -ne 0){throw "Deployment failed: $LASTEXITCODE"}
} finally {
  if ($Target -eq 'Engine' -and $MinuteFallback) { [System.IO.File]::WriteAllText($clockPath,$clock) }
  if ($entered) { Pop-Location }
  [System.IO.File]::WriteAllText($config,$original)
}
