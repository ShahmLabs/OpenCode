<#
.SYNOPSIS
Measure prompt reuse in the 128K AWAC configuration.
.NOTES
Name: Measure-128KPromptCache.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Dependencies: PowerShell and the OpenCode workspace
Permissions: Local evaluator account
Inputs: Measure 128KPromptCache configuration and local workspace
Outputs: Measure 128KPromptCache results
Logging: Caller output and diagnostics
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the local check and may create evidence in the evaluation workspace.
Recovery: Preserve the failing output and repeat with the same inputs.
#>
[CmdletBinding()]
param([Parameter(Mandatory)] [string] $EvidenceFile)

$ErrorActionPreference = 'Stop'
$model = 'DavidAU/Qwen3.8-27B-Turbo-Fable-Cold-Fusion:iq4_xs'
$digest = 'b0ea21f0484288689102d58e3ac3f45528dd5b42441627b4cab1df027d6aa10b'
$url = 'http://127.0.0.1:11434'

function Get-ResidentEpoch {
    $active = (Invoke-RestMethod "$url/api/ps" -TimeoutSec 5 -NoProxy).models | Where-Object {
        $_.name -eq $model -and $_.digest -eq $digest -and $_.context_length -eq 131072 -and $_.device -eq 'CUDA0'
    }
    if (-not $active.residency_epoch) { throw 'The pinned CUDA0 128K runner is unavailable.' }
    $active.residency_epoch
}

function Get-MemorySample {
    $memory = Get-CimInstance Win32_PerfRawData_PerfOS_Memory -Property AvailableBytes,CommittedBytes,CommitLimit
    $runners = Get-Process -Name llama-server -ErrorAction SilentlyContinue
    [ordered]@{
        utc = [DateTime]::UtcNow.ToString('o')
        availableBytes = $memory.AvailableBytes
        committedBytes = $memory.CommittedBytes
        commitHeadroomBytes = $memory.CommitLimit - $memory.CommittedBytes
        nativeRunnerPrivateBytes = [long](($runners | Measure-Object PrivateMemorySize64 -Sum).Sum)
        nativeRunnerWorkingBytes = [long](($runners | Measure-Object WorkingSet64 -Sum).Sum)
    }
}

$epoch = Get-ResidentEpoch
$launcher = (Get-FileHash -LiteralPath 'C:/Program Files/HomeLab/AWAC/Controller/Start-AWACController.ps1').Hash
$records = [Collections.Generic.List[object]]::new()
$handler = [Net.Http.HttpClientHandler]::new()
$handler.UseProxy = $false
$http = [Net.Http.HttpClient]::new($handler)
$http.Timeout = [TimeSpan]::FromSeconds(60)
try {
    foreach ($batch in 'A','B','C','A') {
        if ((Get-ResidentEpoch) -ne $epoch) { throw 'The runner changed between requests.' }
        $expected = "READY-$batch"
        $rows = for ($i = 0; $i -lt 480; $i++) {
            'Batch {0} | item {1:D4} | warehouse fixture | count {2:D2} | reviewed' -f $batch, $i, ($i % 29)
        }
        $payload = @{
            model = $model; stream = $false; think = $false
            messages = @(@{role = 'user'; content = (($rows -join "`n") + "`nReply exactly with $expected and nothing else.")})
            options = @{temperature = 0; seed = 21; num_predict = 24}
        } | ConvertTo-Json -Depth 5 -Compress
        $sample = Get-MemorySample
        if ($sample.availableBytes -lt 1GB) { throw 'Physical memory is below the AWAC pressure floor.' }
        $entry = [ordered]@{batch = $batch; samples = [Collections.Generic.List[object]]::new()}
        $entry.samples.Add($sample)
        $records.Add($entry)
        $body = [Net.Http.StringContent]::new($payload, [Text.Encoding]::UTF8, 'application/json')
        $timer = [Diagnostics.Stopwatch]::StartNew()
        try {
            $pending = $http.PostAsync("$url/api/chat", $body)
            while (-not $pending.IsCompleted) {
                Start-Sleep -Milliseconds 1000
                $entry.samples.Add((Get-MemorySample))
            }
            $response = $pending.GetAwaiter().GetResult()
            try {
                $reply = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
                $entry.httpStatus = [int]$response.StatusCode
                $entry.promptTokens = $reply.prompt_eval_count
                $entry.prefillNs = $reply.prompt_eval_duration
                $entry.outputTokens = $reply.eval_count
                $entry.decodeNs = $reply.eval_duration
                $entry.matched = $reply.done -eq $true -and $reply.message.content.Trim() -ceq $expected
                if (-not $entry.matched) { throw "The request for batch $batch did not return its expected reply." }
            } finally {
                $response.Dispose()
            }
        } finally {
            $entry.wallSeconds = [math]::Round($timer.Elapsed.TotalSeconds, 3)
            $body.Dispose()
        }
    }
    if ((Get-ResidentEpoch) -ne $epoch) { throw 'The runner changed during the final request.' }
} finally {
    $http.Dispose()
    @{launcherHash = $launcher; residencyEpoch = $epoch; digest = $digest; context = 131072; requests = $records} |
        ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $EvidenceFile -Encoding utf8
}
