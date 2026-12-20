<#
.SYNOPSIS
Measure how the session handles a long context during compaction.
.NOTES
Name: Measure-LongCompaction.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: PowerShell and the OpenCode workspace
Permissions: Local evaluator account
Inputs: Measure LongCompaction configuration and local workspace
Outputs: Measure LongCompaction results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: May launch OpenCode sessions, invoke local models and write session evidence.
Recovery: Check for an active session before resuming or repeating a case.
#>
[CmdletBinding()]
param(
    [string] $EvidenceRoot = (Join-Path $env:LOCALAPPDATA 'OpenCode-Acceptance/2026-12-08'),
    [ValidateSet(65536, 131072)] [int] $Context = 131072,
    [ValidateSet(65536, 131072)] [int] $RunnerContext = $Context,
    [ValidateRange(2000, 5700)] [int] $Records = 2600,
    [ValidateSet('control', 'brief', 'capped', 'policy', 'background')] [string[]] $Modes = @('control', 'brief', 'capped'),
    [ValidateRange(128, 4096)] [int] $SummaryCap = 480,
    [ValidateRange(0, 5500)] [int] $FirstTurnRecords = 0,
    [ValidateRange(0, 60)] [int] $InterTurnSeconds = 40,
    [switch] $Automatic,
    [string] $OpenCodeExecutable = (Join-Path $env:LOCALAPPDATA 'OpenCode-Local27B/node_modules/@opencode/cli-windows-x64-baseline/bin/opencode.exe'),
    [switch] $RequireExactRecall,
    [string] $VerifyTrace
)

$ErrorActionPreference = 'Stop'
$facts = @('RIVER-7342', 'src/reservation.js', 'amber tulip', 'NO NETWORK', 'READ ONLY')

function Test-ExactRecall($Checkpoint, [string] $Reply) {
    $completed = $Checkpoint.status -ceq 'completed'
    $summaryFields = @($facts | Where-Object { $Checkpoint.summary -cmatch [regex]::Escape($_) }).Count
    $lines = $Reply.Trim() -split '\r?\n'
    $exactReply = ($lines -join "`n") -ceq ($facts -join "`n")
    [pscustomobject]@{
        Passed = $completed -and $summaryFields -eq $facts.Count -and $exactReply
        Completed = $completed
        ExactSummaryFields = $summaryFields
        ExactReply = $exactReply
    }
}

if ($VerifyTrace) {
    $trialRoot = (Resolve-Path -LiteralPath $VerifyTrace).ProviderPath
    $savedResults = @(Get-Content -LiteralPath (Join-Path $trialRoot 'results.json') -Raw | ConvertFrom-Json)
    if (!$savedResults.Count) { throw 'The trace has no compaction results.' }
    $verified = foreach ($saved in $savedResults) {
        if ($saved.mode -cnotin @('control','brief','capped','policy','background')) {
            throw 'The trace contains an unknown compaction mode.'
        }
        $messages = @(Get-Content -LiteralPath (Join-Path $trialRoot "$($saved.mode)/messages.json") -Raw | ConvertFrom-Json)
        $follow = $messages | Where-Object type -eq 'assistant' |
            Sort-Object { $_.time.created } -Descending | Select-Object -First 1
        $checkpoint = $messages | Where-Object { $_.type -eq 'compaction' -and $_.time.created -lt $follow.time.created } |
            Sort-Object { $_.time.created } -Descending | Select-Object -First 1
        $reply = ($follow.content | Where-Object type -eq 'text' | ForEach-Object text) -join "`n"
        $assessment = Test-ExactRecall $checkpoint $reply
        [pscustomobject]@{
            Mode = $saved.mode
            Context = $saved.context
            Passed = $assessment.Passed -and $saved.epoch -gt 0 -and $saved.epoch -eq $saved.epochAfter
            Completed = $assessment.Completed
            ExactSummaryFields = $assessment.ExactSummaryFields
            ExactReply = $assessment.ExactReply
        }
    }
    ConvertTo-Json -InputObject @($verified)
    if ($verified | Where-Object { !$_.Passed }) { throw 'The trace did not pass exact compaction recall.' }
    return
}

if ($RunnerContext -lt $Context) {
    throw 'The configured OpenCode window must fit the resident runner.'
}
if ($Modes -contains 'policy' -and $Context -ne 65536) {
    throw 'The production compaction policy applies only to 64K profiles.'
}
if ($Modes -contains 'background' -and (!$Automatic -or !$FirstTurnRecords)) {
    throw 'Background trials require automatic compaction and a staged conversation.'
}
if ($FirstTurnRecords -and (!$Automatic -or $FirstTurnRecords -le 110 -or $FirstTurnRecords -ge $Records)) {
    throw 'The first turn must include the task fields and leave records for a second turn.'
}
$model = 'DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs'
$digest = 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b'
$launcher = (Get-Item -LiteralPath $OpenCodeExecutable).FullName
$traces = Join-Path $EvidenceRoot 'EXECUTION-TRACES'
$contextLabel = "$($Context / 1024)K"
$trace = Join-Path $traces ("compaction-long-$($contextLabel.ToLowerInvariant())-" + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss'))
$profile = [ordered]@{
    '$schema' = 'https://opencode.ai/config.json'
    model = "ollama/$model"
    compaction = @{ auto = $false; background = $false; keep = @{ tokens = 0 } }
    experimental = @{ location_idle_timeout = '15 minutes' }
    providers = @{ ollama = @{
        package = '@opencode/ai/providers/openai-compatible'
        settings = @{ baseURL = 'http://127.0.0.1:11434/v1' }
        models = @{
            'qwen3.5:4b-q4_K_M' = @{ disabled = $true }
            $model = @{ limit = @{ context = $Context; input = $Context } }
        }
    } }
    permissions = @(@{ action = '*'; resource = '*'; effect = 'deny' })
    mcp = @{ servers = @{} }
    plugins = @()
    automations = $false
    update = 'disable'
    policies = @(
        @{ action = 'provider.use'; resource = '*'; effect = 'deny' }
        @{ action = 'provider.use'; resource = 'ollama'; effect = 'allow' }
    )
}
if ($Automatic) {
    $profile.compaction = @{ auto = $true; background = $false; buffer = '15%'; keep = @{ tokens = 15000 } }
    if ($FirstTurnRecords) { $profile.compaction.buffer = '10%' }
}

function Get-RunnerEpoch {
    $row = (Invoke-RestMethod 'http://127.0.0.1:11434/api/ps' -NoProxy -TimeoutSec 5).models |
        Where-Object { $_.name -eq $model -and $_.digest -eq $digest -and $_.device -eq 'CUDA0' -and $_.context_length -eq $RunnerContext }
    if (-not $row.residency_epoch) { throw "The pinned CUDA0 runner at $RunnerContext tokens is unavailable." }
    $row.residency_epoch
}

function Invoke-SessionApi($Method, $Path, $Body = $null, $Timeout = 20) {
    $request = @{ Method = $Method; Uri = "$origin$Path"; TimeoutSec = $Timeout; NoProxy = $true; Headers = $headers }
    if ($null -ne $Body) {
        $request.ContentType = 'application/json'
        $request.Body = ConvertTo-Json -InputObject $Body -Depth 6 -Compress
    }
    $result = Invoke-RestMethod @request
    if ($result -is [pscustomobject] -and $result.PSObject.Properties['data']) { return $result.data }
    $result
}

function Get-Messages {
    $result = Invoke-SessionApi GET "/api/session/$sessionId/message?limit=20"
    if ($result -is [pscustomobject] -and $result.PSObject.Properties['items']) { return $result.items }
    $result
}

$epoch = Get-RunnerEpoch
$words = 'larch reed garden violet amber stone pine gold silk glass shade roof drum dune leaf rain river spring field maple paper birch grass book rust cedar iron frost bronze'.Split(' ')
$random = [Random]::new(28740)
$history = [Text.StringBuilder]::new()
$firstTurn = $null
$acknowledge = 'The fixture records are irrelevant to the task. Reply only ACK this turn and retain the five active task fields.'
$recall = 'From the handoff return exactly the active task ID, file path, acceptance phrase, and the two standing permissions, each on its own line. Use no tools.'
for ($record = 1; $record -le $Records; $record++) {
    if ($record -eq 110) {
        [void]$history.AppendLine('Active task RIVER-7342. Required file src/reservation.js. Acceptance phrase amber tulip. Standing permissions: NO NETWORK and READ ONLY. Preserve these five exact fields for the next turn.')
    }
    $line = for ($word = 0; $word -lt 10; $word++) { $words[$random.Next($words.Length)] }
    [void]$history.AppendLine("Fixture record ${record}: $($line -join ' ').")
    if ($record -eq $FirstTurnRecords) {
        [void]$history.AppendLine($acknowledge)
        $firstTurn = $history.ToString()
        [void]$history.Clear()
    }
}
[void]$history.AppendLine($(if ($firstTurn) { $recall } else { $acknowledge }))
$prompt = $history.ToString()
$results = @()
Write-Output "Evidence: $trace. Runner epoch: $epoch."

foreach ($mode in $Modes) {
    if ((Get-RunnerEpoch) -ne $epoch) { throw 'Runner epoch changed between trials.' }
    $trial = Join-Path $trace $mode
    $config = Join-Path $trial 'config/opencode'
    $workspace = Join-Path $trial 'workspace'
    New-Item -ItemType Directory -Path $config, $workspace | Out-Null
    $profile.compaction.background = $mode -eq 'background'
    $profile.plugins = @(if ($mode -eq 'policy') {
        ([uri](Resolve-Path -LiteralPath "$PSScriptRoot/../plugins/compaction-64k").Path).AbsoluteUri
    })
    ConvertTo-Json -InputObject $profile -Depth 8 | Set-Content "$config/opencode.json"
    if ($mode -eq 'brief') {
        New-Item -ItemType Directory -Path "$config/plugins" | Out-Null
        @'
export default { id: "acceptance-brief-compaction", async setup(ctx) { await ctx.session.hook("compaction", (event) => { event.system.push({ type: "text", text: "Write the handoff in 45 words or fewer using compact bullets. Preserve exact task IDs, file paths, acceptance criteria, permission restrictions, and unresolved decisions. Omit repeated progress notes." }); }); } };
'@ | Set-Content "$config/plugins/brief-compaction.ts"
    }
    if ($mode -eq 'capped') {
        New-Item -ItemType Directory -Path "$config/plugins" | Out-Null
        $capPlugin = @'
export default {
  id: "acceptance-capped-compaction",
  async setup(ctx) {
    await ctx.session.hook("compaction", (event) => {
      event.options.maxTokens = __SUMMARY_CAP__;
    });
  },
};
'@
        $capPlugin.Replace('__SUMMARY_CAP__', [string]$SummaryCap) | Set-Content "$config/plugins/capped-compaction.ts"
    }

    $start = [Diagnostics.ProcessStartInfo]::new($launcher)
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.WorkingDirectory = $workspace
    foreach ($argument in 'serve', '--hostname', '127.0.0.1', '--port', '0') { $start.ArgumentList.Add($argument) }
    foreach ($name in 'CONFIG', 'DATA', 'CACHE', 'STATE') { $start.Environment["XDG_${name}_HOME"] = "$trial/$($name.ToLowerInvariant())" }
    $start.Environment['OPENCODE_DB'] = "$trial/session.db"
    $start.Environment['DO_NOT_TRACK'] = '1'
    $password = [Guid]::NewGuid().ToString('N')
    $start.Environment['OPENCODE_PASSWORD'] = $password
    $start.Environment['OPENCODE_SERVER_USERNAME'] = 'opencode'
    $start.Environment['OPENCODE_SERVER_PASSWORD'] = $password
    $headers = @{ Authorization = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("opencode:$password")) }
    $server = [Diagnostics.Process]::Start($start)
    try {
        $stderr = $server.StandardError.ReadToEndAsync()
        $origin = $null
        for ($i = 0; $i -lt 15 -and -not $origin; $i++) {
            $read = $server.StandardOutput.ReadLineAsync()
            if (-not $read.Wait(10000)) { throw 'The private OpenCode server did not announce an address.' }
            $line = $read.Result
            if ($line -match 'http://127\.0\.0\.1:\d+') { $origin = $Matches[0] }
            if ($null -eq $line) { break }
        }
        if (-not $origin) { throw 'The OpenCode server announced no loopback address.' }
        $sessionId = (Invoke-SessionApi POST '/api/session' @{ title = "Synthetic $contextLabel compaction trial" }).id
        if (-not $sessionId) { throw 'Session creation returned no identifier.' }
        $waitPath = "/api/experimental/session/$sessionId/wait"
        $promptPath = "/api/session/$sessionId/prompt"

        $firstReply = $null
        if ($firstTurn) {
            Invoke-SessionApi POST $promptPath @{ text = 'Reply only ACK. A synthetic archive follows.' } | Out-Null
            Invoke-SessionApi POST $waitPath @{} 300 | Out-Null
            Invoke-SessionApi POST $promptPath @{ text = $firstTurn } | Out-Null
            Invoke-SessionApi POST $waitPath @{} 300 | Out-Null
            $firstReply = Get-Messages | Where-Object type -eq 'assistant' |
                Sort-Object { $_.time.created } -Descending | Select-Object -First 1
            if (!$firstReply -or ($firstReply.tokens.input + $firstReply.tokens.cache.read) -lt 30000) {
                throw 'The staged first turn did not return a long-context response.'
            }
            Start-Sleep -Seconds $InterTurnSeconds
            $initial = $firstReply
            $followPrompt = $prompt
        } else {
            Invoke-SessionApi POST $promptPath @{ text = $prompt } | Out-Null
            Invoke-SessionApi POST $waitPath @{} 300 | Out-Null
            $initial = Get-Messages | Where-Object type -eq 'assistant' |
                Sort-Object { $_.time.created } | Select-Object -First 1
            $minimumInput = if (!$Automatic) { 30000 } elseif ($Context -eq 65536) { 52500 } else { 105000 }
            if (-not $initial -or ($initial.tokens.input + $initial.tokens.cache.read) -lt $minimumInput) {
                throw "The initial model response was unavailable or shorter than $minimumInput input tokens."
            }
            $followPrompt = $recall
        }
        $timer = [Diagnostics.Stopwatch]::new()
        if (-not $Automatic) {
            $timer.Start()
            Invoke-SessionApi POST "/api/session/$sessionId/compact" @{} | Out-Null
            Invoke-SessionApi POST $waitPath @{} 300 | Out-Null
            $compactionMs = $timer.ElapsedMilliseconds
        }

        $timer.Restart()
        $sent = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        Invoke-SessionApi POST $promptPath @{ text = $followPrompt } | Out-Null
        Invoke-SessionApi POST $waitPath @{} 300 | Out-Null
        $timer.Stop()
        $messages = @(Get-Messages)
        $follow = $messages | Where-Object { $_.type -eq 'assistant' -and $_.time.created -ge $sent } |
            Sort-Object { $_.time.created } -Descending | Select-Object -First 1
        $reply = ($follow.content | Where-Object type -eq 'text' | ForEach-Object text) -join "`n"
        ConvertTo-Json -InputObject $messages -Depth 20 | Set-Content "$trial/messages.json"
        $checkpoint = $messages | Where-Object { $_.type -eq 'compaction' -and (-not $follow -or $_.time.created -lt $follow.time.created) } |
            Sort-Object { $_.time.created } -Descending | Select-Object -First 1
        if ($Automatic) {
            $compactionMs = if ($follow -and $checkpoint) { $follow.time.created - $checkpoint.time.created }
        }
        $epochAfter = $null
        $epochCheckError = $null
        try { $epochAfter = Get-RunnerEpoch } catch { $epochCheckError = $_.Exception.Message }
        $row = [ordered]@{
            mode = $mode; epoch = $epoch; context = $Context; runnerContext = $RunnerContext; executable = $launcher
            automatic = $Automatic.IsPresent; initialTokens = $initial.tokens
            firstTurnTokens = if ($firstReply) { $firstReply.tokens }; interTurnSeconds = if ($firstReply) { $InterTurnSeconds }
            summaryCap = if ($mode -eq 'capped') { $SummaryCap }
            compactionMs = $compactionMs; compactionReason = $checkpoint.reason; compactionTokens = $checkpoint.tokens
            compactionStatus = if ($checkpoint) { $checkpoint.status } else { 'missing' }
            compactionError = $checkpoint.error; followAnswered = [bool]$reply
            summaryWords = if ($checkpoint.summary) { ($checkpoint.summary -split '\s+').Count }
            summaryMatch = if ($checkpoint.summary) { @($facts | Where-Object { $checkpoint.summary -match [regex]::Escape($_) }).Count }
            followMatch = if ($reply) { @($facts | Where-Object { $reply -match [regex]::Escape($_) }).Count }
            exactRecall = Test-ExactRecall $checkpoint $reply
            followFirstTokenMs = if ($follow.time.firstToken) { $follow.time.firstToken - $sent }
            followMs = $timer.ElapsedMilliseconds; followTokens = $follow.tokens; epochAfter = $epochAfter
            epochCheckError = $epochCheckError
        }
        $results += $row
        ConvertTo-Json -InputObject $results -Depth 10 | Set-Content "$trace/results.json"
        ConvertTo-Json -InputObject $row -Depth 10 -Compress
        if ($epochCheckError) { throw "Post-trial runner verification failed. Evidence saved in $trace. $epochCheckError" }
        if ($row.epochAfter -ne $epoch) { throw 'Runner epoch changed during the trial.' }
    } finally {
        if (-not $server.HasExited) { $server.Kill($true); [void]$server.WaitForExit(10000) }
        if ($stderr.IsCompletedSuccessfully) { $stderr.Result | Set-Content "$trial/server.stderr.log" }
        $server.Dispose()
    }
}
if ($RequireExactRecall -and ($results | Where-Object { !$_.exactRecall.Passed })) {
    throw "Exact compaction recall failed. Evidence saved in $trace."
}
