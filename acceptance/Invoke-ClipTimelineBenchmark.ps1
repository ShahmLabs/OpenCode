[CmdletBinding()]
param(
    [string] $OutputRoot = 'D:/AI/OpenCode-FineTuning',
    [ValidateSet('clip-timeline', 'shortcut-registry', 'material-ledger')]
    [string] $Case = 'clip-timeline',
    [int] $Seed = 3407,
    [switch] $Reverse
)

$ErrorActionPreference = 'Stop'
$gateway = 'http://127.0.0.1:11434'
$digest = 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b'
$context = 131072
$image = 'node@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb'
$runner = (Invoke-RestMethod "$gateway/api/ps" -NoProxy -TimeoutSec 5).models |
    Where-Object { $_.digest -ceq $digest -and $_.context_length -eq $context -and $_.device -ceq 'CUDA0' }
if (!$runner -or !$runner.residency_epoch) { throw 'The pinned 128K CUDA model must already be resident.' }

$fixture = Get-Content -LiteralPath "$PSScriptRoot/held-out/$Case.mjs" -Raw
$task = Get-Content -LiteralPath "$PSScriptRoot/held-out/$Case-prompt.md" -Raw
$check = (Resolve-Path -LiteralPath "$PSScriptRoot/verification/held-out-$Case.test.mjs").Path
$prefix = if ($Case -eq 'clip-timeline') { 'clip-contract' } else { $Case }
$report = (New-Item -ItemType Directory -Path (Join-Path $OutputRoot ($prefix + '-' + (Get-Date -Format 'yyyyMMdd-HHmmss')))).FullName
$variants = if ($Reverse) { 'boundary-review', 'control' } else { 'control', 'boundary-review' }
$outcomes = foreach ($variant in $variants) {
    $target = (New-Item -ItemType Directory -Path "$report/$variant").FullName
    $guidance = if ($variant -eq 'boundary-review') {
        if ($Case -eq 'clip-timeline') {
            'Before reusing validation logic, list the assumptions of each public interface. Share only the checks whose preconditions agree. Check the finished code against each interface independently.'
        } else {
            'Before finalizing, mentally check one input that both interfaces accept, one that only the import interface may repair, and one that both must reject. Trace each through the finished code and check failure behavior separately from successful output.'
        }
    }
    $prompt = "$task`n$guidance`nCurrent module:`n``````javascript`n$fixture`n``````"
    $request = @{
        model = $runner.name
        stream = $false
        think = $false
        options = @{ temperature = 0; seed = $Seed; num_ctx = $context; num_predict = 1200 }
        messages = @(@{ role = 'user'; content = $prompt })
    } | ConvertTo-Json -Depth 8 -Compress
    Set-Content -LiteralPath "$target/request.json" -Value $request -Encoding utf8NoBOM
    $reply = Invoke-RestMethod "$gateway/api/chat" -NoProxy -Method Post -ContentType 'application/json' -Body $request -TimeoutSec 100
    $reply | ConvertTo-Json -Depth 18 | Set-Content -LiteralPath "$target/reply.json" -Encoding utf8NoBOM
    $resident = (Invoke-RestMethod "$gateway/api/ps" -NoProxy -TimeoutSec 5).models |
        Where-Object { $_.digest -ceq $digest -and $_.context_length -eq $context -and $_.device -ceq 'CUDA0' }
    if ($resident.residency_epoch -ne $runner.residency_epoch) { throw 'The residency changed during the comparison.' }

    $code = [regex]::Match([string]$reply.message.content, '(?s)\A\s*```(?:javascript|js|mjs)?\s*\r?\n(.*?)\r?\n```\s*\z')
    $passed = 0
    $failed = 7
    $exit = $null
    if ($code.Success) {
        $file = "$target/$Case.mjs"
        Set-Content -LiteralPath $file -Value $code.Groups[1].Value -Encoding utf8NoBOM
        docker run --rm --pull never --network none --read-only --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --memory 512m --mount "type=bind,source=$file,target=/lab/$Case.mjs,readonly" --mount "type=bind,source=$check,target=/check.mjs,readonly" $image timeout -k 5 25 node --test --test-reporter=tap /check.mjs 1> "$target/verifier.tap" 2> "$target/verifier.stderr.txt"
        $exit = $LASTEXITCODE
        if ($exit -notin 0, 1) { throw "The verifier process failed for $variant with exit $exit." }
        $tap = Get-Content -LiteralPath "$target/verifier.tap" -Raw
        if ($tap -notmatch '(?m)^# pass (\d+)\s*$') { throw "Missing verifier totals for $variant." }
        $passed = [int]$Matches[1]
        if ($tap -notmatch '(?m)^# fail (\d+)\s*$') { throw "Missing verifier failures for $variant." }
        $failed = [int]$Matches[1]
        if ($passed + $failed -ne 7) { $passed = 0; $failed = 7 }
    }
    [pscustomobject]@{
        variant = $variant; passed = $passed; failed = $failed; verifierExit = $exit; extracted = $code.Success
        digest = $digest; context = $context; epoch = $runner.residency_epoch; doneReason = $reply.done_reason
        inputTokens = $reply.prompt_eval_count; outputTokens = $reply.eval_count
    }
}
$outcomes | ConvertTo-Json | Set-Content -LiteralPath "$report/comparison.json" -Encoding utf8NoBOM
$report
$outcomes
