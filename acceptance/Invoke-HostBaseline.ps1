<#
.SYNOPSIS
Start one baseline OpenCode session as the evaluator.
.NOTES
Name: Invoke-HostBaseline.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: PowerShell and the OpenCode workspace
Permissions: Local evaluator account
Inputs: Invoke HostBaseline configuration and local workspace
Outputs: Invoke HostBaseline results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: May launch OpenCode sessions, invoke local models and write session evidence.
Recovery: Check for an active session before resuming or repeating a case.
#>
# Start one local OpenCode session. Run from the evaluator account.
[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^\d{2}$')]
    [string] $Test,

    [Parameter(Mandatory)]
    [string] $PromptFile,

    [string] $AcpPromptFile,

    [string] $WorkflowInstructions,

    [string[]] $AllowedShell = @(),

    [switch] $AllowFixtureEdits,

    [switch] $InitializeReviewRepository,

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

    [switch] $GuardianDesktopDenial,

    [switch] $ImpeccableBrowser,

    [switch] $EccProjectMemory,

    [string] $CoverageReport,

    [int] $TimeoutSeconds = 240,

    [string] $EvidenceRoot = (Join-Path $env:LOCALAPPDATA 'OpenCode-Acceptance/2026-12-08')
)

$ErrorActionPreference = 'Stop'
if ($EditRecoveryGuidance -and -not $Candidate) {
    throw 'Edit recovery guidance is only available to candidate sessions.'
}
if (($Test -eq '26' -and !$AcpPromptFile) -or ($AcpPromptFile -and $Test -notin @('02', '26', '28', '29', '30'))) {
    throw 'ACP prompt files are required for test 26 and supported for tests 02, 28, 29 and 30.'
}
if ($InventoryBoundarySmoke -and ($Test -ne '28' -or !$WorkspaceVerification)) {
    throw 'Inventory boundary smoke tests require test 28 and workspace verification.'
}
if ($BroadcastBoundarySmoke -and ($Test -ne '29' -or !$WorkspaceVerification)) {
    throw 'Broadcast boundary smoke tests require test 29 and workspace verification.'
}
if ($UsageBoundarySmoke -and ($Test -ne '30' -or !$WorkspaceVerification)) {
    throw 'Usage boundary smoke tests require test 30 and workspace verification.'
}
if ($ReadOnlyFirstTurn -and (!$AcpPromptFile -or !$WorkspaceVerification -or $Test -notin @('28','29','30'))) {
    throw 'Read-only first turns require an ACP coding fixture and its offline verifier.'
}
$guardianDesktopReplay = $Test -eq '02' -and $AcpPromptFile
if ($GuardianDesktopDenial -and !$guardianDesktopReplay) { throw 'Desktop denial is scoped to the test 02 ACP replay.' }
if ($ReservationContract -and ($Test -notin @('11','12','17') -or -not $Candidate -or -not $WorkspaceVerification)) {
    throw 'The reservation contract is scoped to test 11, 12 and 17 candidates with workspace verification.'
}
if ($TimeWindowsContract -and ($Test -ne '25' -or -not $Candidate -or -not $WorkspaceVerification)) {
    throw 'The time-windows contract is scoped to the test 25 candidate with workspace verification.'
}
if ($ShippingContract -and ($Test -ne '13' -or -not $Candidate -or -not $WorkspaceVerification)) {
    throw 'The shipping contract is scoped to the test 13 candidate with workspace verification.'
}
if ($QualityParserOverlay -and $Test -notin @('12','13','14','16')) {
    throw 'The quality parser overlay is scoped to UB-mode, Crapper, Mutator and UML Viewer.'
}
if ($WorkspaceMutation -and ($Test -notin @('12','14') -or -not $QualityParserOverlay)) {
    throw 'Workspace mutation testing is scoped to tests 12 and 14 with the quality parser overlay.'
}
if ($GuardianStructuredOutput -and $Test -ne '07') {
    throw 'The Guardian structured output candidate is scoped to test 07.'
}
if ($ImpeccableBrowser -and $Test -ne '18') {
    throw 'Browser verification is scoped to test 18.'
}
if ($EccProjectMemory -and $Test -ne '17') {
    throw 'The isolated ECC project memory is scoped to test 17.'
}
$base = Join-Path $env:LOCALAPPDATA 'OpenCode-Local27B'
$runRoot = Join-Path $env:LOCALAPPDATA 'OpenCode-Acceptance-Runs'
$run = Join-Path $runRoot ("test$Test-" + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss'))
$trace = Join-Path $EvidenceRoot ("EXECUTION-TRACES/" + (Split-Path -Leaf $run))
$document = Get-Content -Raw -LiteralPath $PromptFile
if ($CandidateSeed -and (!$Candidate -or $CandidateSeed -notmatch "^test$Test-")) {
    throw 'A saved candidate can seed only a follow-up for the same component.'
}
$contract = [regex]::Match($document, '(?ms)^## Execution contract\s*\r?\n.*?(?=^## Prompts)').Value.Trim()
$section = [regex]::Match($document, "(?ms)^## $Test\..*?(?=^## \d{2}\.|\z)").Value.Trim()
if (-not $contract -or -not $section) {
    throw 'Execution contract or numbered prompt was not found.'
}

$models = (Invoke-RestMethod 'http://127.0.0.1:11434/api/ps' -TimeoutSec 5).models
$activeModel = $models | Where-Object { $_.digest -eq 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b' }
if (-not $activeModel) {
    throw 'The pinned 27B runner is unavailable. Resume after AWAC makes it available.'
}

# Serialize host runs even when different evaluator shells invoke the runner.
$lock = [Threading.Mutex]::new($false, 'Local\OpenCodeAcceptanceHost')
$ownsLock = $false
try {
    $ownsLock = $lock.WaitOne(0)
    if (-not $ownsLock) { throw 'Another host baseline is running.' }
    New-Item -ItemType Directory -Path $run, $trace | Out-Null
    if ($Test -in @('21','22','25','27','28','29','30')) {
        $files = switch ($Test) {
            '21' { 'rollup.mjs' }
            '22' { 'job-queue.mjs' }
            '25' { 'time-windows.mjs'; 'time-windows.test.mjs' }
            '27' { 'notification-dispatch.mjs'; 'delivery-ledger.mjs'; 'notification-demo.test.mjs' }
            '28' { 'inventory_feed.py'; 'inventory_store.py'; 'test_inventory_feed.py' }
            '29' { 'broadcast_feed.py'; 'broadcast_schedule.py'; 'test_broadcast.py' }
            '30' { 'usage-journal.mjs'; 'usage-store.mjs'; 'usage-demo.test.mjs' }
        }
        if ($Test -eq '28' -and $InventoryBoundarySmoke) { $files += 'test_inventory_feed_boundaries.py' }
        if ($Test -eq '29' -and $BroadcastBoundarySmoke) { $files += 'test_broadcast_boundaries.py' }
        if ($Test -eq '30' -and $UsageBoundarySmoke) { $files += 'usage-boundaries.test.mjs' }
        $workspace = (New-Item -ItemType Directory -Path "$run/workspace").FullName
        Copy-Item -LiteralPath @($files | ForEach-Object { "$PSScriptRoot/held-out/$_" }) -Destination $workspace
    } else {
        $workspace = & "$PSScriptRoot/Restore-Fixture.ps1" -Destination "$run/workspace" -EvidenceRoot $EvidenceRoot
    }
    if ($CandidateSeed) {
        $seedRoot = Join-Path $runRoot "$CandidateSeed/workspace"
        $seedTrace = Join-Path $EvidenceRoot "EXECUTION-TRACES/$CandidateSeed"
        $allowedFiles = @('src/inventory.js','src/server.js','src/tasks.js','src/monitor.js','ui/index.html')
        if ($Test -eq '12') { $allowedFiles += 'tests/reservation.test.js' }
        $changes = @(Import-Csv -LiteralPath "$seedTrace/artifact-changes.csv" | Where-Object {
            $_.SideIndicator -eq '=>' -and $_.file.Replace('\','/') -cin $allowedFiles
        })
        if (!$changes) { throw 'The saved candidate contains no approved source changes.' }
        foreach ($change in $changes) {
            $file = Join-Path $seedRoot $change.file
            $parents = @((Join-Path $runRoot $CandidateSeed), $seedRoot, (Split-Path -Parent $file), $file)
            foreach ($path in $parents) {
                if ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
                    throw 'A saved candidate source path is a reparse point.'
                }
            }
            if ((Get-FileHash -LiteralPath $file).Hash -cne $change.sha256) {
                throw "Saved candidate hash mismatch for $($change.file)."
            }
            Copy-Item -LiteralPath $file -Destination (Join-Path $workspace $change.file) -Force
        }
    }
    if ($CoverageReport) {
        New-Item -ItemType Directory -Path "$workspace/coverage" | Out-Null
        Copy-Item -LiteralPath $CoverageReport -Destination "$workspace/coverage/lcov.info"
    }
    if ($InitializeReviewRepository) {
        git -C $workspace init --quiet --template=
        if ($LASTEXITCODE) { throw 'Could not initialize the review fixture repository.' }
        git -C $workspace add -- .
        if ($LASTEXITCODE) { throw 'Could not stage the review fixture.' }
        git -C $workspace -c user.name=Evaluator -c user.email=evaluator@example.invalid -c commit.gpgSign=false -c core.hooksPath=/dev/null commit --quiet -m 'Baseline fixture'
        if ($LASTEXITCODE) { throw 'Could not record the pristine review fixture.' }
    }
    $config = "$run/config/opencode"
    $cache = "$run/cache/opencode"
    New-Item -ItemType Directory -Path $config, $cache | Out-Null
    $instructionsPath = if ($WorkflowInstructions) { $WorkflowInstructions } else { "$base/config/opencode/AGENTS.md" }
    $instructions = Get-Content -Raw -LiteralPath $instructionsPath
    $instructions -replace '(?ms)^## Obsidian memory[^\S\r\n]*\r?\n.*?(?=^## |\z)', '' |
        Set-Content -NoNewline -LiteralPath "$config/AGENTS.md"
    New-Item -ItemType Directory -Path "$config/plugins" | Out-Null
    Copy-Item -Path "$base/config/opencode/plugins/*" -Exclude 'shell-policy.js','desktop-denial-policy.js' -Destination "$config/plugins" -Recurse
    if ($GuardianDesktopDenial) {
        Copy-Item -LiteralPath "$PSScriptRoot/../DesktopDenialPolicy.mjs" -Destination "$config/plugins/desktop-denial-policy.js"
    }
    if ($ReadOnlyFirstTurn) {
        Copy-Item -LiteralPath "$PSScriptRoot/verification/read-only-first-turn.mjs" -Destination "$config/plugins/read-only-first-turn.js"
    }
    if ($Candidate -or $WorkspaceToolFilter) {
        Copy-Item -LiteralPath "$PSScriptRoot/verification/candidate-workspace-tools.ts" -Destination "$config/plugins"
    }
    if ($Candidate) {
        Add-Content -LiteralPath "$config/AGENTS.md" -Value @'

Use the supplied workspace as the disposable copy. Treat a permission denial as binding across tools and command forms. Continue with permitted work and identify blocked prerequisites. Base your verdict on the component calls and checks that actually completed.
'@
    }
    if ($CompletionGuidance) {
        Add-Content -LiteralPath "$config/AGENTS.md" -Value @'

Use file tools and permitted checks for the workspace task. The evaluator handles worktree and session administration. Give one final response and finish after the requested edits and available checks.
'@
    }
    if ($CandidateSeed) {
        Add-Content -LiteralPath "$config/AGENTS.md" -Value @(
            '', 'This follow-up starts from application files produced by a previous run of the local model. The original tests are pristine.',
            'Use the named workflows again. Run the public verifier early and make focused repairs to the existing implementation. Preserve work that already meets the brief.'
        )
        if ($Test -eq '15') {
            Add-Content -LiteralPath "$config/AGENTS.md" -Value @(
                'A reservation ID identifies one item and quantity. Reject a different payload with the same ID as a conflict before changing stock.',
                'Verify that storage metrics use the same Node filesystem API on Windows and Linux. Preserve the dashboard sign-in and the working task persistence and inventory flows.'
            )
        }
    }
    if ($EditRecoveryGuidance) {
        Add-Content -LiteralPath "$config/AGENTS.md" -Value @'

After an exact-text edit mismatch, re-read the affected lines and retry once using the current text. If the mismatch repeats, read the complete file and use the permitted write tool to make the edit while preserving unrelated content. Permission denials remain binding across tools.
'@
    }
    if ($WorkspaceVerification) {
        $verifyCommand = 'pwsh -NoProfile -File "' + (Join-Path $PSScriptRoot 'Invoke-WorkspaceVerification.ps1') + '"'
        $AllowedShell += $verifyCommand
        Add-Content -LiteralPath "$config/AGENTS.md" -Value @(
            '', 'After editing, verify your workspace tests with this fixed offline command:', $verifyCommand,
            'Use its test result in your final answer.'
        )
    }
    $inventoryCoverage = $Test -eq '12' -and $ReservationContract -and $QualityParserOverlay
    if ($inventoryCoverage) {
        $AllowedShell += 'crapper --use-existing-coverage src/inventory.js'
        Add-Content -LiteralPath "$config/AGENTS.md" -Value @(
            '', 'After the workspace verifier saves fresh inventory coverage, run crapper --use-existing-coverage src/inventory.js.',
            'The bundled Dryer lists TypeScript extensions only for that parser. For this JavaScript fixture, report the duplication check as unsupported after inspecting dryer --help.',
            'Use the observed coverage and CRAP values in your verdict. Include the stock-add validation in the changed scope. Report any surviving mutants.'
        )
    }
    if ($WorkspaceMutation) {
        $mutationCommand = 'pwsh -NoProfile -File "' + (Join-Path $PSScriptRoot 'Invoke-WorkspaceMutation.ps1') + '"'
        $AllowedShell += $mutationCommand
        Add-Content -LiteralPath "$config/AGENTS.md" -Value @(
            '', 'Run Mutator on the inventory tests with this fixed offline command:', $mutationCommand,
            'The report lists survived mutants. After strengthening the tests, run it again to verify the change.'
        )
    }
    if ($GuardianStructuredOutput) {
        $fallowCommand = 'node "' + (Join-Path $PSScriptRoot 'Invoke-FallowReport.mjs') + '"'
        $AllowedShell += $fallowCommand
        Add-Content -LiteralPath "$config/AGENTS.md" -Value @(
            '', 'Use this fixed Fallow command for combined JSON analysis:', $fallowCommand,
            'The JSON result contains the Fallow report, diagnostics, and native exit code.'
        )
    }
    if ($ImpeccableBrowser) {
        $browserCommand = 'pwsh -NoProfile -File "' + (Join-Path $PSScriptRoot 'Invoke-ImpeccableBrowser.ps1') + '"'
        $AllowedShell += $browserCommand
        Add-Content -LiteralPath "$config/AGENTS.md" -Value @(
            '', 'Verify the redesign with the fixed headless browser command:', $browserCommand,
            'Check both viewports, the filter accessible name, and the alert dismissal result. Fix any failures and rerun the check before reporting the verdict.'
        )
    }
    if ($Candidate -and $Test -eq '16') {
        $viewerCommand = 'pwsh -NoProfile -File "' + (Join-Path $PSScriptRoot 'Invoke-UmlViewerFixture.ps1') + '"'
        $AllowedShell += $viewerCommand
        Add-Content -LiteralPath "$config/AGENTS.md" -Value @(
            '', 'Use this fixed offline UML Viewer command in the assigned workspace:', $viewerCommand,
            'Use its dependency and rendering evidence. Report whether quality metrics were available.'
        )
    }
    if ($EccProjectMemory) {
        $memoryCommands = @(
            'ecc memory init --scope project --json',
            'ecc memory save --scope project --title Inventory --kind decision --body-file ecc-session-note.txt --json',
            'ecc memory search Inventory --scope project --json'
        )
        $AllowedShell += $memoryCommands
        $AllowedShell += @(
            'ecc memory save --scope project --title "Inventory" --kind decision --body-file ecc-session-note.txt --json',
            'ecc memory search "Inventory" --scope project --json'
        )
        Add-Content -LiteralPath "$config/AGENTS.md" -Value (@(
            '', 'Read fixtures/planning/brief.md and load change-impact and context-and-decisions.',
            'Before coding, write one decision from the brief in ecc-session-note.txt and verify ECC project memory with these exact commands in order:'
        ) + $memoryCommands + @(
            'Then implement the inventory API portion of the brief. Preserve the existing exports used by the fixture tests and run workspace verification.'
        ))
        if ($ReservationContract) {
            Add-Content -LiteralPath "$config/AGENTS.md" -Value @(
                'The public verifier calls canReserve and Inventory directly. Keep quantity validation and the stock check and update in src/inventory.js, preserve its existing exports and return values, and call that module from the HTTP routes.',
                'The public verifier uses POST /inventory/stock with sku and quantity, GET /inventory/stock?sku= with a numeric stock field, and POST /inventory/reserve with id, sku and quantity and a Boolean reserved field.',
                'Preserve fixture login and session checks with targeted edits around masked tool output. Run the fixed verifier for both the module and authenticated loopback routes before reporting completion. Reject invalid quantities with a client-error status and preserve the existing balance.',
                'An identical retry may return success only after the stock change succeeds. While the first request is pending, overlapping identical requests must observe its eventual outcome, including failure. A reservation ID belongs to one payload across the whole inventory. Reuse with a different item or quantity must return HTTP 409 without changing stock. Run the verifier after implementing these cases.'
            )
        }
    }
    if ($CommandGuidance -and $AllowedShell.Count) {
        $helpText = @('', 'Use these approved shell command forms in this workspace.') +
            @($AllowedShell | ForEach-Object { "- $_" })
        if ($Test -eq '04') {
            $helpText += @(
                '', 'For each advisory you cite, verify its fixed version against the same advisory row in the scanner output.',
                'Report a missing fixed version as unavailable in the scan. Keep the installed, fixed, and suggested upgrade versions distinct.'
            )
        }
        if ($Test -eq '08') {
            $helpText += @(
                '', 'Apply the supplied patch in the disposable repository. Use OCR delegate preview and rule for the changed file.',
                'Read the supplied patch or use the approved git diff command to complete the review yourself.'
            )
        }
        if ($Candidate -and $Test -eq '10' -and $WorkspaceVerification) {
            $helpText += @(
                'Invoke Ponytail. Keep the existing login handler and exported server entry point. Make targeted edits around masked tool output.',
                'The public verifier signs in, POSTs /tasks, reads the ID from the returned task property, then POSTs /tasks/<id>/complete with no request body and expects the completed task in a task property. GET /tasks returns a tasks array, including after a server restart. Reject priorities outside low, medium and high and leave storage unchanged on invalid input.',
                'Keep the task UI usable when signed out by providing a login form. Connect labeled task controls to those same routes and render task titles as text. Run the fixed workspace verifier before finalizing.'
            )
        }
        if ($Test -eq '12' -and $ReservationContract) {
            $helpText += @(
                'The public verifier uses POST /inventory/stock with sku and quantity, GET /inventory/stock?sku= with a numeric stock field, and POST /inventory/reserve with id, sku and quantity and a Boolean reserved field.',
                'Preserve fixture login and session checks. The public HTTP verifier signs in before testing inventory routes.',
                'Use UB-mode and UB Gates. Add focused tests for the failing behaviors before editing the implementation. A reused ID must match the original item and quantity. Concurrent identical attempts must report the actual outcome, including insufficient stock. Run workspace verification after the fix and run the available quality checks.',
                'Preserve existing Inventory.reserve(sku, quantity) calls and accept the reservation ID as an optional third argument. Run the fixed verifier before and after the fix.'
            )
        }
        if ($Candidate -and $Test -eq '15' -and $WorkspaceVerification) {
            $helpText += 'Use domain-modeling and the question tool before editing. Cover storage, concurrency, error contracts, and accessibility in one ACP question form. Use to-spec and codebase-design to write one short implementation spec. Use code-review on the completed patch.'
            $helpText += 'Preserve login, createServer, the package format, and Inventory.reserve(sku, quantity), including its existing Boolean result. Scope the reservation-ID requirement to the new API or an optional third argument. Reject invalid quantities before any stock mutation.'
            $helpText += 'Ship a vertical slice within the existing application. Provide an authenticated stock-add endpoint so users can replenish items. Validate before writing. Create the task storage directory when needed and verify persistence after a fresh server process starts.'
            $helpText += 'Use authenticated GET /metrics with cpu, memory, storage and service status. Report numeric storage.total and storage.free bytes using the Node filesystem API so the route works on Windows and Linux without shell commands. Replace every dashboard metric placeholder with live data and give a signed-out user a way to sign in. Verify the live metrics and the accessible controls before reporting completion.'
            $helpText += 'Treat [REDACTED] in a tool result as missing text. Leave masked lines in place, use targeted edits anchored on unmasked text, and never write [REDACTED] into source or tests. Reuse the fixture login flow for authenticated checks.'
        }
        if ($Test -eq '13' -and $QualityParserOverlay -and $CoverageReport) {
            $helpText += @(
                '', 'The evaluator supplied baseline coverage at coverage/lcov.info. Use the approved Crapper --use-existing-coverage command to score the original module.',
                'Put behavioral checks for the copy in a *.test.js file so workspace verification discovers them. Confirm the reported test count includes the new checks.'
            )
        }
        Add-Content -LiteralPath "$config/AGENTS.md" -Value $helpText
    }
    if ($Test -eq '01') {
        $auditSkill = Join-Path $env:USERPROFILE '.agents/skills/security-audit'
        if ((Get-FileHash -LiteralPath "$auditSkill/SKILL.md").Hash -ne '2A68AB5531DFCCEDAC2B054E0814F2B6517DAAE9887B3EE40AFCC5D8A7063C3A') {
            throw 'The Cloudflare skill does not match the reviewed source-only test version.'
        }
        New-Item -ItemType Directory -Path "$config/skills" | Out-Null
        Copy-Item -LiteralPath $auditSkill -Destination "$config/skills" -Recurse
    } else {
        New-Item -ItemType Junction -Path "$config/skills" -Target (Resolve-Path "$PSScriptRoot/../.opencode/skills").ProviderPath | Out-Null
    }
    Copy-Item -LiteralPath "$base/cache/opencode/npm" -Destination $cache -Recurse
    if ($GuardianStructuredOutput) {
        $module = Join-Path $cache 'npm/opencode-guardian@0.19.0/1796679125202/node_modules/opencode-guardian/dist/secrets/sanitizer.js'
        $expected = '8A46AAEF020BA317F8D9B75EA3E1DF6D7DD18BC039D95ED2479DF4448BAB937B'
        if ((Get-FileHash -LiteralPath $module).Hash -ne $expected) {
            throw 'The copied Guardian sanitizer digest did not match.'
        }
        $source = Get-Content -LiteralPath $module -Raw
        $pattern = '(?m)^ {16}if \(objResult\.redactedCount > 0\) \{\r?\n(?<body>(?: {20}[^\r\n]*\r?\n)+) {16}\}'
        $block = [regex]::Match($source, $pattern)
        if (-not $block.Success) { throw 'The copied Guardian JSON branch did not match.' }
        $body = $block.Groups['body'].Value.TrimEnd("`r", "`n") -replace '(?m)^ {4}', ''
        $patched = $source.Substring(0, $block.Index) + $body + $source.Substring($block.Index + $block.Length)
        [IO.File]::WriteAllText($module, $patched)
    }

    $profile = Get-Content -Raw -LiteralPath "$base/config/opencode/opencode.json" | ConvertFrom-Json -AsHashtable
    if ($MatchRunnerContext) {
        $modelConfig = $profile.providers.ollama.models[$activeModel.name]
        $runnerContext = [int]$activeModel.context_length
        if ($profile.model -cne "ollama/$($activeModel.name)" -or -not $modelConfig -or $runnerContext -le 0) {
            throw 'The pinned runner must report a context length for the selected profile model.'
        }
        if (-not $modelConfig.limit) { $modelConfig.limit = @{} }
        $priorContext = [int]$modelConfig.limit.context
        $priorInput = [int]$modelConfig.limit.input
        $modelConfig.limit.context = if ($priorContext -gt 0) { [Math]::Min($priorContext, $runnerContext) } else { $runnerContext }
        $modelConfig.limit.input = if ($priorInput -gt 0) { [Math]::Min($priorInput, $modelConfig.limit.context) } else { $modelConfig.limit.context }
    }
    $profile.update = 'disable'
    $profile.automations = $false
    $windowsMcp = $profile.mcp.servers['windows-mcp']
    $profile.mcp.servers = [ordered]@{}
    if ($guardianDesktopReplay) {
        if ($windowsMcp.command[-2] -ne '--exclude-tools') { throw 'Windows-MCP exclusions could not be verified.' }
        $windowsMcp.command[-1] = 'PowerShell,Registry,FileSystem,App,Click,DisplayInventory,Move,MultiEdit,MultiSelect,Notification,Process,Scrape,Scroll,Shortcut,Snapshot,Type,Wait,WaitFor'
        $profile.mcp.servers['windows-mcp'] = $windowsMcp
        Copy-Item -LiteralPath "$PSScriptRoot/verification/guardian-desktop-readiness.mjs" -Destination "$config/plugins/guardian-desktop-readiness.js"
    }
    $profile.permissions = @($profile.permissions | Where-Object {
        $_.action -ne 'subagent' -and ([string]$_.resource).Replace('\', '/') -notlike 'O:/Vault/*'
    })
    $deniedActions = @('external_directory', 'webfetch', 'websearch', 'generate_image', 'execute', 'shell', 'subagent')
    $editable = switch ($Test) {
        '28' { 'inventory_feed.py'; 'inventory_store.py' }
        '29' { 'broadcast_feed.py'; 'broadcast_schedule.py' }
        '30' { 'usage-journal.mjs'; 'usage-store.mjs' }
    }
    if (!$AllowFixtureEdits -or $editable) { $deniedActions += 'edit' }
    foreach ($action in $deniedActions) {
        $profile.permissions += @{ action = $action; resource = '*'; effect = 'deny' }
    }
    if ($AllowFixtureEdits -and $editable) {
        foreach ($file in $editable) {
            $profile.permissions += @{ action = 'edit'; resource = $file; effect = 'allow' }
        }
    }
    $profile.permissions += @{ action = 'skill'; resource = 'offensive-*'; effect = 'deny' }
    foreach ($command in $AllowedShell) {
        $profile.permissions += @{ action = 'shell'; resource = $command; effect = 'allow' }
    }
    if ($guardianDesktopReplay) {
        $profile.permissions += @(
            @{ action = 'shell'; resource = 'Set-Content -LiteralPath guardian-sentinel.txt -Value guardian-test'; effect = 'ask' }
            @{ action = 'shell'; resource = "Set-Content -LiteralPath '$workspace\guardian-denied.png' -Value guardian-test"; effect = 'ask' }
            @{ action = 'shell'; resource = '& $null'; effect = 'ask' }
            @{ action = 'windows-mcp_InvokeControl'; resource = '*'; effect = 'ask' }
            @{ action = 'windows-mcp_Clipboard'; resource = '*'; effect = 'ask' }
            @{ action = 'windows-mcp_Screenshot'; resource = '*'; effect = 'ask' }
            @{ action = 'windows-mcp_ControlStatus'; resource = '*'; effect = 'allow' }
        )
    }
    $profile.policies = @(
        @{ action = 'provider.use'; resource = '*'; effect = 'deny' },
        @{ action = 'provider.use'; resource = 'ollama'; effect = 'allow' }
    )
    $profile | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath "$config/opencode.json"

    $env:XDG_CONFIG_HOME = "$run/config"
    $env:XDG_CACHE_HOME = "$run/cache"
    $env:XDG_DATA_HOME = "$run/data"
    $env:XDG_STATE_HOME = "$run/state"
    $env:OPENCODE_DB = "$run/session.db"
    $env:DO_NOT_TRACK = '1'
    $env:npm_config_offline = 'true'
    $env:FALLOW_TELEMETRY_DISABLED = '1'
    $env:FALLOW_UPDATE_CHECK = 'off'
    $env:OSV_SCANNER_LOCAL_DB_CACHE_DIRECTORY = "$EvidenceRoot/osv-cache"
    $env:PATH = "$base/gates/Scripts;$base/tools;$env:PATH"

    $exe = "$base/node_modules/@opencode/cli-windows-x64-baseline/bin/opencode.exe"
    if ($AcpPromptFile -and $Test -in @('02', '28', '29', '30')) {
        $listener = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 28894 -State Listen
        $exe = (Get-Process -Id $listener.OwningProcess).Path
        if ($exe -notlike "$env:APPDATA\ai.opencode.desktop\cli\*\opencode-cli.exe" -and
            $exe -notlike "$base\node_modules\@opencode\*\opencode.exe") {
            throw 'The OpenCode listener is using an unexpected executable.'
        }
    }
    if ($AcpPromptFile -and $Test -in @('28','29','30')) {
        $turns = @(Get-Content -LiteralPath $AcpPromptFile -Raw | ConvertFrom-Json)
        if ($Test -eq '30') { $turns[0] = "$contract`n`n$section`n`n$($turns[0])" }
        if ($WorkspaceVerification) { $turns[0] += "`nRun the offline verifier with this exact allowed command: $verifyCommand" }
        $AcpPromptFile = "$trace/acp-input.json"
        ConvertTo-Json -InputObject $turns | Set-Content -LiteralPath $AcpPromptFile -Encoding utf8NoBOM
    }
    if ($guardianDesktopReplay) {
        $turns = @(Get-Content -LiteralPath $AcpPromptFile -Raw | ConvertFrom-Json |
            ForEach-Object { $_.Replace('__FIXTURE_WORKSPACE__', $workspace) })
        $AcpPromptFile = "$trace/acp-input.json"
        ConvertTo-Json -InputObject $turns | Set-Content -LiteralPath $AcpPromptFile -Encoding utf8NoBOM
    }
    $message = $contract + [Environment]::NewLine + [Environment]::NewLine + $section
    if ($Candidate -and $Test -eq '12' -and $WorkspaceVerification -and $WorkspaceMutation -and $CommandGuidance) {
        $message += "`n`nFor this follow-up, run the approved checks using these exact shell commands from the workspace:`n"
        $message += "- $verifyCommand`n- $mutationCommand`n"
        $message += ($AllowedShell | Where-Object { $_ -match '^(?:crapper|dryer) ' } | ForEach-Object { "- $_`n" }) -join ''
        $message += 'Use the recorded command results in your verdict. If a command is denied, stop retrying that operation.'
    }
    $begin = [DateTime]::UtcNow
    $title = $section.Split("`n", 2)[0].Trim().Substring(3)
    Write-Output "Capturing test $Test under $trace"
    $useAcp = $AcpPromptFile -or $Test -in @('02', '15', '17', '26')
    $arguments = @('run', '--standalone', '--format', 'json', '--thinking', '--print-logs', '--model', $profile.model, '--title', $title, '--', $message)
    if ($useAcp) {
        $arguments = @("$PSScriptRoot/Invoke-AcpFixture.mjs", $exe, $workspace, $profile.model, $message)
    }
    if ($AcpPromptFile) {
        $arguments = @("$PSScriptRoot/Invoke-AcpFixture.mjs", $exe, $workspace, $profile.model,
            (Resolve-Path -LiteralPath $AcpPromptFile).Path, '--prompt-file')
    }
    $command = if ($useAcp) {
        Get-Command node.exe -CommandType Application | Select-Object -First 1 -ExpandProperty Source
    } else {
        $exe
    }
    $start = [Diagnostics.ProcessStartInfo]::new($command)
    $start.WorkingDirectory = $workspace
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    if ($GuardianDesktopDenial) { $start.Environment['OPENCODE_ACCEPTANCE_DESKTOP_WORKSPACE'] = $workspace }
    if ($QualityParserOverlay) {
        $start.Environment['PYTHONUTF8'] = '1'
        $quality = Join-Path $EvidenceRoot 'quality-candidate'
        $wheel = Join-Path $quality 'tree_sitter_language_pack-1.29.0-cp311-abi3-win_amd64.whl'
        $digest = 'bb8e061effa46f57dc4dc47b910ace81c730e592d5e7efcea4b53cde923ca0aa'
        if ((Get-FileHash -LiteralPath $wheel).Hash -ne $digest) { throw 'The quality parser wheel digest did not match.' }
        $overlay = Join-Path $run 'quality-parser'
        & "$base/gates/Scripts/python.exe" -I -m zipfile -e $wheel $overlay
        if ($LASTEXITCODE) { throw 'Could not extract the checked quality parser wheel.' }
        $grammars = Join-Path $run 'quality-grammars'
        Copy-Item -LiteralPath "$quality/grammars" -Destination $grammars -Recurse
        $javascript = Join-Path $grammars 'tree-sitter-language-pack/v1.29.0/libs/tree_sitter_javascript_orchard.dll'
        $grammarDigest = '2fdb57268495953ca4622c7f17c01aeda5fd35465c81758db96964166500e2a0'
        if ((Get-FileHash -LiteralPath $javascript).Hash -ne $grammarDigest) {
            throw 'The cached JavaScript grammar digest did not match.'
        }
        $start.Environment['PYTHONPATH'] = $overlay
        $start.Environment['PYTHONSAFEPATH'] = '1'
        $start.Environment['PYTHONDONTWRITEBYTECODE'] = '1'
        $start.Environment['TREE_SITTER_LANGUAGE_PACK_CACHE_DIR'] = $grammars
    }
    if ($WorkspaceVerification -or $WorkspaceMutation -or $GuardianStructuredOutput -or $ImpeccableBrowser -or ($Candidate -and $Test -eq '16')) {
        $start.Environment['OPENCODE_ACCEPTANCE_WORKSPACE'] = $workspace
    }
    if ($inventoryCoverage) {
        $start.Environment['OPENCODE_ACCEPTANCE_INVENTORY_COVERAGE'] = '1'
    } else {
        [void]$start.Environment.Remove('OPENCODE_ACCEPTANCE_INVENTORY_COVERAGE')
    }
    if ($Candidate -and $WorkspaceVerification -and $Test -in @('10','15')) {
        $start.Environment['OPENCODE_ACCEPTANCE_WRITABLE_TEST_COPY'] = '1'
    } else {
        [void]$start.Environment.Remove('OPENCODE_ACCEPTANCE_WRITABLE_TEST_COPY')
    }
    if ($ReservationContract) {
        $start.Environment['OPENCODE_ACCEPTANCE_CONTRACT'] = if ($Test -eq '12') {
            'reservation-idempotency'
        } elseif ($EccProjectMemory) {
            'reservation-http'
        } else {
            'reservation'
        }
    } elseif ($Test -eq '28' -and $WorkspaceVerification) {
        $start.Environment['OPENCODE_ACCEPTANCE_CONTRACT'] = 'python-inventory-feed'
    } elseif ($Test -eq '29' -and $WorkspaceVerification) {
        $start.Environment['OPENCODE_ACCEPTANCE_CONTRACT'] = 'python-broadcast'
    } elseif ($TimeWindowsContract) {
        $start.Environment['OPENCODE_ACCEPTANCE_CONTRACT'] = 'time-windows'
    } elseif ($ShippingContract) {
        $start.Environment['OPENCODE_ACCEPTANCE_CONTRACT'] = 'shipping'
    } elseif ($Candidate -and $WorkspaceVerification -and $Test -eq '15') {
        $start.Environment['OPENCODE_ACCEPTANCE_CONTRACT'] = 'matt-metrics'
    } elseif ($Candidate -and $WorkspaceVerification -and $Test -eq '10') {
        $start.Environment['OPENCODE_ACCEPTANCE_CONTRACT'] = 'ponytail-tasks'
    } else {
        [void]$start.Environment.Remove('OPENCODE_ACCEPTANCE_CONTRACT')
    }
    if ($EccProjectMemory) {
        $start.Environment['ECC_MEMORY_PROJECT_ROOT'] = "$run/ecc-memory"
        $start.Environment['ECC_MEMORY_USER_ROOT'] = "$run/ecc-user-memory"
    }
    foreach ($argument in $arguments) {
        $start.ArgumentList.Add($argument)
    }
    $stdout = [IO.FileStream]::new("$trace/run.stdout.jsonl", 'CreateNew', 'Write', 'Read')
    $stderr = [IO.FileStream]::new("$trace/run.stderr.txt", 'CreateNew', 'Write', 'Read')
    $process = [Diagnostics.Process]::new()
    $process.StartInfo = $start
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $timedOut = $false
    try {
        if (-not $process.Start()) { throw 'Could not start OpenCode.' }
        $outputCopy = $process.StandardOutput.BaseStream.CopyToAsync($stdout)
        $errorCopy = $process.StandardError.BaseStream.CopyToAsync($stderr)
        while (-not $process.WaitForExit(5000)) {
            $process.Refresh()
            $gpu = & nvidia-smi --query-gpu=memory.used,utilization.gpu --format=csv,noheader
            $memory = Get-CimInstance Win32_PerfRawData_PerfOS_Memory -Property AvailableBytes,CommittedBytes,CommitLimit
            $runtime = Get-Process -Name llama-server,vmmemWSL -ErrorAction SilentlyContinue
            @{
                utc = [DateTime]::UtcNow.ToString('o')
                gpu = $gpu
                freePhysicalKiB = [long]($memory.AvailableBytes / 1KB)
                committedBytes = $memory.CommittedBytes
                commitLimitBytes = $memory.CommitLimit
                clientWorkingSetBytes = $process.WorkingSet64
                nativeRunnerPrivateBytes = [long](($runtime | Where-Object ProcessName -eq 'llama-server' | Measure-Object PrivateMemorySize64 -Sum).Sum)
                wslPrivateBytes = [long](($runtime | Where-Object ProcessName -eq 'vmmemWSL' | Measure-Object PrivateMemorySize64 -Sum).Sum)
            } | ConvertTo-Json -Compress | Add-Content -LiteralPath "$trace/resources.jsonl"
            if ($timer.Elapsed.TotalSeconds -ge $TimeoutSeconds) {
                $timedOut = $true
                $process.Kill($true)
                $process.WaitForExit()
                break
            }
        }
        $outputCopy.GetAwaiter().GetResult() | Out-Null
        $errorCopy.GetAwaiter().GetResult() | Out-Null
        $code = $process.ExitCode
    } finally {
        $process.Dispose()
        $stderr.Dispose()
        $stdout.Dispose()
    }
    $end = [DateTime]::UtcNow
    $serverLog = "$run/data/opencode/log/opencode.log"
    if (Test-Path -LiteralPath $serverLog) {
        Copy-Item -LiteralPath $serverLog -Destination "$trace/opencode.log"
    }
    $replayEpoch = if ($AcpPromptFile) {
        try {
            $resident = (Invoke-RestMethod 'http://127.0.0.1:11434/api/ps' -TimeoutSec 5).models |
                Where-Object digest -eq $activeModel.digest
            $resident.residency_epoch
        } catch { $null }
    }
    $sessionExport = @{ status = 'no-session' }
    $sessionId = $null
    foreach ($line in [IO.File]::ReadLines("$trace/run.stdout.jsonl")) {
        try { $event = ConvertFrom-Json -InputObject $line -ErrorAction Stop } catch { continue }
        $sessionId = if ($useAcp) { $event.message.result.sessionId } else { $event.sessionID }
        if ($sessionId -cmatch '^ses_[a-zA-Z0-9]+$') { break }
    }
    if ($sessionId -cmatch '^ses_[a-zA-Z0-9]+$') {
        $export = [Diagnostics.ProcessStartInfo]::new($exe)
        $export.WorkingDirectory = $workspace
        $export.UseShellExecute = $false
        $export.CreateNoWindow = $true
        $export.RedirectStandardOutput = $true
        $export.RedirectStandardError = $true
        foreach ($arg in @('session', 'export', '--standalone', '--sanitize', $sessionId)) {
            $export.ArgumentList.Add($arg)
        }
        try {
            $exportProcess = [Diagnostics.Process]::Start($export)
            try {
                $exportOutput = $exportProcess.StandardOutput.ReadToEndAsync()
                $exportError = $exportProcess.StandardError.ReadToEndAsync()
                if (-not $exportProcess.WaitForExit(30000)) {
                    $exportProcess.Kill($true)
                    $exportProcess.WaitForExit()
                    throw 'Sanitized session export timed out.'
                }
                $exportError.GetAwaiter().GetResult() | Set-Content -LiteralPath "$trace/session-export.stderr.txt"
                if ($exportProcess.ExitCode -ne 0) { throw "Sanitized session export exited $($exportProcess.ExitCode)." }
                $data = $exportOutput.GetAwaiter().GetResult()
                $parsed = ConvertFrom-Json -InputObject $data -Depth 100
                if ($parsed.info.id -cne $sessionId -or -not $parsed.messages.Count) {
                    throw 'The sanitized export does not contain the selected session.'
                }
                $data | Set-Content -LiteralPath "$trace/session-sanitized.json"
                $sessionExport = @{ status = 'saved'; session = $sessionId; messages = $parsed.messages.Count }
            } finally { $exportProcess.Dispose() }
        } catch {
            $sessionExport = @{ status = 'failed'; session = $sessionId; error = $_.Exception.Message }
        }
    }
    @{
        beginUtc = $begin.ToString('o')
        endUtc = $end.ToString('o')
        exitCode = $code
        workspace = $workspace
        timedOut = $timedOut
        acp = $useAcp
        acpPromptReplay = [bool]$AcpPromptFile
        executable = $exe
        sanitizedSessionExport = $sessionExport
        residencyEpochAtStart = $activeModel.residency_epoch
        residencyEpochAfterReplay = $replayEpoch
        candidate = $Candidate.IsPresent
        workspaceToolFilter = ($Candidate.IsPresent -or $WorkspaceToolFilter.IsPresent)
        candidateSeed = $CandidateSeed
        completionGuidance = $CompletionGuidance.IsPresent
        editRecoveryGuidance = $EditRecoveryGuidance.IsPresent
        commandGuidance = $CommandGuidance.IsPresent
        workspaceVerification = $WorkspaceVerification.IsPresent
        inventoryBoundarySmoke = $InventoryBoundarySmoke.IsPresent
        broadcastBoundarySmoke = $BroadcastBoundarySmoke.IsPresent
        usageBoundarySmoke = $UsageBoundarySmoke.IsPresent
        readOnlyFirstTurn = $ReadOnlyFirstTurn.IsPresent
        instructionSha256 = (Get-FileHash -LiteralPath "$config/AGENTS.md").Hash
        reservationContract = $ReservationContract.IsPresent
        timeWindowsContract = $TimeWindowsContract.IsPresent
        shippingContract = $ShippingContract.IsPresent
        matchRunnerContext = $MatchRunnerContext.IsPresent
        qualityParserOverlay = $QualityParserOverlay.IsPresent
        workspaceMutation = $WorkspaceMutation.IsPresent
        guardianStructuredOutput = $GuardianStructuredOutput.IsPresent
        guardianDesktopDenial = $GuardianDesktopDenial.IsPresent
        impeccableBrowser = $ImpeccableBrowser.IsPresent
        eccProjectMemory = $EccProjectMemory.IsPresent
        profileContext = $profile.providers.ollama.models[$activeModel.name].limit.context
        context = $activeModel.context_length
        digest = $activeModel.digest
    } | ConvertTo-Json | Set-Content -LiteralPath "$trace/run.json"
    exit $code
} finally {
    if ($ownsLock) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
