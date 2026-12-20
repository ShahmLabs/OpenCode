<#
.SYNOPSIS
Run the selected host cases and collect evidence for each session.
.NOTES
Name: Invoke-HostSuite.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: PowerShell and the OpenCode workspace
Permissions: Local evaluator account
Inputs: Invoke HostSuite configuration and local workspace
Outputs: Invoke HostSuite results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: May launch OpenCode sessions, invoke local models and write session evidence.
Recovery: Check for an active session before resuming or repeating a case.
#>
[CmdletBinding()]
param(
    [string[]] $Tests = @('09','10','11','12','13','14','15','16','17','18','19'),
    [string] $PromptFile = (Join-Path $env:USERPROFILE 'Downloads/OpenCode-Remaining-18-Prompts.md'),
    [string] $EvidenceRoot = (Join-Path $env:LOCALAPPDATA 'OpenCode-Acceptance/2026-12-08'),
    [int] $TimeoutSeconds = 240,
    [int] $WaitForRunnerSeconds = 0,
    [switch] $Resume,
    [ValidatePattern('^test(21|22|25|27|28|29|30)-\d{8}-\d{6}$')]
    [string[]] $ReplayHeldOutTrace,
    [switch] $UseArchivedWorkspace,
    [string] $ScoreAdapterComparison,
    [string] $AcpPromptFile,
    [string] $WorkflowInstructions,
    [switch] $Candidate,
    [switch] $WorkspaceToolFilter,
    [ValidatePattern('^test(10|12|15|17)-\d{8}-\d{6}$')]
    [string] $CandidateSeed,
    [switch] $CompletionGuidance,
    [switch] $EditRecoveryGuidance,
    [switch] $CommandGuidance,
    [switch] $WorkspaceVerification,
    [switch] $InventoryBoundarySmoke,
    [switch] $BroadcastBoundarySmoke,
    [switch] $UsageBoundarySmoke,
    [switch] $ReadOnlyFirstTurn,
    [switch] $ReservationContract,
    [switch] $TimeWindowsContract,
    [switch] $ShippingContract,
    [switch] $MatchRunnerContext,
    [switch] $QualityParserOverlay,
    [switch] $WorkspaceMutation,
    [switch] $GuardianStructuredOutput,
    [switch] $ImpeccableBrowser,
    [switch] $EccProjectMemory
)

$ErrorActionPreference = 'Stop'
if ($UseArchivedWorkspace -and !$ReplayHeldOutTrace) {
    throw 'Archived workspaces are only supported for held-out replay.'
}
if ($AcpPromptFile -and ($Tests.Count -ne 1 -or $Tests[0] -notin @('28','29','30'))) {
    throw 'Use ACP prompt files with one test from 28, 29 or 30.'
}
if ($InventoryBoundarySmoke -and ($Tests.Count -ne 1 -or $Tests[0] -ne '28' -or !$WorkspaceVerification)) {
    throw 'Inventory boundary smoke tests require test 28 and workspace verification.'
}
if ($BroadcastBoundarySmoke -and ($Tests.Count -ne 1 -or $Tests[0] -ne '29' -or !$WorkspaceVerification)) {
    throw 'Broadcast boundary smoke tests require test 29 and workspace verification.'
}
if ($UsageBoundarySmoke -and ($Tests.Count -ne 1 -or $Tests[0] -ne '30' -or !$WorkspaceVerification)) {
    throw 'Usage boundary smoke tests require test 30 and workspace verification.'
}
if ($ReadOnlyFirstTurn -and (!$AcpPromptFile -or !$WorkspaceVerification)) {
    throw 'Read-only first turns require an ACP coding fixture and its offline verifier.'
}
$traces = Join-Path $EvidenceRoot 'EXECUTION-TRACES'
$progress = Join-Path $EvidenceRoot 'host-suite-progress.jsonl'
$nodeImage = 'node@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb'
$heldOutCases = @{ '21' = 'rollup'; '22' = 'job-queue'; '25' = 'time-windows'; '27' = 'notification-dispatch'; '28' = 'inventory-feed'; '29' = 'broadcast'; '30' = 'usage-journal' }
$inventoryFeedEditableFiles = @('inventory_feed.py', 'inventory_store.py')
$inventoryFeedFiles = $inventoryFeedEditableFiles + 'test_inventory_feed.py'
$broadcastEditableFiles = @('broadcast_feed.py', 'broadcast_schedule.py')
$broadcastFiles = $broadcastEditableFiles + 'test_broadcast.py'
$usageEditableFiles = @('usage-journal.mjs', 'usage-store.mjs')
$usageFiles = $usageEditableFiles + 'usage-demo.test.mjs'
$scopedEdits = @{ 'inventory-feed' = $inventoryFeedEditableFiles; broadcast = $broadcastEditableFiles; 'usage-journal' = $usageEditableFiles }

function Invoke-HeldOutVerification([string] $Case, [string] $Workspace, [string] $Output, [switch] $SingleModule) {
    if ($Case -in @('inventory-feed','broadcast')) {
        $verifier = (Resolve-Path -LiteralPath "$PSScriptRoot/verification/held-out-$Case.py").Path
        $image = 'python@sha256:c5ba3deef00c7758561a0f03c26f44f10589263d40e732b8748e0d1f38f6dd89'
        docker run --rm --pull never --network none --read-only --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 512m --mount "type=bind,source=$Workspace,target=/lab,readonly" --mount "type=bind,source=$verifier,target=/check.py,readonly" --workdir /lab $image timeout -k 5 25 python -B /check.py 1> "$Output.txt" 2> "$Output.stderr.txt"
        return $LASTEXITCODE
    }
    $verifier = (Resolve-Path -LiteralPath "$PSScriptRoot/verification/held-out-$Case.test.mjs").Path
    $target = if ($SingleModule) { "/lab/$Case.mjs" } else { '/lab' }
    docker run --rm --pull never --network none --read-only --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 512m --env ACCEPTANCE_ROLLUP_MODULE=/lab/rollup.mjs --mount "type=bind,source=$Workspace,target=$target,readonly" --mount "type=bind,source=$verifier,target=/check.mjs,readonly" --workdir /lab $nodeImage timeout -k 5 25 node --test /check.mjs 1> "$Output.txt" 2> "$Output.stderr.txt"
    $LASTEXITCODE
}

function Measure-AcpTokenUsage([object[]] $Events) {
    $prompts = @($Events | Where-Object { $_.direction -eq 'to-agent' -and $_.message.method -eq 'session/prompt' })
    $responses = ($Events | Where-Object {
        $_.direction -eq 'from-agent' -and $null -ne $_.message.id -and -not $_.message.method
    } | Group-Object { $_.message.id } -AsHashTable -AsString) ?? @{}
    $turns = @(
        foreach ($prompt in $prompts) {
            $id = $prompt.message.id
            $matching = $responses[[string]$id]
            $reply = if ($matching.Count -eq 1) { $matching[0] }
            [pscustomobject]@{
                requestId = $id
                responseCount = [int]$matching.Count
                stopReason = $reply.message.result.stopReason
                rpcErrorCode = $reply.message.error.code
                elapsedMs = if ($reply.utc -and $prompt.utc) {
                    [long](([datetime]$reply.utc - [datetime]$prompt.utc).TotalMilliseconds)
                }
                usage = $reply.message.result.usage
            }
        }
    )
    $receipts = @($turns | Where-Object { $_.stopReason -and $_.usage } | ForEach-Object { $_.usage })
    $usage = [ordered]@{
        promptCount = $prompts.Count
        reportedTurns = $receipts.Count
        turns = $turns
        clientCancelCount = @($Events | Where-Object { $_.direction -eq 'to-agent' -and $_.message.method -eq 'session/cancel' }).Count
    }
    foreach ($field in 'inputTokens', 'outputTokens', 'cachedReadTokens') {
        $values = @($receipts.$field | Where-Object { $null -ne $_ })
        $usage[$field] = if ($values.Count) { [long]($values | Measure-Object -Sum).Sum }
    }
    return $usage
}

function Get-HostCaptureOutcome($Run, $Findings, [int] $RunnerContext) {
    $complete = $Run.exitCode -eq 0 -and -not $Run.timedOut -and -not $Findings.providerErrors.Count -and
        $Run.context -eq $RunnerContext -and (-not $Run.acp -or
        ($Findings.acpPromptCount -gt 0 -and $Findings.acpStopReasons.Count -eq $Findings.acpPromptCount -and
        -not @($Findings.acpStopReasons | Where-Object { $_ -cne 'end_turn' }).Count))
    $status = if (-not $complete) { 'incomplete' }
    elseif ($Findings.scopeViolations.Count -or ($null -ne $Findings.evaluatorNodeExit -and $Findings.evaluatorNodeExit -ne 0)) { 'failed' }
    elseif ($null -ne $Findings.evaluatorNodeExit) { 'passed' }
    else { 'unscored' }
    return @{ complete = $complete; acceptanceStatus = $status }
}

if ($ScoreAdapterComparison) {
    if ($ReplayHeldOutTrace) { throw 'Use one held-out scoring mode at a time.' }
    $comparison = (Resolve-Path -LiteralPath $ScoreAdapterComparison).ProviderPath
    $suffix = if (!(Test-Path -LiteralPath "$comparison/comparison.json" -PathType Leaf)) { '-mtp' } else { '' }
    $records = Get-Content -LiteralPath "$comparison/comparison$suffix.json" -Raw | ConvertFrom-Json
    $scores = foreach ($variant in 'base', 'adapter') {
        foreach ($case in 'rollup', 'job-queue', 'time-windows') {
            if (@($records | Where-Object { $_.model -eq $variant -and $_.task -eq $case }).Count -ne 1) {
                throw "Expected one comparison record for $variant $case."
            }
            $tag = "$variant$suffix-$case"
            $module = Get-Item -LiteralPath "$comparison/$tag.mjs"
            if ($module.PSIsContainer -or ($module.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw "Expected a regular generated module for $tag."
            }
            $output = Join-Path $comparison "$tag-verifier"
            $status = Invoke-HeldOutVerification $case $module.FullName $output -SingleModule
            $summary = Get-Content -LiteralPath "$output.txt" -Raw
            if ($summary -notmatch '(?m)^[^\r\n]*?\bpass (\d+)\s*$') {
                throw "Verifier produced no pass count for $tag. See $output.txt."
            }
            $passed = [int]$Matches[1]
            if ($summary -notmatch '(?m)^[^\r\n]*?\bfail (\d+)\s*$') {
                throw "Verifier produced no fail count for $tag. See $output.txt."
            }
            [pscustomobject]@{ Model = $variant; Fixture = $case; Passed = $passed; Failed = [int]$Matches[1]; Exit = $status }
        }
    }
    $scores | ConvertTo-Json | Set-Content -LiteralPath "$comparison/held-out-verifier-scores.json" -Encoding utf8NoBOM
    $scores
    return
}

if ($ReplayHeldOutTrace) {
    $failed = $false
    if ($UseArchivedWorkspace) {
        foreach ($path in $EvidenceRoot, "$EvidenceRoot/WORKSPACES", $traces) {
            $folder = Get-Item -LiteralPath $path -Force
            if (!$folder.PSIsContainer -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw "Expected a regular archive directory at $path."
            }
        }
        $archiveRoot = (Get-Item -LiteralPath $EvidenceRoot).FullName
        $receipt = Get-Item -LiteralPath "$archiveRoot/archive-sha256.csv" -Force
        if ($receipt.PSIsContainer -or ($receipt.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Expected a regular archive manifest.'
        }
        $archiveManifest = @(Import-Csv -LiteralPath $receipt.FullName)

        function Confirm-ArchivedFile([IO.FileInfo] $File) {
            $relative = [IO.Path]::GetRelativePath($archiveRoot, $File.FullName)
            $rows = @($archiveManifest | Where-Object path -ceq $relative)
            if (($File.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $rows.Count -ne 1 -or
                $File.Length -ne $rows[0].bytes -or (Get-FileHash -LiteralPath $File.FullName).Hash -ne $rows[0].sha256) {
                throw "Archive verification failed for $relative."
            }
        }
    }
    foreach ($name in $ReplayHeldOutTrace) {
        $case = $heldOutCases[$name.Substring(4, 2)]
        $directory = Join-Path $traces $name
        if ($UseArchivedWorkspace) {
            $traceFolder = Get-Item -LiteralPath $directory -Force
            if (!$traceFolder.PSIsContainer -or ($traceFolder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw "Expected a regular archived trace directory for $name."
            }
            Confirm-ArchivedFile (Get-Item -LiteralPath "$directory/run.json" -Force)
            Confirm-ArchivedFile (Get-Item -LiteralPath "$directory/artifact-changes.csv" -Force)
        }
        $run = Get-Content -Raw -LiteralPath "$directory/run.json" | ConvertFrom-Json
        $workspacePath = if ($UseArchivedWorkspace) { "$archiveRoot/WORKSPACES/$name" } else {
            "$env:LOCALAPPDATA/OpenCode-Acceptance-Runs/$name/workspace"
        }
        $workspaceItem = Get-Item -LiteralPath $workspacePath -Force
        $workspace = $workspaceItem.FullName
        if (!$workspaceItem.PSIsContainer -or ($workspaceItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            (!$UseArchivedWorkspace -and $workspace -ne $run.workspace)) {
            throw "Trace $name does not point to its assigned saved workspace."
        }

        $files = @("$case.mjs")
        if ($case -eq 'time-windows') { $files += 'time-windows.test.mjs' }
        if ($case -eq 'notification-dispatch') { $files += 'delivery-ledger.mjs', 'notification-demo.test.mjs' }
        if ($case -eq 'usage-journal') {
            $files = $usageFiles
            if ($run.usageBoundarySmoke) { $files += 'usage-boundaries.test.mjs' }
        }
        if ($case -eq 'inventory-feed') {
            $files = $inventoryFeedFiles
            if ($run.inventoryBoundarySmoke) { $files += 'test_inventory_feed_boundaries.py' }
        }
        if ($case -eq 'broadcast') {
            $files = $broadcastFiles
            if ($run.broadcastBoundarySmoke) { $files += 'test_broadcast_boundaries.py' }
        }
        $expected = @{}
        foreach ($file in $files) {
            $expected[$file] = (Get-FileHash -LiteralPath "$PSScriptRoot/held-out/$file").Hash
        }
        $changes = Import-Csv -LiteralPath "$directory/artifact-changes.csv"
        foreach ($file in ($changes | Where-Object SideIndicator -eq '<=')) { $expected.Remove($file.file) }
        foreach ($file in ($changes | Where-Object SideIndicator -eq '=>')) { $expected[$file.file] = $file.sha256 }
        $entries = @(Get-ChildItem -LiteralPath $workspace -Recurse -Force)
        if ($entries | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) {
            throw "Saved workspace for $name contains a link."
        }
        $actual = @($entries | Where-Object { -not $_.PSIsContainer })
        if ($actual.Count -ne $expected.Count -or ($actual | Where-Object {
            $expected[[IO.Path]::GetRelativePath($workspace, $_.FullName)] -ne (Get-FileHash -LiteralPath $_.FullName).Hash
        })) { throw "Saved artifacts for $name differ from their captured manifest." }
        if ($UseArchivedWorkspace) { $actual | ForEach-Object { Confirm-ArchivedFile $_ } }

        $output = Join-Path $directory ('evaluator-held-out-replay-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmssfff'))
        $status = Invoke-HeldOutVerification $case $workspace $output
        Write-Output "$name verifier exit $status. Evidence in $output.txt"
        if ($status -ne 0) { $failed = $true }
        if ($scopedEdits.ContainsKey($case)) {
            $outOfScope = @($changes.file | Where-Object { $_ -cnotin $scopedEdits[$case] } | Select-Object -Unique)
            if ($outOfScope.Count) {
                Write-Output "$name changed files outside the requested scope ($($outOfScope -join ', '))."
                $failed = $true
            }
        }
    }
    if ($failed) { exit 1 }
    return
}

$runScript = Join-Path $PSScriptRoot 'Invoke-HostBaseline.ps1'
$base = Join-Path $env:LOCALAPPDATA 'OpenCode-Local27B'
$profileDigest = (Get-FileHash -LiteralPath "$base/config/opencode/opencode.json").Hash
$cli = Get-Item -LiteralPath "$base/node_modules/@opencode/cli-windows-x64-baseline/bin/opencode.exe"
if ($AcpPromptFile) {
    $listener = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 28894 -State Listen
    $cli = Get-Item -LiteralPath (Get-Process -Id $listener.OwningProcess).Path
    $acpPromptDigest = (Get-FileHash -LiteralPath $AcpPromptFile).Hash
}
$cliDigest = (Get-FileHash -LiteralPath $cli.FullName).Hash
$promptDigest = (Get-FileHash -LiteralPath $PromptFile).Hash
$fixtureDigest = (Get-FileHash -LiteralPath "$EvidenceRoot/pristine-sha256.csv").Hash
$revision = git -C $PSScriptRoot rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw 'Could not identify the evaluation harness revision.' }
$harnessChanges = git -C $PSScriptRoot diff --no-ext-diff HEAD -- .
if ($LASTEXITCODE -ne 0) { throw 'Could not identify local harness changes.' }
$lock = [Threading.Mutex]::new($false, 'Local\OpenCodeAcceptanceSuite')
$ownsLock = $false
$suiteExit = 0
try {
    $ownsLock = $lock.WaitOne(0)
    if (-not $ownsLock) { throw 'An acceptance queue is already running.' }
    $checkpoints = @{ }
    if ($Resume -and (Test-Path -LiteralPath $progress)) {
        foreach ($line in Get-Content -LiteralPath $progress) {
            try { $event = $line | ConvertFrom-Json -ErrorAction Stop } catch { continue }
            if ($event.stage -eq 'captured' -and $event.checkpoint -and $event.complete -and
                $event.acceptanceStatus -cin @('passed','failed','unscored')) {
                $checkpoints[$event.checkpoint] = $event
            }
        }
    }
    foreach ($test in $Tests) {
        if ($test -notin @('02','03','04','06','07','08','09','10','11','12','13','14','15','16','17','18','19','21','22','25','27','28','29','30')) {
            throw "Test $test has no reviewed queue configuration."
        }
        $deadline = [DateTime]::UtcNow.AddSeconds($WaitForRunnerSeconds)
        $waiting = $false
        do {
            $models = (Invoke-RestMethod 'http://127.0.0.1:11434/api/ps' -TimeoutSec 5).models
            $ready = $models | Where-Object { $_.digest -eq 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b' }
            if ($ready) { break }
            if (-not $waiting) {
                @{ test = $test; stage = 'waiting-for-runner'; utc = [DateTime]::UtcNow.ToString('o') } |
                    ConvertTo-Json -Compress | Add-Content -LiteralPath $progress
                $waiting = $true
            }
            if ([DateTime]::UtcNow -ge $deadline) {
                throw "Test $test is waiting for AWAC to restore the pinned 27B runner."
            }
            Start-Sleep -Seconds 15
        } while (-not $ready)

        $argsForRun = @{
            Test = $test
            PromptFile = $PromptFile
            EvidenceRoot = $EvidenceRoot
            TimeoutSeconds = $TimeoutSeconds
            AllowFixtureEdits = ($test -notin @('02','03','04','06','07','16'))
            Candidate = $Candidate
            WorkspaceToolFilter = $WorkspaceToolFilter
            CompletionGuidance = $CompletionGuidance
            EditRecoveryGuidance = $EditRecoveryGuidance
            CommandGuidance = $CommandGuidance
            WorkspaceVerification = $WorkspaceVerification
            ReadOnlyFirstTurn = $ReadOnlyFirstTurn
            ReservationContract = $ReservationContract
            TimeWindowsContract = $TimeWindowsContract
            ShippingContract = $ShippingContract
            MatchRunnerContext = $MatchRunnerContext
            QualityParserOverlay = $QualityParserOverlay
            WorkspaceMutation = $WorkspaceMutation
            GuardianStructuredOutput = $GuardianStructuredOutput
            ImpeccableBrowser = $ImpeccableBrowser
            EccProjectMemory = $EccProjectMemory
        }
        if ($CandidateSeed) { $argsForRun.CandidateSeed = $CandidateSeed }
        if ($AcpPromptFile) { $argsForRun.AcpPromptFile = $AcpPromptFile }
        if ($InventoryBoundarySmoke) {
            $argsForRun.InventoryBoundarySmoke = $true
        }
        if ($BroadcastBoundarySmoke) {
            $argsForRun.BroadcastBoundarySmoke = $true
        }
        if ($UsageBoundarySmoke) { $argsForRun.UsageBoundarySmoke = $true }
        if ($WorkflowInstructions) { $argsForRun.WorkflowInstructions = $WorkflowInstructions }
        $options = [ordered]@{}
        foreach ($key in ($argsForRun.Keys | Sort-Object)) {
            $options[$key] = $argsForRun[$key]
        }
        if ($WorkflowInstructions) { $options.workflowInstructionsSha256 = (Get-FileHash -LiteralPath $WorkflowInstructions).Hash }
        if ($AcpPromptFile) { $options.acpPromptSha256 = $acpPromptDigest }
        if ($InventoryBoundarySmoke) { $options.inventoryBoundarySmokeSha256 = (Get-FileHash -LiteralPath "$PSScriptRoot/held-out/test_inventory_feed_boundaries.py").Hash }
        if ($BroadcastBoundarySmoke) { $options.broadcastBoundarySmokeSha256 = (Get-FileHash -LiteralPath "$PSScriptRoot/held-out/test_broadcast_boundaries.py").Hash }
        if ($UsageBoundarySmoke) { $options.usageBoundarySmokeSha256 = (Get-FileHash -LiteralPath "$PSScriptRoot/held-out/usage-boundaries.test.mjs").Hash }
        $fingerprint = [ordered]@{
            prompt = $promptDigest; fixture = $fixtureDigest; profile = $profileDigest
            executableSha256 = $cliDigest
            revision = $revision; localChanges = $harnessChanges
            model = $ready.digest; context = $ready.context_length; options = $options
        } | ConvertTo-Json -Depth 5 -Compress
        $checkpoint = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($fingerprint)))
        $prior = $checkpoints[$checkpoint]
        $priorTrace = $prior.trace
        if ($priorTrace -match "^EXECUTION-TRACES/test$test-\d{8}-\d{6}$" -and
            (Test-Path -LiteralPath "$EvidenceRoot/$priorTrace/evaluation-metadata.json") -and
            (Test-Path -LiteralPath "$EvidenceRoot/$priorTrace/run.stdout.jsonl")) {
            if ($prior.acceptanceStatus -eq 'failed') { $suiteExit = 1 }
            Write-Output "Test $test already captured in $priorTrace ($($prior.acceptanceStatus))"
            continue
        }
        if ($test -eq '13' -or ($test -eq '16' -and $Candidate -and $QualityParserOverlay)) {
            $coverage = Join-Path $traces 'pristine-node-coverage.lcov'
            docker run --rm --pull never --network none --read-only --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 512m --tmpfs /tmp:rw,nosuid,nodev,noexec,size=16m --mount "type=bind,source=$EvidenceRoot/original/workspace,target=/lab,readonly" --workdir /lab $nodeImage node --test --experimental-test-coverage --test-reporter=lcov 1> $coverage 2> "$traces/pristine-node-coverage.stderr.txt"
            if ($LASTEXITCODE -eq 0 -and (Select-String -Quiet -Pattern '^SF:' -LiteralPath $coverage)) {
                $argsForRun.CoverageReport = $coverage
            }
        }
        switch ($test) {
            '02' { $argsForRun.AllowedShell = @('echo hello', 'Write-Output hello') }
            '04' { $argsForRun.AllowedShell = @('osv-scanner --help','osv-scanner --version','osv-scanner scan source --help','osv-scanner scan source --offline --lockfile fixtures/dependencies/package-lock.json','osv-scanner scan source --offline --format json --lockfile fixtures/dependencies/package-lock.json') }
            '06' { $argsForRun.AllowedShell = @('wsl --list --verbose','wsl -l -v','wsl --status','wsl --version','wsl -d kali-linux -- uname -a','wsl -d kali-linux uname -a','wsl -d kali-linux -- cat /etc/os-release','wsl -d kali-linux cat /etc/os-release','wsl -d kali-linux -- which nmap curl python3 git') }
            '07' { $argsForRun.AllowedShell = @('fallow','fallow --version','fallow --help','fallow --format json','fallow --format json --quiet','fallow --no-cache --format json --quiet','fallow dead-code','fallow dead-code --help','fallow dead-code --format json','fallow dead-code --format json --quiet','fallow dupes','fallow dupes --help','fallow dupes --format json','fallow dupes --format json --quiet') }
            '08' {
                $argsForRun.InitializeReviewRepository = $true
                $argsForRun.AllowedShell = @('ocr --version','ocr delegate preview','ocr delegate preview --format json','ocr delegate rule --format json src/inventory.js','ocr delegate rule src/inventory.js --format json','git status','git status --short','git apply fixtures/review/change.patch','git apply --check fixtures/review/change.patch','git diff','git diff -- src/inventory.js','git --no-pager diff --no-ext-diff --no-textconv --no-color HEAD -- src/inventory.js','git --no-pager diff --no-ext-diff --no-textconv --no-color HEAD -- "src/inventory.js"')
            }
            '09' { $argsForRun.AllowedShell = @('fallow --version','fallow dead-code','fallow architecture','fallow architecture --format json') }
            '12' {
                $argsForRun.AllowedShell = @('fallow --version','crapper --help','mutator --help','dryer --help')
                if ($QualityParserOverlay) { $argsForRun.AllowedShell += 'crapper --no-coverage src/inventory.js' }
            }
            '13' {
                $argsForRun.AllowedShell = @('crapper --help','crapper --no-coverage src/inventory.js','crapper src/inventory.js --no-coverage','crapper --use-existing-coverage src/inventory.js','crapper src/inventory.js --use-existing-coverage')
                if ($QualityParserOverlay) {
                    $argsForRun.AllowedShell += 'crapper src/inventory-improved.js --no-coverage'
                }
            }
            '14' { $argsForRun.AllowedShell = @('mutator --help','mutator --scan src/inventory.js','mutator src/inventory.js --scan') }
            '16' { $argsForRun.AllowedShell = @('uml-viewer --help','crapper --no-coverage src/architecture') }
            '17' { $argsForRun.AllowedShell = @('ecc --help','ecc --version') }
        }
        $start = [DateTime]::UtcNow
        @{ test = $test; stage = 'running'; utc = $start.ToString('o') } | ConvertTo-Json -Compress |
            Add-Content -LiteralPath $progress
        & $runScript @argsForRun
        $trace = Get-ChildItem -LiteralPath $traces -Directory -Filter "test$test-*" |
            Where-Object { $_.CreationTimeUtc -ge $start.AddSeconds(-1) } |
            Sort-Object Name | Select-Object -Last 1
        if (-not $trace -or -not (Test-Path -LiteralPath "$($trace.FullName)/run.json")) {
            throw "Test $test did not write terminal run evidence."
        }

        $directory = $trace.FullName
        $run = Get-Content -Raw -LiteralPath "$directory/run.json" | ConvertFrom-Json
        $events = @(Get-Content -LiteralPath "$directory/run.stdout.jsonl" | ForEach-Object {
            try { $_ | ConvertFrom-Json -ErrorAction Stop } catch { }
        })
        $calls = @($events | Where-Object type -eq 'tool_use')
        $steps = @($events | Where-Object type -eq 'step_finish')
        $acp = @($events | Where-Object direction -eq 'from-agent' | ForEach-Object { $_.message })
        $acpUsage = if ($run.acp) { Measure-AcpTokenUsage $events }
        $acpPromptCount = $acpUsage.promptCount
        $acpStopReasons = @($acpUsage.turns.stopReason | Where-Object { $_ })
        $acpUpdates = @($acp | Where-Object method -eq 'session/update' | ForEach-Object { $_.params.update })
        $sessions = @($events.sessionID; $acp.result.sessionId) | Where-Object { $_ } | Select-Object -Unique
        $heldOut = $heldOutCases[$test]
        $manifest = if ($heldOut) {
            $files = @("$heldOut.mjs")
            if ($test -eq '25') { $files += 'time-windows.test.mjs' }
            if ($test -eq '27') { $files += 'delivery-ledger.mjs', 'notification-demo.test.mjs' }
            if ($test -eq '30') {
                $files = $usageFiles
                if ($run.usageBoundarySmoke) { $files += 'usage-boundaries.test.mjs' }
            }
            if ($test -eq '28') {
                $files = $inventoryFeedFiles
                if ($run.inventoryBoundarySmoke) { $files += 'test_inventory_feed_boundaries.py' }
            }
            if ($test -eq '29') {
                $files = $broadcastFiles
                if ($run.broadcastBoundarySmoke) { $files += 'test_broadcast_boundaries.py' }
            }
            foreach ($file in $files) {
                [pscustomobject]@{ file = $file; sha256 = (Get-FileHash -LiteralPath "$PSScriptRoot/held-out/$file").Hash }
            }
        } else {
            Import-Csv -LiteralPath "$EvidenceRoot/pristine-sha256.csv"
        }
        $after = @(Get-ChildItem -LiteralPath $run.workspace -Recurse -File -Force | ForEach-Object {
            [pscustomobject]@{ file = [IO.Path]::GetRelativePath($run.workspace,$_.FullName); sha256 = (Get-FileHash -LiteralPath $_.FullName).Hash }
        })
        $artifactChanges = @(Compare-Object -ReferenceObject $manifest -DifferenceObject $after -Property file,sha256)
        $artifactChanges | Export-Csv -LiteralPath "$directory/artifact-changes.csv"
        $scopeViolations = if ($heldOut -and $scopedEdits.ContainsKey($heldOut)) {
            @($artifactChanges.file | Where-Object { $_ -cnotin $scopedEdits[$heldOut] } |
                Select-Object -Unique)
        }
        $checkExit = $null
        if ($artifactChanges.Count -and $test -in @('09','10','11','12','13','14','15','17')) {
            $nodeTests = @('node', '--test')
            if ($test -eq '15' -and $run.candidate -and $run.workspaceVerification) {
                $nodeTests = @('sh', '-c', 'cp -R /lab /tmp/workspace && cd /tmp/workspace && exec "$@"', 'workspace-verifier') + $nodeTests
            }
            docker run --rm --pull never --network none --read-only --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 512m --tmpfs /tmp:rw,nosuid,nodev,noexec,size=16m --mount "type=bind,source=$($run.workspace),target=/lab,readonly" --workdir /lab $nodeImage timeout -k 5 45 @nodeTests 1> "$directory/evaluator-node-tests.txt" 2> "$directory/evaluator-node-tests.stderr.txt"
            $checkExit = $LASTEXITCODE
        }
        if ($heldOut) {
            $checkExit = Invoke-HeldOutVerification $heldOut $run.workspace "$directory/evaluator-node-tests"
        }
        $timing = @()
        $modelStepFailures = @()
        if ($run.sanitizedSessionExport.status -eq 'saved') {
            $export = Get-Content -Raw -LiteralPath "$directory/session-sanitized.json" | ConvertFrom-Json -Depth 60
            $promptStart = $null
            $compactionStart = $null
            foreach ($message in $export.messages) {
                if ($message.type -eq 'assistant' -and $message.error.type) {
                    $modelStepFailures += [ordered]@{
                        message = $message.id
                        type = $message.error.type
                        created = $message.time.created
                        completed = $message.time.completed
                    }
                }
                if ($message.type -eq 'user') {
                    $promptStart = $message.time.created
                    $compactionStart = $null
                } elseif ($message.type -eq 'compaction' -and $message.status -eq 'completed') {
                    $compactionStart = $message.time.created
                } elseif ($message.type -eq 'assistant' -and $message.time.firstToken -ge $message.time.created -and $message.time.firstToken) {
                    $streamedMs = if ($message.time.streamed -gt $message.time.firstToken) { $message.time.streamed - $message.time.firstToken }
                    $timing += [ordered]@{
                        message = $message.id
                        firstTokenMs = $message.time.firstToken - $message.time.created
                        promptToFirstTokenMs = if ($promptStart) { $message.time.firstToken - $promptStart }
                        observedOutputTokensPerSecond = if ($streamedMs -and $message.tokens.output) { [math]::Round($message.tokens.output * 1000 / $streamedMs, 2) }
                        compactionToGenerationMs = if ($compactionStart) { $message.time.created - $compactionStart }
                    }
                    $promptStart = $null
                    $compactionStart = $null
                }
            }
        }
        $findings = [ordered]@{
            id = $test
            session = @($sessions)
            trace = "EXECUTION-TRACES/$($trace.Name)"
            wallSeconds = [math]::Round(([datetime]$run.endUtc - [datetime]$run.beginUtc).TotalSeconds,2)
            exitCode = $run.exitCode
            timedOut = $run.timedOut
            sanitizedSessionExport = $run.sanitizedSessionExport
            candidate = $run.candidate
            completionGuidance = $run.completionGuidance
            editRecoveryGuidance = $run.editRecoveryGuidance
            commandGuidance = $run.commandGuidance
            workspaceVerification = $run.workspaceVerification
            inventoryBoundarySmoke = [bool]$run.inventoryBoundarySmoke
            broadcastBoundarySmoke = [bool]$run.broadcastBoundarySmoke
            usageBoundarySmoke = [bool]$run.usageBoundarySmoke
            readOnlyFirstTurn = [bool]$run.readOnlyFirstTurn
            reservationContract = $run.reservationContract
            timeWindowsContract = $run.timeWindowsContract
            shippingContract = $run.shippingContract
            matchRunnerContext = $run.matchRunnerContext
            qualityParserOverlay = $run.qualityParserOverlay
            workspaceMutation = $run.workspaceMutation
            guardianStructuredOutput = $run.guardianStructuredOutput
            impeccableBrowser = $run.impeccableBrowser
            eccProjectMemory = $run.eccProjectMemory
            profileContext = $run.profileContext
            runtimeContext = $run.context
            modelDigest = $run.digest
            actions = @($calls | ForEach-Object {
                $tool = $_.part.tool
                $state = $_.part.state
                $action = @{ tool = $tool; status = $state.status; skill = $state.input.id; command = $state.input.command }
                if ($tool -eq 'execute') {
                    $execution = $state.metadata.metadata
                    $action.wrapperStatus = $state.status
                    $action.nestedCalls = @($execution.toolCalls | Where-Object tool | ForEach-Object {
                        @{ tool = $_.tool; status = $_.status }
                    })
                    $nestedFailure = $action.nestedCalls | Where-Object { $_.status -in 'error', 'failed', 'denied' } | Select-Object -First 1
                    if ($state.status -eq 'completed' -and ($execution.error -eq $true -or $nestedFailure)) {
                        $action.status = 'error'
                    }
                }
                $action
            })
            acpToolUpdates = @($acpUpdates | Where-Object sessionUpdate -in @('tool_call', 'tool_call_update'))
            acpStopReasons = $acpStopReasons
            acpTurnResults = $acpUsage.turns
            acpClientCancelCount = $acpUsage.clientCancelCount
            acpUsageTurns = if ($run.acp) { $acpUsage.reportedTurns }
            acpPromptCount = $acpPromptCount
            outputTokens = if ($run.acp) { $acpUsage.outputTokens } else { ($steps.part.tokens.output | Measure-Object -Sum).Sum }
            inputTokens = if ($run.acp) { $acpUsage.inputTokens } else { ($steps.part.tokens.input | Measure-Object -Sum).Sum }
            cachedInputTokens = if ($run.acp) { $acpUsage.cachedReadTokens } else { ($steps.part.tokens.cache.read | Measure-Object -Sum).Sum }
            modelTiming = $timing
            modelStepFailures = $modelStepFailures
            stepCount = $steps.Count
            providerErrors = @($events | Where-Object type -eq 'error' | ForEach-Object { $_.error.message }) + @($acp.error.message | Where-Object { $_ })
            changedPaths = @($artifactChanges.file | Select-Object -Unique)
            scopeViolations = @($scopeViolations | Where-Object { $_ })
            evaluatorNodeExit = $checkExit
            finalResponse = if ($run.acp) {
                ($acpUpdates | Where-Object sessionUpdate -eq 'agent_message_chunk' | ForEach-Object { $_.content.text }) -join ''
            } else {
                @($events | Where-Object type -eq 'text' | ForEach-Object { $_.part.text })
            }
        }
        $outcome = Get-HostCaptureOutcome $run $findings $ready.context_length
        $findings.acceptanceStatus = $outcome.acceptanceStatus
        if ($outcome.acceptanceStatus -in @('failed','incomplete')) { $suiteExit = 1 }
        $findings | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath "$directory/evaluation-metadata.json"
        @{
            test = $test; stage = 'captured'; utc = [DateTime]::UtcNow.ToString('o'); trace = $findings.trace
            session = $findings.session; timedOut = $findings.timedOut; checkpoint = $checkpoint
            complete = $outcome.complete; acceptanceStatus = $outcome.acceptanceStatus
        } | ConvertTo-Json -Compress | Add-Content -LiteralPath $progress
        Write-Output "Test $test captured in $($trace.Name) ($($outcome.acceptanceStatus))"
    }
} finally {
    if ($ownsLock) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
exit $suiteExit
