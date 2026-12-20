<#
.SYNOPSIS
Restore the evaluator fixture for a repeatable run.
.NOTES
Name: Restore-Fixture.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: PowerShell and the OpenCode workspace
Permissions: Local evaluator account
Inputs: Restore Fixture configuration and local workspace
Outputs: Restore Fixture results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Replaces the selected evaluation fixture.
Recovery: Recover any local work from the pre-restore copy.
#>
# Run from the evaluator account. Mount or transfer only the resulting workspace.
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string] $Destination,

    [string] $EvidenceRoot = (Join-Path $env:LOCALAPPDATA 'OpenCode-Acceptance/2026-12-08')
)

$ErrorActionPreference = 'Stop'
$evidencePath = (Resolve-Path -LiteralPath $EvidenceRoot).ProviderPath
$source = Join-Path $evidencePath 'original/workspace'
$manifest = @(Import-Csv -LiteralPath (Join-Path $evidencePath 'pristine-sha256.csv'))
$actual = @(Get-ChildItem -LiteralPath $source -File -Recurse -Force | ForEach-Object {
    [pscustomobject]@{
        file = [IO.Path]::GetRelativePath($source, $_.FullName)
        sha256 = (Get-FileHash -LiteralPath $_.FullName).Hash
    }
})

if ($manifest.Count -eq 0 -or $actual.Count -eq 0 -or
    (Compare-Object -ReferenceObject $manifest -DifferenceObject $actual -Property file, sha256)) {
    throw 'The pristine workspace differs from the evaluator manifest.'
}

$target = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destination)
if (Test-Path -LiteralPath $target) {
    throw 'Choose a new destination for the fixture copy.'
}

# Reject destinations within the evaluator archive, including via directory junctions.
$parent = Get-Item -LiteralPath (Split-Path -Parent $target)
if (-not $parent.PSIsContainer) { throw 'The destination needs an existing parent directory.' }
for ($directory = $parent; $null -ne $directory; $directory = $directory.Parent) {
    if ($directory.FullName -eq $evidencePath -or
        ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Use a destination outside the evaluator archive with no junctions in its path.'
    }
}

Copy-Item -LiteralPath $source -Destination $target -Recurse
Write-Output $target
