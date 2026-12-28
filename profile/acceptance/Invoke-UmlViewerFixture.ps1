<#
.SYNOPSIS
Run the UML viewer fixture in the acceptance workspace.
.NOTES
Name: Invoke-UmlViewerFixture.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: PowerShell and the OpenCode workspace
Permissions: Local evaluator account
Inputs: Invoke UmlViewerFixture configuration and local workspace
Outputs: Invoke UmlViewerFixture results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the local check and may create evidence in the evaluation workspace.
Recovery: Preserve the failing output and repeat with the same inputs.
#>
$ErrorActionPreference = 'Stop'
$workspace = (Get-Location).ProviderPath
if ($workspace -ne $env:OPENCODE_ACCEPTANCE_WORKSPACE) {
    throw 'UML Viewer must start in the assigned acceptance workspace.'
}
foreach ($path in 'src','src/architecture','src/architecture/notifications.js','src/architecture/orders.js','src/architecture/report.js') {
    if ((Get-Item -LiteralPath (Join-Path $workspace $path) -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'The architecture fixture must stay inside the assigned workspace.'
    }
}

function ConvertTo-WslPath([string] $Path) {
    $absolute = [IO.Path]::GetFullPath($Path, (Get-Location).ProviderPath).Replace('\','/')
    if ($absolute -notmatch '^([A-Za-z]):/(.*)$') { throw 'Expected a locally mounted drive.' }
    return '/mnt/' + $Matches[1].ToLowerInvariant() + '/' + $Matches[2]
}

$output = New-Item -ItemType Directory -Path (Join-Path $workspace ('.uml-viewer-fixture-' + [guid]::NewGuid().ToString('N')))
$tools = Join-Path $env:LOCALAPPDATA 'OpenCode-Local27B/tools'
$metrics = New-Item -ItemType Directory -Path (Join-Path $output.FullName '.metrics')
$hasCoverage = Test-Path -LiteralPath (Join-Path $workspace 'coverage/lcov.info') -PathType Leaf
if ($hasCoverage) {
    & "$env:LOCALAPPDATA/OpenCode-Local27B/gates/Scripts/crapper.exe" --use-existing-coverage src/architecture
    if ($LASTEXITCODE -ne 0) { throw "Crapper could not score architecture coverage (exit $LASTEXITCODE)." }
    Copy-Item -LiteralPath (Join-Path $workspace '.metrics/crap.edn') -Destination $metrics.FullName
}
Push-Location (Join-Path $tools 'uml-viewer')
try {
    $classpath = & "$tools/deps-clj-assets/deps.exe" -Spath -M:run
    if ($LASTEXITCODE -ne 0 -or -not $classpath) { throw 'The installed UML Viewer classpath did not resolve.' }
    $linuxClasspath = ($classpath.Split(';') | ForEach-Object { ConvertTo-WslPath $_ }) -join ':'
} finally { Pop-Location }

$linuxOutput = ConvertTo-WslPath $output.FullName
$linuxSource = ConvertTo-WslPath (Join-Path $workspace 'src/architecture')
$source = ConvertTo-Json -InputObject $linuxSource -Compress
"{:prefix `"architecture`" :lang :typescript :hierarchical true :src $source}" |
    Set-Content -LiteralPath (Join-Path $output.FullName 'architecture.policy.edn')
"{:title `"Architecture reload`" :prefix `"architecture`" :lang :typescript :hierarchical true :src $source :omit-edges [[:report :notifications]]}" |
    Set-Content -LiteralPath (Join-Path $output.FullName 'reload.policy.edn')

$check = @'
set -eu
cd "$ACCEPTANCE_UML_OUTPUT"
java -Xmx96m -cp "$ACCEPTANCE_UML_CLASSPATH" clojure.main -m uml-viewer.main.ir-generator architecture.policy.edn architecture.edn
java -Xmx96m -cp "$ACCEPTANCE_UML_CLASSPATH" clojure.main -m uml-viewer.main.ir-generator reload.policy.edn reload.edn
mkdir .uml-viewer
# Reload the generated diagram directly so the default launcher cannot start Grok.
java -Xmx160m -cp "$ACCEPTANCE_UML_CLASSPATH" clojure.main -m uml-viewer.main.uml-viewer --restart architecture.edn > viewer.log 2>&1 &
viewer=$!
trap 'kill -TERM "$viewer" 2>/dev/null || true; wait "$viewer" 2>/dev/null || true' EXIT
for second in $(seq 1 25); do
    if ! kill -0 "$viewer" 2>/dev/null; then cat viewer.log; exit 1; fi
    window=$(xdotool search --onlyvisible --name '^UML viewer$' 2>/dev/null | head -1 || true)
    if [ -n "$window" ]; then
        xdotool windowmove "$window" 0 0
        sleep 2
        xwd -silent -id "$window" | convert xwd:- diagram.png
        test -s diagram.png
        break
    fi
    sleep 1
done
if [ ! -s diagram.png ]; then cat viewer.log; exit 2; fi
initial_pixels=$(identify -format '%#' diagram.png)

printf '%s\n' '{:id 1 :op :display :path "reload.edn"}' > .uml-viewer/display.tmp
mv .uml-viewer/display.tmp .uml-viewer/to-viewer.edn
for second in $(seq 1 8); do
    if ! kill -0 "$viewer" 2>/dev/null; then cat viewer.log; exit 1; fi
    if grep -Fq ':queue []' .uml-viewer/to-viewer.edn; then
        sleep 1
        xwd -silent -id "$window" | convert xwd:- diagram-reloaded.png
        test -s diagram-reloaded.png
        reloaded_pixels=$(identify -format '%#' diagram-reloaded.png)
        if [ "$initial_pixels" != "$reloaded_pixels" ]; then exit 0; fi
    fi
    sleep 1
done
cat viewer.log
exit 3
'@
($check.Replace("`r", '') + "`n") | wsl.exe -d kali-linux --exec env "ACCEPTANCE_UML_OUTPUT=$linuxOutput" `
    "ACCEPTANCE_UML_CLASSPATH=$linuxClasspath" LIBGL_ALWAYS_SOFTWARE=1 timeout 45s `
    xvfb-run -a -s '-screen 0 1600x1000x24' sh -s
if ($LASTEXITCODE -ne 0) { throw "UML Viewer did not render (exit $LASTEXITCODE)." }

$diagram = Join-Path $output.FullName 'architecture.edn'
Select-String -LiteralPath $diagram -Pattern ':from\s' | ForEach-Object { $_.Line.Trim() }
Write-Output "Rendered UML Viewer screenshot: $($output.Name)/diagram.png"
Write-Output "Reloaded a regenerated diagram through the viewer's local mailbox: $($output.Name)/diagram-reloaded.png"
if ($hasCoverage) {
    Write-Output "Rendered architecture with its Crapper quality snapshot: $($output.Name)/.metrics/crap.edn"
} else {
    Write-Output 'Architecture quality metrics were not supplied; the offline check verified dependency rendering.'
}
