$ErrorActionPreference = 'Stop'

$entry = Join-Path $env:APPDATA 'npm/node_modules/@arabold/docs-mcp-server/dist/index.js'
$node = Join-Path $env:ProgramFiles 'nodejs/node.exe'
$log = Join-Path $env:LOCALAPPDATA 'DocsMcpServer/background'
New-Item -ItemType Directory -Path $log -Force | Out-Null

& $node $entry server --protocol http --host 127.0.0.1 --port 6280 --no-telemetry --no-logo `
    *> (Join-Path $log 'service.log')

if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
exit 1
