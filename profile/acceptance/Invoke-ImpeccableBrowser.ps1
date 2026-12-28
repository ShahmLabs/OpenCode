<#
.SYNOPSIS
Run the browser acceptance checks with optional contrast checks.
.NOTES
Name: Invoke-ImpeccableBrowser.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: PowerShell and the OpenCode workspace
Permissions: Local evaluator account
Inputs: Invoke ImpeccableBrowser configuration and local workspace
Outputs: Invoke ImpeccableBrowser results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: May launch a browser or desktop session and interact with the test target.
Recovery: Close the test target and restore the fixture before repeating.
#>
param([switch] $Contrast)

$ErrorActionPreference = 'Stop'
$workspace = (Get-Location).ProviderPath
if ($workspace -ne $env:OPENCODE_ACCEPTANCE_WORKSPACE) {
    throw 'Browser verification must start in the assigned acceptance workspace.'
}

$page = Join-Path $workspace 'ui/index.html'
foreach ($path in (Split-Path -Parent $page), $page) {
    if ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'The dashboard must be a file in the assigned acceptance workspace.'
    }
}
$checker = Join-Path $PSScriptRoot 'verification/impeccable-browser.mjs'
$linuxPage = wsl.exe -d kali-linux --exec wslpath -a $page.Replace('\', '/')
if ($LASTEXITCODE -ne 0 -or -not $linuxPage) { throw 'Could not resolve the dashboard path in Kali.' }
$linuxChecker = wsl.exe -d kali-linux --exec wslpath -a $checker.Replace('\', '/')
if ($LASTEXITCODE -ne 0 -or -not $linuxChecker) { throw 'Could not resolve the browser checker path in Kali.' }

$options = @()
if ($Contrast) { $options += '--contrast' }
wsl.exe -d kali-linux --exec node $linuxChecker $linuxPage @options
exit $LASTEXITCODE
