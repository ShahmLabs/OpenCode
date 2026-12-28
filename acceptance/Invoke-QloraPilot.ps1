<#
.SYNOPSIS
Coordinate the local adapter training and evaluation pilot.
.DESCRIPTION
Check local model artifacts and AWAC availability, acquire the training lease and run the selected training or evaluation mode. Release the lease in the cleanup path.
.PARAMETER PilotRoot
Pilot files and run outputs. Defaults to D:\AI\OpenCode\FineTuning.
.PARAMETER Steps
Training steps per run, from 1 to 20. Defaults to 1.
.PARAMETER ReleaseOnly
Recover a saved training lease without starting a new run.
.EXAMPLE
.\Invoke-QloraPilot.ps1 -Packed -Steps 1
.NOTES
Name: Invoke-QloraPilot.ps1
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Manual
Trigger: Developer or acceptance runner
Parameters: Train by default with the configured batch size. Adapter evaluation uses a 131072-token context by default. Comparison and recovery switches default to off.
Dependencies: PowerShell, AWAC MCP Python and controller, WSL for training and the local llama-server for evaluation
Permissions: Local evaluator account with access to the controller, checkpoint, lease directory and pilot outputs
Inputs: Pilot configuration, model weights and synthetic examples
Outputs: Adapter artifacts and evaluation evidence
Logging: Console diagnostics, training logs under PilotRoot and evaluation reports
ExitCodes: Returns normally on success. Throws on failed preflight or runner errors.
SideEffects: Requests AWAC maintenance, saves an encrypted lease locally and may write adapter and benchmark outputs.
Recovery: Check the GPU is idle and use -ReleaseOnly if the launcher reports a saved lease.
#>
[CmdletBinding(DefaultParameterSetName = 'Train')]
param(
    [Parameter(ParameterSetName = 'Train')]
    [ValidateRange(1, 20)]
    [int] $Steps = 1,
    [Parameter(ParameterSetName = 'Train')]
    [switch] $Packed,
    [Parameter(ParameterSetName = 'Train')]
    [switch] $CompareQueryValue,
    [Parameter(ParameterSetName = 'Train')]
    [ValidateSet(1, 2)]
    [int[]] $Microbatch,
    [Parameter(Mandatory, ParameterSetName = 'Evaluate')]
    [string] $EvaluateAdapter,
    [Parameter(ParameterSetName = 'Evaluate')]
    [ValidateSet(4096, 65536, 131072)]
    [int] $Context = 131072,
    [Parameter(ParameterSetName = 'Evaluate')]
    [switch] $EvaluateToolUse,
    [Parameter(ParameterSetName = 'Evaluate')]
    [switch] $EvaluateWorkflowCoding,
    [Parameter(ParameterSetName = 'Evaluate')]
    [Parameter(ParameterSetName = 'Train')]
    [switch] $CompareMtp,
    [Parameter(ParameterSetName = 'Evaluate')]
    [switch] $MtpOnly,
    [Parameter(ParameterSetName = 'Evaluate')]
    [switch] $ShortMtpComparison,
    [Parameter(ParameterSetName = 'Evaluate')]
    [ValidateSet('q8_0', 'q4_0')]
    [string] $DraftKv,
    [Parameter(ParameterSetName = 'Evaluate')]
    [ValidateRange(1, 128)]
    [int] $DraftMicrobatch,
    [Parameter(ParameterSetName = 'Evaluate')]
    [switch] $CompareProjector,
    [Parameter(ParameterSetName = 'Evaluate')]
    [switch] $ProjectorWithoutMtp,
    [Parameter(ParameterSetName = 'Evaluate')]
    [switch] $CompareProjectorCache,
    [Parameter(ParameterSetName = 'Evaluate')]
    [string] $ValidateProjectorCache,
    [Parameter(Mandatory, ParameterSetName = 'PromptCache')]
    [string] $ComparePromptCache,
    [Parameter(Mandatory, ParameterSetName = 'Recovery')]
    [switch] $ReleaseOnly,
    [string] $PilotRoot = 'D:/AI/OpenCode/FineTuning'
)

$ErrorActionPreference = 'Stop'
if ($MtpOnly -and $CompareMtp) { throw 'Choose -CompareMtp or -MtpOnly.' }
if ($EvaluateWorkflowCoding -and (!$MtpOnly -or $Context -ne 131072 -or $DraftKv -or $CompareProjector)) {
    throw '-EvaluateWorkflowCoding requires -MtpOnly at 128K with the default draft cache and text-only fixtures.'
}
if ($ShortMtpComparison -and (!$MtpOnly -or $Context -ne 131072 -or $DraftKv -or $CompareProjector)) {
    throw '-ShortMtpComparison requires -MtpOnly at 128K with the default draft cache and text-only fixtures.'
}
if ($DraftKv -and !$MtpOnly) { throw '-DraftKv requires -MtpOnly and evaluates the base alone.' }
if ($DraftMicrobatch -and !$DraftKv) { throw '-DraftMicrobatch requires -DraftKv.' }
if ($CompareProjector -and (!$MtpOnly -or $DraftKv -or $Context -ne 131072)) {
    throw '-CompareProjector requires 128K -MtpOnly with the default F16 draft cache.'
}
if ($ProjectorWithoutMtp -and !$CompareProjector) { throw '-ProjectorWithoutMtp requires -CompareProjector.' }
if ($CompareProjectorCache -and !$CompareProjector) { throw '-CompareProjectorCache requires -CompareProjector.' }
if ($ValidateProjectorCache -and (!$CompareProjector -or $CompareProjectorCache -or $ProjectorWithoutMtp)) {
    throw '-ValidateProjectorCache requires just the MTP projector profile.'
}
if ($CompareMtp -and $PSCmdlet.ParameterSetName -eq 'Train' -and !$CompareQueryValue) {
    throw 'Training with MTP evaluation requires -CompareQueryValue.'
}
$awacPython = 'D:/Projects/LabMCP/.venv/Scripts/python.exe'
$privateDirectory = Join-Path $env:LOCALAPPDATA 'OpenCode-FineTuning'
$leaseFile = Join-Path $privateDirectory 'awac-training-lease.xml'
$pipeClient = @'
import json
import sys
sys.path.insert(0, r"C:\Program Files\HomeLab\AWAC\Controller")
from win_pipe import client
reply = client("AWAC-Production", json.load(sys.stdin), timeout=360)
if reply.get("ok") is not True:
    raise SystemExit("AWAC rejected the request.")
print(json.dumps(reply["result"]))
'@

function Invoke-Awac([string] $Action, [string] $Token) {
    $request = @{ action = $Action }
    if ($Token) { $request.token = $Token }
    $response = $request | ConvertTo-Json -Compress | & $awacPython -B -c $pipeClient
    if ($LASTEXITCODE) { throw "AWAC did not confirm $Action." }
    $response | ConvertFrom-Json
}

function Wait-AwacUpdateInterlock {
    $updateInterlock = 'D:/Docker/Maintenance/WUD-Custom-Updates/managed-update.lock'
    $updateWait = [Diagnostics.Stopwatch]::StartNew()
    while (Test-Path -LiteralPath $updateInterlock -PathType Leaf) {
        try {
            $probe = [IO.File]::Open($updateInterlock, 'Open', 'ReadWrite', 'None')
            $probe.Dispose()
            return
        } catch {
            $failure = $_.Exception.GetBaseException()
            if (($failure.HResult -band 0xffff) -ne 32) { throw }
            if ($updateWait.Elapsed.TotalSeconds -ge 120) {
                throw 'The AWAC update interlock is still held after two minutes.'
            }
            Start-Sleep -Seconds 2
        }
    }
}

function Restore-Awac([Security.SecureString] $Lease) {
    $status = Invoke-Awac 'status'
    if ($status.mode -eq 'training') {
        if (!$Lease) { throw 'AWAC holds a lease that this launcher cannot release.' }
        Wait-AwacUpdateInterlock
        $token = [PSCredential]::new('AWAC', $Lease).GetNetworkCredential().Password
        Invoke-Awac 'release' $token | Out-Null
        $status = Invoke-Awac 'status'
    }
    if ($status.mode -notin @('maintenance', 'normal') -or $status.target -or !$status.ready) {
        throw 'AWAC has yet to confirm a safe state for restoring Normal.'
    }
    if ($status.mode -ne 'normal') {
        Wait-AwacUpdateInterlock
        Invoke-Awac 'normal' | Out-Null
    }
    $status = Invoke-Awac 'status'
    if ($status.mode -ne 'normal' -or !$status.ready) {
        throw 'AWAC has yet to confirm Normal mode.'
    }
    if (Test-Path -LiteralPath $leaseFile) { Remove-Item -LiteralPath $leaseFile }
    Write-Output 'AWAC Normal mode restored.'
}

New-Item -ItemType Directory -Path $privateDirectory -Force | Out-Null
$lockPath = Join-Path $privateDirectory 'pilot.lock'
$lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
try {
    if ($ReleaseOnly) {
        if (!(Test-Path -LiteralPath $leaseFile -PathType Leaf)) {
            throw 'No training lease saved by this launcher.'
        }
        Restore-Awac (Import-Clixml -LiteralPath $leaseFile)
        return
    }
    if (Test-Path -LiteralPath $leaseFile) {
        throw 'A lease from an earlier run is saved. Use -ReleaseOnly before training again.'
    }
    $root = (Resolve-Path -LiteralPath $PilotRoot).ProviderPath
    $config = Get-Content -LiteralPath "$root/pilot/pilot-qlora.json" -Raw | ConvertFrom-Json
    $usePacked = $Packed -or $CompareQueryValue
    if ($usePacked -or $EvaluateAdapter -or $ComparePromptCache) {
        $checkpoint = Get-Item -LiteralPath $config.packedCheckpoint.file
        $expectedBytes = $config.packedCheckpoint.bytes
        $expectedHash = $config.packedCheckpoint.sha256
    } else {
        $checkpoint = Get-Item -LiteralPath "$root/checkpoint-qwen38-nf4/model.safetensors"
        $expectedBytes = $config.checkpoint.safetensorsBytes
        $expectedHash = $config.checkpoint.safetensorsSha256
    }
    if ($checkpoint.Length -ne $expectedBytes -or
        (Get-FileHash -LiteralPath $checkpoint.FullName).Hash -ne $expectedHash) {
        throw 'The pinned checkpoint failed verification.'
    }
    if ($CompareProjector -or $ComparePromptCache) {
        $projector = Get-Item -LiteralPath (Join-Path $checkpoint.DirectoryName 'mmproj-BF16.gguf')
        if ($projector.Length -ne 931145920 -or (Get-FileHash -LiteralPath $projector.FullName).Hash -ne
            'B0D8D89E9C9C90E0FB8CA74742D9D9BD7CC0F966A29B6F8C14227000EA6BD89E') {
            throw 'The pinned production projector failed verification.'
        }
    }
    if ($ValidateProjectorCache) {
        $ValidateProjectorCache = (Resolve-Path -LiteralPath $ValidateProjectorCache).ProviderPath
        if (!(Test-Path -LiteralPath $ValidateProjectorCache -PathType Container)) { throw 'The cache seed must be a directory.' }
    }
    if ($ComparePromptCache) {
        $ComparePromptCache = (Get-Item -LiteralPath $ComparePromptCache).FullName
        if (!(Test-Path -LiteralPath $ComparePromptCache -PathType Container) -or
            !(Get-ChildItem -LiteralPath $ComparePromptCache -File -Recurse | Select-Object -First 1)) {
            throw 'The cache comparison requires a readable saved CUDA cache.'
        }
    }
    if (!$ComparePromptCache) {
        $linuxRoot = & wsl.exe -d kali-linux --exec wslpath -a $root.Replace('\', '/')
        if ($LASTEXITCODE -or !$linuxRoot) { throw 'Failed to resolve the WSL pilot path.' }
    }
    $status = Invoke-Awac 'status'
    if ($status.mode -ne 'normal' -or $status.target -or !$status.ready) {
        throw 'Start the pilot from verified AWAC Normal mode.'
    }
    $linuxCheckpoint = "$linuxRoot/checkpoint-qwen38-nf4"
    $pilotKind = 'control'
    $runtime = 'exec env HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 UNSLOTH_DISABLE_STATISTICS=1 PYTHONUNBUFFERED=1 timeout -k 20 900 ./train/bin/python -B "$@"'
    $training = 'cd "$HOME/.local/share/opencode-qlora" && ' + $runtime
    if ($EvaluateAdapter -or $CompareQueryValue -or $ComparePromptCache) {
        $runner = 'C:/Program Files/HomeLab/AWAC/Controller/state/native-residency/runtime/llama-server.exe'
        $benchmark = if ($ComparePromptCache -or $ShortMtpComparison -or $EvaluateWorkflowCoding) {
            Get-Item -LiteralPath "$PSScriptRoot/model-evaluation/compare-packed-adapter.py"
        } else {
            Get-Item -LiteralPath "$root/pilot/verification/ComparePackedAdapter.py"
        }
        if (!(Test-Path -LiteralPath $runner -PathType Leaf)) { throw 'The native runner is missing.' }
    }
    if ($EvaluateToolUse -or $CompareQueryValue -or $CompareMtp -or $MtpOnly) {
        $toolFixtures = Get-Item -LiteralPath "$root/pilot/held-out/tool-use.json"
    }
    if ($EvaluateAdapter) {
        $adapter = Get-Item -LiteralPath $EvaluateAdapter
    } elseif ($usePacked) {
        $pilotKind = 'packed'
        $packedPath = 'test -d "$HOME/.local/share/opencode-qlora/packed-transformers-5.18.0/transformers" && exec wslpath -a "$1"'
        $linuxCheckpoint = & wsl.exe -d kali-linux --exec bash -c $packedPath 'packed' $checkpoint.FullName.Replace('\', '/')
        if ($LASTEXITCODE -or !$linuxCheckpoint) { throw 'Check the WSL GGUF path and Transformers 5.18.0 overlay.' }
        $training = 'cd "$HOME/.local/share/opencode-qlora" && export PYTHONPATH="$PWD/packed-transformers-5.18.0" && ' + $runtime
    }
    if ($CompareQueryValue) {
        $pilotKind = 'packed-qv'
        foreach ($file in 'llama-cpp-converter/convert_lora_to_gguf.py', 'packed-base-config/config.json') {
            if (!(Test-Path -LiteralPath "$root/$file" -PathType Leaf)) { throw "The local GGUF export requires $file." }
        }
    }
    $requestedBatches = if ($Microbatch) { $Microbatch } else { @($null) }
    Wait-AwacUpdateInterlock
    $lease = $null
    try {
        Invoke-Awac 'maintenance' | Out-Null
        $receipt = Invoke-Awac 'acquire'
        if (!$receipt.token) { throw 'AWAC did not return a release token.' }
        $lease = ConvertTo-SecureString -String $receipt.token -AsPlainText -Force
        $lease | Export-Clixml -LiteralPath $leaseFile
        $status = Invoke-Awac 'status'
        if ($status.mode -ne 'training' -or !$status.ready) { throw 'Training mode is unverified.' }
        if ($ComparePromptCache) {
            $report = Join-Path $root ('prompt-cache-comparison-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
            Write-Output $report
            & $awacPython -B $benchmark.FullName $runner $checkpoint.FullName $report --mtp-only `
                --projector $projector.FullName --compare-prompt-cache $ComparePromptCache
            if ($LASTEXITCODE) { throw "Prompt cache comparison failed. See $report." }
            return
        }
        if ($EvaluateAdapter) {
            $report = Join-Path $root ('adapter-comparison-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
            $arguments = @($runner, $checkpoint.FullName, $adapter.FullName, $report, '--context', $Context)
            if ($EvaluateToolUse -or $CompareMtp -or $MtpOnly) { $arguments += @('--tool-fixtures', $toolFixtures.FullName) }
            if ($CompareMtp) { $arguments += '--compare-mtp' }
            if ($MtpOnly) { $arguments += '--mtp-only' }
            if ($ShortMtpComparison) { $arguments += '--short-mtp-comparison' }
            if ($EvaluateWorkflowCoding) { $arguments += '--workflow-coding' }
            if ($DraftKv) { $arguments += @('--draft-kv', $DraftKv) }
            if ($DraftMicrobatch) { $arguments += @('--draft-microbatch', $DraftMicrobatch) }
            if ($CompareProjector) { $arguments += @('--projector', $projector.FullName) }
            if ($ProjectorWithoutMtp) { $arguments += '--projector-without-mtp' }
            if ($CompareProjectorCache) {
                $arguments += @('--projector-cache-seed', 'C:/Program Files/HomeLab/AWAC/Controller/state/native-residency/cuda-cache-27b')
            }
            if ($ValidateProjectorCache) { $arguments += @('--validate-projector-cache', $ValidateProjectorCache) }
            & $awacPython -B $benchmark.FullName @arguments
            if ($LASTEXITCODE) { throw "Adapter comparison failed. See $report." }
            return
        }
        foreach ($batch in @($requestedBatches)) {
            $run = "$pilotKind-pilot-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
            $log = Join-Path $root "$run.log"
            $arguments = @('-d', 'kali-linux', '--exec', 'bash', '-c', $training, 'pilot',
                "$linuxRoot/pilot/RunQLoRAPilot.py", $linuxCheckpoint, "$linuxRoot/$run", '--steps', $Steps)
            if ($usePacked) { $arguments += '--packed' }
            if ($CompareQueryValue) { $arguments += '--query-value' }
            if ($batch) { $arguments += @('--microbatch', $batch) }
            & wsl.exe @arguments 2>&1 | Tee-Object -FilePath $log
            if ($LASTEXITCODE) { throw "Pilot failed. See $log." }
            if ($CompareQueryValue) {
                & wsl.exe -d kali-linux --exec bash -c $training 'exporter' "$linuxRoot/llama-cpp-converter/convert_lora_to_gguf.py" "$linuxRoot/$run/adapter" --base "$linuxRoot/packed-base-config" --outfile "$linuxRoot/$run/adapter-f16.gguf" --outtype f16 2>&1 |
                    Tee-Object -FilePath "$root/$run/export.log"
                if ($LASTEXITCODE) { throw "GGUF export failed. See $root/$run/export.log." }
                $report = Join-Path $root "$run/comparison"
                $arguments = @($runner, $checkpoint.FullName, "$root/$run/adapter-f16.gguf", $report,
                    '--context', '131072', '--tool-fixtures', $toolFixtures.FullName)
                if ($CompareMtp) { $arguments += '--compare-mtp' }
                & $awacPython -B $benchmark.FullName @arguments
                if ($LASTEXITCODE) { throw "Adapter comparison failed. See $report." }
            }
        }
    } finally {
        try {
            Restore-Awac $lease
        } catch {
            if (Test-Path -LiteralPath $leaseFile) {
                Write-Warning 'The encrypted release token is saved. Retry with -ReleaseOnly after the GPU is idle.'
            }
            throw
        }
    }
} finally {
    $lock.Dispose()
}
