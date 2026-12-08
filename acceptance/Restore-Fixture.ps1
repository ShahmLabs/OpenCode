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
