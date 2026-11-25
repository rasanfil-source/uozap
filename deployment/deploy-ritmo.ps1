param([ValidateSet('Engine','Panel')][string]$Target,[switch]$Production)
$ErrorActionPreference='Stop'
$project=Join-Path $PSScriptRoot 'netlify-probe'
$config=Join-Path $project 'netlify.toml'
$original=[System.IO.File]::ReadAllText($config)
$node='C:/Users/romolo/AppData/Local/npm-cache/_npx/52027bd8fc0022aa/node_modules/node/bin/node.exe'
$cli='C:/Users/romolo/AppData/Local/npm-cache/_npx/da5c1b6ea715e8b4/node_modules/netlify-cli/bin/run.js'
$siteId='0046ce11-e178-4ec1-9e7e-27b66da28b72'
try {
  if($Target -eq 'Engine') {
    $siteId=(Get-Content -Raw (Join-Path $PSScriptRoot 'engine.json') | ConvertFrom-Json).id
    [System.IO.File]::WriteAllText($config,[System.IO.File]::ReadAllText((Join-Path $project 'netlify.engine.toml')))
  }
  # These are generated bundles only. Check absolute targets before deleting.
  $generatedRoot=[System.IO.Path]::GetFullPath((Join-Path $project '.netlify'))
  foreach($leaf in @('functions','functions-internal','netlify.toml')) {
    $generated=[System.IO.Path]::GetFullPath((Join-Path $generatedRoot $leaf))
    if(!$generated.StartsWith($generatedRoot+[System.IO.Path]::DirectorySeparatorChar)){throw 'Unsafe generated path'}
    if(Test-Path -LiteralPath $generated){Remove-Item -LiteralPath $generated -Recurse -Force}
  }
  Push-Location $project
  $arguments=@($cli,'deploy','--build','--skip-functions-cache','--context','production','--site',$siteId,'--json','--message',"Ritmo $Target authenticated scheduler")
  if($Production){$arguments+='--prod'}
  & $node @arguments
  if($LASTEXITCODE -ne 0){throw "Deployment failed: $LASTEXITCODE"}
} finally {
  Pop-Location
  [System.IO.File]::WriteAllText($config,$original)
}
