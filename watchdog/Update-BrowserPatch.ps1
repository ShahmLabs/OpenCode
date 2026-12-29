# Scheduled at the top of every hour as the interactive user.
#Requires -Version 7.3
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$install = Join-Path $env:LOCALAPPDATA 'Programs/ai.opencode.desktop'
$dll = Join-Path $install 'opencode-desktop.dll'
$root = [IO.Path]::GetFullPath("$PSScriptRoot/../../Runtime/BrowserPatch")
$patch = Join-Path $PSScriptRoot 'browser.patch'
if (!(Test-Path -LiteralPath $dll)) { return }
$metadata = Get-Content -Raw -LiteralPath "$install/install.json" | ConvertFrom-Json
if ($metadata.app_id -ne 'ai.opencode.desktop' -or $metadata.channel -ne 'stable') { return }
$version = (Get-Item -LiteralPath $dll).VersionInfo.ProductVersion
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Unexpected stable desktop version' }
$release = Join-Path $root $version
$ready = "$release/patched.dll"
$receipt = "$release/installed.json"
$file = Get-Item -LiteralPath $dll
if (Test-Path -LiteralPath $receipt) {
    $last = Get-Content -LiteralPath $receipt -Raw | ConvertFrom-Json
    if ($last.stamp -eq $file.LastWriteTimeUtc.Ticks -and $last.size -eq $file.Length) { return }
}
New-Item -ItemType Directory -Path $release -Force | Out-Null
$log = "$release/update.log"
function Write-PatchStatus($message) {
    Add-Content -LiteralPath $log -Value "$(Get-Date -Format o) $message"
}
function Test-BuildResources([int]$ramGiB, [int]$commitGiB, [int]$diskGiB) {
    $memory = Get-CimInstance Win32_OperatingSystem
    return ($memory.FreePhysicalMemory * 1KB) -gt ($ramGiB * 1GB) -and
        ($memory.FreeVirtualMemory * 1KB) -gt ($commitGiB * 1GB) -and
        [IO.DriveInfo]::new($root).AvailableFreeSpace -gt ($diskGiB * 1GB) -and
        [IO.DriveInfo]::new($install).AvailableFreeSpace -gt ($diskGiB * 1GB)
}
function Test-DesktopBusy {
    return [bool](Get-Process -Name opencode-desktop,opencode-update-helper-*,rune-update-helper-* -ErrorAction SilentlyContinue)
}
function Clear-BuildScratch([string]$directory) {
    $sourcePath = Join-Path $directory 'source'
    if (!(Test-Path -LiteralPath "$sourcePath/.git/browser-patch-scratch")) { return }
    $scratch = Get-Item -LiteralPath $sourcePath
    if ($scratch.FullName -eq $sourcePath -and !$scratch.LinkType -and !(Get-Item -LiteralPath $directory).LinkType) {
        Remove-Item -LiteralPath $scratch.FullName -Recurse -Force
    }
}
function Save-PatchReceipt {
    $item = Get-Item -LiteralPath $dll
    @{ stamp = $item.LastWriteTimeUtc.Ticks; size = $item.Length } | ConvertTo-Json | Set-Content -LiteralPath $receipt
    Write-PatchStatus "Verified patched stable $version"
    # Retire only verified copies from older successful installs.
    foreach ($old in Get-ChildItem -LiteralPath $root -Directory -Attributes !ReparsePoint) {
        if ($old.Name -notmatch '^\d+\.\d+\.\d+$' -or [version]$old.Name -ge [version]$version) { continue }
        Clear-BuildScratch $old.FullName
        $cached = Join-Path $old.FullName 'patched.dll'
        if (!(Test-Path -LiteralPath $cached)) { continue }
        $prior = Get-Content -LiteralPath "$($old.FullName)/build.json" -Raw | ConvertFrom-Json
        if ((Get-FileHash -LiteralPath $cached).Hash -eq $prior.patched) { Remove-Item -LiteralPath $cached }
    }
}
try {
    if (Test-Path -LiteralPath $ready) {
        if (Test-DesktopBusy) { return }
    } elseif (!(Test-BuildResources 4 10 16)) {
        Write-PatchStatus 'Waiting for RAM, commit capacity or disk space'
        return
    }
    $original = (Get-FileHash -LiteralPath $dll).Hash
    if (Test-Path -LiteralPath $ready) {
        $manifest = Get-Content -LiteralPath "$release/build.json" -Raw | ConvertFrom-Json
        $expected = $manifest.patched
        if ((Get-FileHash -LiteralPath $ready).Hash -ne $expected) { throw 'Cached build changed' }
        if ($original -eq $expected) { Save-PatchReceipt; return }
        if ($original -ne $manifest.stock) { throw 'Different stock library for this version. Leaving it untouched.' }
    }
    $signature = Get-AuthenticodeSignature -LiteralPath $dll
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notlike 'CN="Anomaly Innovations, Inc *') {
        throw 'Unrecognized desktop library. Leaving it untouched.'
    }
    if (!(Test-Path -LiteralPath $ready)) {
        $source = "$release/source"
        if ((Test-Path -LiteralPath "$release/build.log") -and (Get-Item -LiteralPath "$release/build.log").LastWriteTime -gt (Get-Date).AddHours(-6)) {
            Write-PatchStatus 'Previous build interrupted or failed. Deferring retry for six hours'
            return
        }
        $env:GIT_TERMINAL_PROMPT = '0'
        if (!(Test-Path -LiteralPath "$source/.git")) {
            Write-PatchStatus "Fetching stable v$version"
            git clone --depth 1 --filter=blob:none --sparse --branch "v$version" https://github.com/anomalyco/opencode.git $source *>> $log
            New-Item -ItemType File -Path "$source/.git/browser-patch-scratch" | Out-Null
        }
        git -C $source sparse-checkout set packages/desktop packages/core/src packages/plugin-browser packages/schema/src *>> $log
        if ((git -C $source rev-parse HEAD) -ne (git -C $source rev-parse "refs/tags/v$version^{commit}")) { throw 'Wrong release source' }
        if (!(git -C $source status --porcelain --untracked-files=no)) {
            git -C $source apply --check $patch *>> $log
            git -C $source apply $patch *>> $log
        }
        git -C $source apply --reverse --check $patch *>> $log
        $env:OPENCODE_RUNE_BUILD_CHANNEL = 'stable'
        $env:OPENCODE_RUNE_VERSION = $version
        $env:OPENCODE_RUNE_BUNDLE_ID = 'ai.opencode.desktop'
        $env:OPENCODE_RUNE_WINDOW_TITLE = 'OpenCode'
        $env:OPENCODE_RUNE_PACKAGED = '1'
        $env:CARGO_TARGET_DIR = "$source/packages/desktop/target"
        if (!(Test-BuildResources 4 10 16)) { return }
        Write-PatchStatus 'Building stable desktop library with one job'
        $build = Start-Process -FilePath "$env:USERPROFILE/.cargo/bin/cargo.exe" -WorkingDirectory "$source/packages/desktop" -ArgumentList 'build --locked --profile release-quick -p opencode-desktop-library -j 1' -WindowStyle Hidden -RedirectStandardOutput "$release/build.out" -RedirectStandardError "$release/build.log" -PassThru
        Write-PatchStatus "Cargo PID $($build.Id)"
        try {
            while (!$build.WaitForExit(3000)) {
                if (!(Test-BuildResources 3 4 10)) { Write-PatchStatus 'Stopping build for memory or disk pressure'; return }
            }
        } finally {
            if (!$build.HasExited) { $build.Kill($true); $build.WaitForExit() }
        }
        if ($build.ExitCode -ne 0) { throw 'Build failed. See build.log' }
        $built = "$env:CARGO_TARGET_DIR/release-quick/opencode_desktop_app.dll"
        if ((Get-Item -LiteralPath $built).VersionInfo.ProductVersion -ne $version) { throw 'Build version mismatch' }
        $expected = (Get-FileHash -LiteralPath $built).Hash
        @{ stock = $original; patched = $expected } | ConvertTo-Json | Set-Content -LiteralPath "$release/build.json"
        Copy-Item -LiteralPath $built -Destination $ready
        if ((Get-FileHash -LiteralPath $ready).Hash -ne $expected) { throw 'Build copy failed' }
        Clear-BuildScratch $release
    }
    if ((Get-Item -LiteralPath $ready).VersionInfo.ProductVersion -ne $version) { throw 'Cached version mismatch' }
    if (Test-DesktopBusy) {
        Write-PatchStatus 'Ready. Waiting for desktop and updater to exit'
        return
    }
    if ([IO.DriveInfo]::new($install).AvailableFreeSpace -lt 2GB) { return }
    $stage = Join-Path $install "browser-patch-$PID.tmp"
    try {
        Copy-Item -LiteralPath $ready -Destination $stage
        if ((Get-FileHash -LiteralPath $stage).Hash -ne $expected) { throw 'Staging failed' }
        if ((Get-FileHash -LiteralPath $dll).Hash -ne $original) { throw 'Desktop changed during build' }
        $backup = Join-Path $install 'opencode-browser-stock.bak'
        [IO.File]::Replace($stage, $dll, $backup)
        if ((Get-FileHash -LiteralPath $dll).Hash -ne $expected) {
            [IO.File]::Replace($backup, $dll, [NullString]::Value)
            throw 'Install verification failed. Restored original.'
        }
        Save-PatchReceipt
    } finally {
        if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage }
    }
} catch {
    Write-PatchStatus $_.Exception.Message
    throw
}
