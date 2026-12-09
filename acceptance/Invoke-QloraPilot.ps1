[CmdletBinding(DefaultParameterSetName = 'Train')]
param(
    [Parameter(ParameterSetName = 'Train')]
    [ValidateRange(1, 20)]
    [int] $Steps = 1,
    [Parameter(ParameterSetName = 'Train')]
    [switch] $Packed,
    [Parameter(ParameterSetName = 'Train')]
    [ValidateSet(1, 2)]
    [int[]] $Microbatch,
    [Parameter(Mandatory, ParameterSetName = 'Evaluate')]
    [string] $EvaluateAdapter,
    [Parameter(ParameterSetName = 'Evaluate')]
    [ValidateSet(4096, 65536, 131072)]
    [int] $Context = 131072,
    [Parameter(Mandatory, ParameterSetName = 'Recovery')]
    [switch] $ReleaseOnly,
    [string] $PilotRoot = 'D:/AI/OpenCode-FineTuning'
)

$ErrorActionPreference = 'Stop'
$awacPython = 'D:/AI/AWAC-MCP/.venv/Scripts/python.exe'
$privateDirectory = Join-Path $env:LOCALAPPDATA 'OpenCode-FineTuning'
$leaseFile = Join-Path $privateDirectory 'awac-training-lease.xml'
$pipeClient = @'
import json
import sys
sys.path.insert(0, r"C:\Program Files\AWAC")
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

function Restore-Awac([Security.SecureString] $Lease) {
    $status = Invoke-Awac 'status'
    if ($status.mode -eq 'training') {
        if (!$Lease) { throw 'AWAC holds a lease that this launcher cannot release.' }
        $token = [PSCredential]::new('AWAC', $Lease).GetNetworkCredential().Password
        Invoke-Awac 'release' $token | Out-Null
        $status = Invoke-Awac 'status'
    }
    if ($status.mode -notin @('maintenance', 'normal') -or $status.target -or !$status.ready) {
        throw 'AWAC has yet to confirm a safe state for restoring Normal.'
    }
    if ($status.mode -ne 'normal') { Invoke-Awac 'normal' | Out-Null }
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
    if ($Packed -or $EvaluateAdapter) {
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
    $linuxRoot = & wsl.exe -d kali-linux --exec wslpath -a $root.Replace('\', '/')
    if ($LASTEXITCODE -or !$linuxRoot) { throw 'Failed to resolve the WSL pilot path.' }
    $status = Invoke-Awac 'status'
    if ($status.mode -ne 'normal' -or $status.target -or !$status.ready) {
        throw 'Start the pilot from verified AWAC Normal mode.'
    }
    $linuxCheckpoint = "$linuxRoot/checkpoint-qwen38-nf4"
    $pilotKind = 'control'
    $runtime = 'exec env UNSLOTH_DISABLE_STATISTICS=1 PYTHONUNBUFFERED=1 timeout -k 20 900 ./train/bin/python -B "$@"'
    $training = 'cd "$HOME/.local/share/opencode-qlora" && ' + $runtime
    if ($EvaluateAdapter) {
        $adapter = Get-Item -LiteralPath $EvaluateAdapter
        $runner = 'C:/Program Files/AWAC/state/native-residency/runtime/llama-server.exe'
        $benchmark = Get-Item -LiteralPath "$root/pilot/verification/compare-packed-adapter.py"
        if (!(Test-Path -LiteralPath $runner -PathType Leaf)) { throw 'The native runner is missing.' }
    } elseif ($Packed) {
        $pilotKind = 'packed'
        $packedPath = 'test -d "$HOME/.local/share/opencode-qlora/packed-transformers-5.18.0/transformers" && exec wslpath -a "$1"'
        $linuxCheckpoint = & wsl.exe -d kali-linux --exec bash -c $packedPath 'packed' $checkpoint.FullName.Replace('\', '/')
        if ($LASTEXITCODE -or !$linuxCheckpoint) { throw 'Check the WSL GGUF path and Transformers 5.18.0 overlay.' }
        $training = 'cd "$HOME/.local/share/opencode-qlora" && export PYTHONPATH="$PWD/packed-transformers-5.18.0" && ' + $runtime
    }
    $requestedBatches = if ($Microbatch) { $Microbatch } else { @($null) }
    $lease = $null
    try {
        Invoke-Awac 'maintenance' | Out-Null
        $receipt = Invoke-Awac 'acquire'
        if (!$receipt.token) { throw 'AWAC did not return a release token.' }
        $lease = ConvertTo-SecureString -String $receipt.token -AsPlainText -Force
        $lease | Export-Clixml -LiteralPath $leaseFile
        $status = Invoke-Awac 'status'
        if ($status.mode -ne 'training' -or !$status.ready) { throw 'Training mode is unverified.' }
        if ($EvaluateAdapter) {
            $report = Join-Path $root ('adapter-comparison-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
            & $awacPython -B $benchmark.FullName $runner $checkpoint.FullName $adapter.FullName $report --context $Context
            if ($LASTEXITCODE) { throw "Adapter comparison failed. See $report." }
            return
        }
        foreach ($batch in @($requestedBatches)) {
            $run = "$pilotKind-pilot-" + (Get-Date -Format 'yyyyMMdd-HHmmss')
            $log = Join-Path $root "$run.log"
            $arguments = @('-d', 'kali-linux', '--exec', 'bash', '-c', $training, 'pilot',
                "$linuxRoot/pilot/run-qlora-pilot.py", $linuxCheckpoint, "$linuxRoot/$run", '--steps', $Steps)
            if ($Packed) { $arguments += '--packed' }
            if ($batch) { $arguments += @('--microbatch', $batch) }
            & wsl.exe @arguments 2>&1 | Tee-Object -FilePath $log
            if ($LASTEXITCODE) { throw "Pilot failed. See $log." }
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
