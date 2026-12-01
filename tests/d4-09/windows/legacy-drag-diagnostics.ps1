[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$ExePath,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ExpectedExeSha256,
    [Parameter(Mandatory)][string]$SourceRoot,
    [Parameter(Mandatory)][string]$OriginalEvidenceDirectory,
    [Parameter(Mandatory)][string]$OutputDirectory,
    [string]$ExternalDebuggerPath,
    [switch]$EnableFullPageHeap
)

# Supplementary cloud-only diagnostic; original suite outcome remains authoritative.
# Do not invoke locally, dot-source this script, or use real user data.
# The original nine suites, executable, tests and their evidence stay untouched.
if ($env:GITHUB_ACTIONS -cne 'true' -or -not $IsWindows) { throw 'This diagnostic is GitHub Actions Windows only.' }
if (-not [Environment]::Is64BitProcess -or $PSVersionTable.PSVersion.Major -lt 7) { throw '64-bit PowerShell 7+ is required.' }
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$utf8 = [Text.UTF8Encoding]::new($false)
$processTimeoutMs = 180000 # Matches the unchanged d4-04 runner.
$eventWaitMs = 5000       # Bounded best-effort WER/event grace period, never a delivery guarantee.
$iterations = 5            # Fixed count; never retry until green.
$pageHeapGlobalFlag = [uint32]0x02000000
$pageHeapFullFlag = [uint32]0x00000002

function Require($Condition, [string]$Message) { if (-not $Condition) { throw $Message } }
function Test-GFlagsSuccess($Result) {
    return $null -ne $Result -and $Result.processExited -and $Result.exitCode -eq 0 -and -not $Result.timedOut -and $Result.stdout.captureComplete -and $Result.stderr.captureComplete -and -not $Result.stdout.truncated -and -not $Result.stderr.truncated
}
function Write-Json([string]$Path, $Value) {
    [IO.File]::WriteAllText($Path, (ConvertTo-Json -InputObject $Value -Depth 40) + "`n", $utf8)
}
function Hash([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function Full-Existing([string]$Path) { (Get-Item -LiteralPath $Path -Force).FullName.TrimEnd('\', '/') }
function Is-Within([string]$Path, [string]$Root) {
    $Path.StartsWith($Root.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)
}
function Assert-NoReparse([string]$Path, [string]$StopAt) {
    $cursor = Get-Item -LiteralPath $Path -Force
    while ($null -ne $cursor) {
        Require (($cursor.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) "Reparse-point path is not admitted: $($cursor.FullName)"
        if ($cursor.FullName.TrimEnd('\', '/') -ieq $StopAt.TrimEnd('\', '/')) { return }
        $cursor = $cursor.Parent
    }
    throw "Path did not reach its required root: $Path"
}
function Find-GFlags {
    $programFilesX86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
    if ([string]::IsNullOrWhiteSpace($programFilesX86)) { return $null }
    $kitsRoot = Join-Path $programFilesX86 'Windows Kits'
    if (-not (Test-Path -LiteralPath $kitsRoot -PathType Container)) { return $null }
    $kitsRoot = Full-Existing $kitsRoot
    foreach ($kit in @('10', '11')) {
        $kitRoot = Join-Path $kitsRoot $kit
        $candidate = Join-Path $kitRoot 'Debuggers\x64\gflags.exe'
        if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
        try {
            $resolved = Full-Existing $candidate
            if (-not (Is-Within $resolved (Full-Existing $kitRoot))) { continue }
            Assert-NoReparse $resolved (Full-Existing $kitRoot)
            return $resolved
        } catch { continue }
    }
    return $null
}
foreach ($name in @('GITHUB_SHA', 'EXPECTED_SOURCE_SHA', 'GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT', 'RUNNER_TEMP')) {
    Require (-not [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name))) "Missing $name"
}
Require ($env:GITHUB_SHA -cmatch '^[a-f0-9]{40}$' -and $env:EXPECTED_SOURCE_SHA -ceq $env:GITHUB_SHA) 'Exact source authorization is missing.'
Require ($env:GITHUB_RUN_ID -match '^\d+$' -and $env:GITHUB_RUN_ATTEMPT -match '^\d+$') 'Exact Actions run identity is missing.'
$repo = Full-Existing $SourceRoot
$runnerTemp = Full-Existing $env:RUNNER_TEMP
$exe = Full-Existing $ExePath
$externalDebugger = $null
if ($EnableFullPageHeap) {
    Require (-not [string]::IsNullOrWhiteSpace($ExternalDebuggerPath)) 'Full PageHeap diagnostics require the existing matching-symbol external debugger.'
    $externalDebugger = Full-Existing $ExternalDebuggerPath
    Require (Is-Within $externalDebugger $runnerTemp) 'The external debugger must be inside RUNNER_TEMP.'
    Require ([IO.Path]::GetExtension($externalDebugger) -ieq '.exe') 'The external debugger must be the existing Windows executable.'
    Assert-NoReparse ([IO.Path]::GetDirectoryName($externalDebugger)) $runnerTemp
    Require (((Get-Item -LiteralPath $externalDebugger).Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'The external debugger cannot be a link.'
}
$original = Full-Existing $OriginalEvidenceDirectory
$output = [IO.Path]::GetFullPath($OutputDirectory).TrimEnd('\', '/')
Require (Is-Within $exe $runnerTemp) 'The original build executable must be inside RUNNER_TEMP.'
Require (Is-Within $original $runnerTemp) 'The original evidence must be inside RUNNER_TEMP.'
Require ([IO.Path]::GetDirectoryName($output) -ieq $runnerTemp) 'Diagnostic output must be a direct child of RUNNER_TEMP.'
Require ([IO.Path]::GetFileName($output) -cmatch '^d4-legacy-drag-diag-[a-z0-9-]+$') 'Use a d4-legacy-drag-diag-* output name.'
Require (-not (Test-Path -LiteralPath $output)) 'Diagnostic output already exists; never reuse or overwrite prior evidence.'
Assert-NoReparse ([IO.Path]::GetDirectoryName($exe)) $runnerTemp
Require (((Get-Item -LiteralPath $exe).Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'Executable cannot be a link.'
Assert-NoReparse $original $runnerTemp
Assert-NoReparse $runnerTemp $runnerTemp
$head = (& git -C $repo rev-parse HEAD | Out-String).Trim()
Require ($LASTEXITCODE -eq 0 -and $head -ceq $env:GITHUB_SHA) 'Checkout HEAD differs from authorized Actions source.'
$dirty = (& git -C $repo status --porcelain --untracked-files=no | Out-String).Trim()
Require ($LASTEXITCODE -eq 0 -and -not $dirty) 'Tracked source changes are not admitted.'
$actualExeSha = Hash $exe
Require ($actualExeSha -ceq $ExpectedExeSha256.ToLowerInvariant()) 'Executable SHA-256 does not match the supplied reviewed digest.'
$originalReportPath = Join-Path $original 'native-regression.json'
$originalReportHash = Hash $originalReportPath
$originalReport = Get-Content -LiteralPath $originalReportPath -Raw -Encoding utf8 | ConvertFrom-Json
Require ($originalReport.sourceSha -ceq $head -and [string]$originalReport.runId -ceq $env:GITHUB_RUN_ID -and [string]$originalReport.runAttempt -ceq $env:GITHUB_RUN_ATTEMPT) 'Original nine-suite report is from another source/run/attempt.'
Require ($originalReport.executable.sha256 -ceq $actualExeSha) 'Original nine-suite report identifies another executable.'
Require ($originalReport.executable.name -ceq [IO.Path]::GetFileName($exe)) 'Original report executable name differs.'
Require (@($originalReport.startupGuards).Count -gt 0) 'Original startup guards have not run.'
foreach ($guard in @($originalReport.startupGuards)) { Require ($guard.passed -eq $true) "Original isolation guard failed: $($guard.id)" }
$expectedSuites = @('workspace-96', 'workspace-144', 'legacy-self-test', 'legacy-advanced', 'legacy-catalog', 'legacy-detail', 'legacy-repaint', 'legacy-drag', 'legacy-feedback')
Require (@($originalReport.suites).Count -eq $expectedSuites.Count) 'Original nine-suite run is incomplete; diagnostics do not replace it.'
foreach ($id in $expectedSuites) { Require (@($originalReport.suites | Where-Object { $_.id -ceq $id }).Count -eq 1) "Missing or duplicated original suite: $id" }
$originalDrag = @($originalReport.suites | Where-Object { $_.id -ceq 'legacy-drag' })[0]
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
Require ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) 'Administrator privileges are required for per-EXE HKLM LocalDumps; do not run a weaker unreported fallback.'

$null = New-Item -ItemType Directory -Path $output
$dumpDirectory = Join-Path $output 'dumps'
$null = New-Item -ItemType Directory -Path $dumpDirectory
$results = [Collections.Generic.List[object]]::new()
$errors = [Collections.Generic.List[string]]::new()
$restoreErrors = [Collections.Generic.List[string]]::new()
$exeName = [IO.Path]::GetFileName($exe)
$gflagsPath = if ($EnableFullPageHeap) { Find-GFlags } else { $null }
$pdbPath = [IO.Path]::ChangeExtension($exe, '.pdb')
$pdbInfo = if (Test-Path -LiteralPath $pdbPath -PathType Leaf) { @{ path = $pdbPath; bytes = (Get-Item -LiteralPath $pdbPath).Length; sha256 = Hash $pdbPath } } else { $null }
$pageHeapParentPath = 'SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options'
$pageHeapRegistryPath = $pageHeapParentPath + '\' + $exeName
$pageHeapOriginalSnapshot = $null; $pageHeapTouched = $false; $pageHeapGateReady = -not [bool]$EnableFullPageHeap; $script:pageHeapProcessQuiescent = $true
$manifest = [ordered]@{
    schemaVersion = 1; kind = 'supplementary-legacy-drag-diagnostics'; diagnosticRevision = 3
    sourceSha = $head; runId = $env:GITHUB_RUN_ID; runAttempt = $env:GITHUB_RUN_ATTEMPT
    startedAtUtc = [DateTime]::UtcNow.ToString('o'); completedAtUtc = $null
    script = @{ path = $PSCommandPath; sha256 = Hash $PSCommandPath }
    executable = @{ path = $exe; bytes = (Get-Item -LiteralPath $exe).Length; sha256 = $actualExeSha; pdb = $pdbInfo; originalPdbAvailable = $null -ne $pdbInfo }
    pageHeap = [ordered]@{ requested = [bool]$EnableFullPageHeap; status = if (-not $EnableFullPageHeap) { 'not-requested' } else { 'pending' }; method = if (-not $EnableFullPageHeap) { $null } elseif ($null -eq $gflagsPath) { 'registry-direct' } else { 'gflags' }; imageName = $exeName; registryView = 'Registry64'; registryKey = 'HKLM64\' + $pageHeapRegistryPath; gflags = if ($null -eq $gflagsPath) { $null } else { @{ path = $gflagsPath; sha256 = Hash $gflagsPath; fileVersion = [Diagnostics.FileVersionInfo]::GetVersionInfo($gflagsPath).FileVersion; productVersion = [Diagnostics.FileVersionInfo]::GetVersionInfo($gflagsPath).ProductVersion } }; externalDebugger = $null; originalConfiguration = $null; beforeQuery = $null; enableCommand = $null; enabledConfiguration = $null; enabledQuery = $null; fullPageHeapVerified = $null; disableCommand = $null; disableCommandSucceeded = $null; restoredConfiguration = $null; restoredQuery = $null; restorationVerified = $null; skippedReason = $null }
    originalReport = @{ path = $originalReportPath; sha256 = $originalReportHash; passed = $originalReport.passed; legacyDrag = $originalDrag }
    originalSourceInputs = @('windows/drag-test.c', 'scripts/d4-04-native-regression.mjs', 'scripts/build-windows.mjs' | ForEach-Object { @{ path = $_; sha256 = Hash (Join-Path $repo $_) } })
    processTimeoutMs = $processTimeoutMs; postExitEventWaitMs = $eventWaitMs; requestedIterations = $iterations
    productionAdmission = $false; originalFailureResolved = $false; replacesOriginalSuites = $false
    runResults = $results; fatalErrors = $errors; registryRestorationErrors = $restoreErrors
    limitations = @(
        'Only synthetic, isolated, newly created directories; no real user database or remote synchronization.',
        'The unchanged legacy suite uses programmatic native actions; this is not physical owner acceptance.',
        'This script does not install a debugger or symbol downloader. The optional PageHeap repetition uses the existing Actions-built debugger and matching product PDB.',
        $(if (-not $EnableFullPageHeap) { 'Full PageHeap was not requested by this invocation.' } elseif ($null -eq $gflagsPath) { 'Full PageHeap uses a scoped direct IFEO configuration because GFlags is unavailable; only this executable image key is changed and its exact prior state is restored.' } else { 'Full PageHeap is enabled only for the target executable after its original configuration is recorded.' }),
        'WER LocalDumps and Application events are best effort; a five-second grace period may miss late or disabled reporting.',
        'The original optimized EXE was built without /Zi and /DEBUG. A dump may have addresses/module offsets without source symbols; this script does not claim to resolve a call stack.',
        'A forced timeout termination normally does not produce a crash dump.',
        'All five fixed repetitions passing does not erase the original access violation or prove a fix.',
        'finally restores scoped registry values on ordinary completion/errors. Agent termination or runner shutdown can interrupt cleanup; the durable backup and recovery instructions remain.'
    )
}
Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest

# Only these three per-image settings are written. Other values and all sibling image keys are untouched.
# Microsoft: https://learn.microsoft.com/windows/win32/wer/collecting-user-mode-dumps
$werPath = 'SOFTWARE\Microsoft\Windows\Windows Error Reporting'
$localDumpsPath = $werPath + '\LocalDumps'
$imagePath = $localDumpsPath + '\' + $exeName
$valueNames = @('DumpFolder', 'DumpCount', 'DumpType')
$registryBase = $null; $registryParent = $null; $imageKey = $null; $pageHeapParent = $null; $pageHeapKey = $null
$backup = $null; $registryTouched = $false; $localDumpsCreated = $false; $imageCreated = $false

function Read-RegistryValue($Key, [string]$Name) {
    if ($null -eq $Key -or $Key.GetValueNames() -notcontains $Name) { return [pscustomobject]@{ name = $Name; existed = $false; kind = $null; value = $null } }
    return [pscustomobject]@{ name = $Name; existed = $true; kind = $Key.GetValueKind($Name).ToString(); value = $Key.GetValue($Name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) }
}
function Registry-Equal($Left, $Right) {
    if ($Left.existed -ne $Right.existed -or $Left.kind -cne $Right.kind) { return $false }
    if (-not $Left.existed) { return $true }
    return (ConvertTo-Json -InputObject $Left.value -Compress -Depth 10) -ceq (ConvertTo-Json -InputObject $Right.value -Compress -Depth 10)
}
function Read-BoundedProcessText($Task, $Reader, [string]$StreamName) {
    try {
        if ($Task.Wait(2000)) { return [pscustomobject]@{ text = $Task.GetAwaiter().GetResult(); captureComplete = $true; captureError = $null } }
        try { $Reader.Dispose() } catch { }
        if ($Task.Wait(1000)) {
            try { $text = $Task.GetAwaiter().GetResult() } catch { $text = '[capture-error] ' + $_.Exception.Message }
            return [pscustomobject]@{ text = $text; captureComplete = $false; captureError = "$StreamName did not close within the initial read deadline." }
        }
        return [pscustomobject]@{ text = '[capture-timeout]'; captureComplete = $false; captureError = "$StreamName remained open after the bounded read deadline." }
    } catch {
        return [pscustomobject]@{ text = '[capture-error] ' + $_.Exception.Message; captureComplete = $false; captureError = $_.Exception.Message }
    }
}
function Invoke-GFlags([string]$Label, [string[]]$Arguments) {
    $startedAt = [DateTime]::UtcNow
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $process = [Diagnostics.Process]::new()
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $gflagsPath
    $info.WorkingDirectory = $runnerTemp
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardOutputEncoding = [Text.Encoding]::UTF8
    $info.StandardErrorEncoding = [Text.Encoding]::UTF8
    foreach ($argument in $Arguments) { $info.ArgumentList.Add($argument) }
    $process.StartInfo = $info
    $exitCode = $null; $timedOut = $false; $processExited = $false; $terminationRequested = $false; $killError = $null
    $stdoutCapture = $null; $stderrCapture = $null
    try {
        Require ($process.Start()) 'GFlags process failed to start after discovery.'
        $stdoutTask = $process.StandardOutput.ReadToEndAsync()
        $stderrTask = $process.StandardError.ReadToEndAsync()
        if (-not $process.WaitForExit(15000)) {
            $timedOut = $true; $terminationRequested = $true
            try { $process.Kill($true) } catch { $killError = $_.Exception.Message; try { $process.Kill() } catch { $killError += ' | ' + $_.Exception.Message } }
            $processExited = $process.WaitForExit(5000)
        } else { $processExited = $true }
        if ($processExited) { $exitCode = $process.ExitCode } else { $script:pageHeapProcessQuiescent = $false }
        $stdoutCapture = Read-BoundedProcessText $stdoutTask $process.StandardOutput 'stdout'
        $stderrCapture = Read-BoundedProcessText $stderrTask $process.StandardError 'stderr'
    } finally { $process.Dispose() }
    $stdout = [string]$stdoutCapture.text; $stderr = [string]$stderrCapture.text
    $stdoutTruncated = $stdout.Length -gt 65536; $stderrTruncated = $stderr.Length -gt 65536
    if ($stdoutTruncated) { $stdout = $stdout.Substring(0, 65536) }
    if ($stderrTruncated) { $stderr = $stderr.Substring(0, 65536) }
    $stdoutPath = Join-Path $output ('gflags-' + $Label + '-stdout.txt')
    $stderrPath = Join-Path $output ('gflags-' + $Label + '-stderr.txt')
    [IO.File]::WriteAllText($stdoutPath, $stdout, $utf8)
    [IO.File]::WriteAllText($stderrPath, $stderr, $utf8)
    $watch.Stop()
    return [pscustomobject]@{
        executable = $gflagsPath; executableSha256 = Hash $gflagsPath; arguments = @($Arguments)
        startedAtUtc = $startedAt.ToString('o'); durationMs = $watch.ElapsedMilliseconds
        exitCode = $exitCode; timedOut = $timedOut; terminationRequested = $terminationRequested; processExited = $processExited; killError = $killError
        stdout = @{ file = [IO.Path]::GetFileName($stdoutPath); bytes = (Get-Item -LiteralPath $stdoutPath).Length; sha256 = Hash $stdoutPath; truncated = $stdoutTruncated; captureComplete = $stdoutCapture.captureComplete; captureError = $stdoutCapture.captureError }
        stderr = @{ file = [IO.Path]::GetFileName($stderrPath); bytes = (Get-Item -LiteralPath $stderrPath).Length; sha256 = Hash $stderrPath; truncated = $stderrTruncated; captureComplete = $stderrCapture.captureComplete; captureError = $stderrCapture.captureError }
    }
}
function Get-PageHeapSnapshot($RegistryBase, [string]$Path) {
    $key = $RegistryBase.OpenSubKey($Path, $false)
    if ($null -eq $key) { return [pscustomobject]@{ keyExisted = $false; subKeyNames = @(); values = @() } }
    try {
        $subKeyNames = [string[]]$key.GetSubKeyNames()
        [Array]::Sort($subKeyNames, [StringComparer]::OrdinalIgnoreCase)
        $names = [string[]]$key.GetValueNames()
        [Array]::Sort($names, [StringComparer]::OrdinalIgnoreCase)
        $values = [Collections.Generic.List[object]]::new()
        foreach ($name in $names) {
            $kind = $key.GetValueKind($name).ToString()
            $value = $key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
            $values.Add([pscustomobject]@{ name = $name; kind = $kind; value = $value })
        }
        return [pscustomobject]@{ keyExisted = $true; subKeyNames = $subKeyNames; values = $values.ToArray() }
    } finally { $key.Dispose() }
}
function Write-PageHeapSnapshot([string]$Label, $Snapshot) {
    $clixmlPath = Join-Path $output ('pageheap-' + $Label + '.clixml')
    $jsonPath = Join-Path $output ('pageheap-' + $Label + '.json')
    $Snapshot | Export-Clixml -LiteralPath $clixmlPath -Depth 12 -Encoding utf8
    $valueRows = [Collections.Generic.List[object]]::new()
    foreach ($row in $Snapshot.values) {
        $value = switch ($row.kind) {
            'Binary' { @{ encoding = 'base64'; value = [Convert]::ToBase64String([byte[]]$row.value) }; break }
            'MultiString' { @{ encoding = 'string-array'; value = @($row.value) }; break }
            default { @{ encoding = $row.kind; value = $row.value }; break }
        }
        $valueRows.Add(@{ name = $row.name; kind = $row.kind; data = $value })
    }
    Write-Json $jsonPath @{ keyExisted = $Snapshot.keyExisted; subKeyNames = @($Snapshot.subKeyNames); values = $valueRows.ToArray() }
    return @{ clixmlFile = [IO.Path]::GetFileName($clixmlPath); clixmlSha256 = Hash $clixmlPath; jsonFile = [IO.Path]::GetFileName($jsonPath); jsonSha256 = Hash $jsonPath }
}
function Registry-ValueSame($Left, $Right) {
    if ($Left.name -ine $Right.name -or $Left.kind -cne $Right.kind) { return $false }
    if ($Left.kind -ceq 'Binary') { return [Convert]::ToBase64String([byte[]]$Left.value) -ceq [Convert]::ToBase64String([byte[]]$Right.value) }
    return (ConvertTo-Json -InputObject $Left.value -Compress -Depth 12) -ceq (ConvertTo-Json -InputObject $Right.value -Compress -Depth 12)
}
function PageHeap-SnapshotsEqual($Left, $Right) {
    if ($Left.keyExisted -ne $Right.keyExisted) { return $false }
    if (-not $Left.keyExisted) { return $true }
    if ($Left.subKeyNames.Count -ne $Right.subKeyNames.Count) { return $false }
    for ($index = 0; $index -lt $Left.subKeyNames.Count; $index++) { if ($Left.subKeyNames[$index] -ine $Right.subKeyNames[$index]) { return $false } }
    if ($Left.values.Count -ne $Right.values.Count) { return $false }
    foreach ($leftValue in $Left.values) {
        $rightValue = @($Right.values | Where-Object { $_.name -ieq $leftValue.name })
        if ($rightValue.Count -ne 1 -or -not (Registry-ValueSame $leftValue $rightValue[0])) { return $false }
    }
    return $true
}
function Restore-PageHeapSnapshot($RegistryBase, [string]$Path, $Snapshot) {
    $key = $RegistryBase.OpenSubKey($Path, $true)
    if (-not $Snapshot.keyExisted) {
        if ($null -eq $key) { return }
        try {
            Require ($key.SubKeyCount -eq 0) 'New PageHeap image key gained unexpected subkeys; preserving it.'
            foreach ($name in @($key.GetValueNames())) { $key.DeleteValue($name, $false) }
            $key.Flush()
        } finally { $key.Dispose() }
        $RegistryBase.DeleteSubKey($Path, $false)
        return
    }
    if ($null -eq $key) {
        $separator = $Path.LastIndexOf('\')
        Require ($separator -gt 0) 'PageHeap image path has no existing IFEO parent.'
        $parent = $RegistryBase.OpenSubKey($Path.Substring(0, $separator), $true)
        Require ($null -ne $parent) 'Original PageHeap IFEO parent key is unavailable; broad path creation is not allowed.'
        try { $key = $parent.CreateSubKey($Path.Substring($separator + 1), $true) } finally { $parent.Dispose() }
    }
    Require ($null -ne $key) 'Original PageHeap image key could not be restored.'
    try {
        $originalNames = @($Snapshot.values | ForEach-Object { $_.name })
        foreach ($name in @($key.GetValueNames())) { if ($originalNames -notcontains $name) { $key.DeleteValue($name, $false) } }
        foreach ($row in $Snapshot.values) { $key.SetValue($row.name, $row.value, [Enum]::Parse([Microsoft.Win32.RegistryValueKind], $row.kind)) }
        $key.Flush()
    } finally { $key.Dispose() }
}
function Get-PageHeapDword($Snapshot, [string]$Name) {
    $rows = @($Snapshot.values | Where-Object { $_.name -ieq $Name })
    if ($rows.Count -ne 1 -or $rows[0].kind -cne 'DWord') { return $null }
    try { return [BitConverter]::ToUInt32([BitConverter]::GetBytes([int32]$rows[0].value), 0) } catch { return $null }
}
function Test-FullPageHeap($Snapshot) {
    $globalFlags = Get-PageHeapDword $Snapshot 'GlobalFlag'
    $pageHeapFlags = Get-PageHeapDword $Snapshot 'PageHeapFlags'
    if ($null -eq $globalFlags -or $null -eq $pageHeapFlags) { return $false }
    return (($globalFlags -band $pageHeapGlobalFlag) -ne 0) -and (($pageHeapFlags -band $pageHeapFullFlag) -ne 0)
}
function Snapshot-Dumps {
    $rows = @()
    foreach ($file in @(Get-ChildItem -LiteralPath $dumpDirectory -File -Filter '*.dmp')) {
        $row = [ordered]@{ name = $file.Name; bytes = $file.Length; lastWriteUtc = $file.LastWriteTimeUtc.ToString('o'); sha256 = $null; hashError = $null }
        try { $row.sha256 = Hash $file.FullName } catch { $row.hashError = $_.Exception.Message }
        $fresh = Get-Item -LiteralPath $file.FullName
        $row.observedStableDuringHash = $fresh.Length -eq $file.Length -and $fresh.LastWriteTimeUtc -eq $file.LastWriteTimeUtc
        $rows += $row
    }
    return $rows
}
function Collect-Events([string]$Directory, [DateTime]$StartedAtUtc, [DateTime]$EndedAtUtc, [int]$ProcessId) {
    $eventRows = [Collections.Generic.List[object]]::new()
    $record = [ordered]@{ queryStartedAtUtc = [DateTime]::UtcNow.ToString('o'); processId = $ProcessId; windowStartUtc = $StartedAtUtc.AddSeconds(-2).ToString('o'); windowEndUtc = $EndedAtUtc.ToString('o'); matchingEvents = $eventRows; scanned = 0; maxRecords = 256; truncated = $false; error = $null }
    $reader = $null; $watch = [Diagnostics.Stopwatch]::StartNew()
    try {
        $from = $StartedAtUtc.AddSeconds(-2).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
        $until = $EndedAtUtc.ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
        $xpath = "*[System[(EventID=1000 or EventID=1001) and (Provider[@Name='Application Error'] or Provider[@Name='Windows Error Reporting']) and TimeCreated[@SystemTime >= '$from' and @SystemTime <= '$until']]]"
        $query = [Diagnostics.Eventing.Reader.EventLogQuery]::new('Application', [Diagnostics.Eventing.Reader.PathType]::LogName, $xpath)
        $reader = [Diagnostics.Eventing.Reader.EventLogReader]::new($query)
        while ($record.scanned -lt 256 -and $watch.ElapsedMilliseconds -lt 10000) {
            $event = $reader.ReadEvent([TimeSpan]::FromMilliseconds(250))
            if ($null -eq $event) { break }
            try {
                $record.scanned++
                $xml = $event.ToXml()
                if ($xml.IndexOf($exeName, [StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }
                $name = 'application-event-' + $event.RecordId + '.xml'
                $path = Join-Path $Directory $name
                [IO.File]::WriteAllText($path, $xml, $utf8)
                $message = $null
                try { $message = $event.FormatDescription() } catch { $message = 'Description unavailable; raw XML retained.' }
                $eventRows.Add([ordered]@{ file = $name; sha256 = Hash $path; recordId = $event.RecordId; provider = $event.ProviderName; eventId = $event.Id; timeCreatedUtc = $event.TimeCreated.ToUniversalTime().ToString('o'); exactExePathAppears = $xml.IndexOf($exe, [StringComparison]::OrdinalIgnoreCase) -ge 0; attribution = 'EXE name and bounded time window; inspect raw EventData for faulting process ID before attribution'; message = $message })
            } finally { $event.Dispose() }
        }
        $record.truncated = $record.scanned -ge 256 -or $watch.ElapsedMilliseconds -ge 10000
    } catch { $record.error = $_.Exception.Message }
    finally { if ($null -ne $reader) { $reader.Dispose() } }
    $record.queryDurationMs = $watch.ElapsedMilliseconds
    Write-Json (Join-Path $Directory 'application-events.json') $record
    return $record
}

function Run-Iteration([int]$Number) {
    Require ((Hash $exe) -ceq $actualExeSha) 'Executable bytes changed before diagnostic repetition.'
    $directory = Join-Path $output ('iteration-{0:D2}' -f $Number)
    $null = New-Item -ItemType Directory -Path $directory
    $data = Join-Path $directory 'synthetic-data'; $render = Join-Path $directory 'render'
    $null = New-Item -ItemType Directory -Path $data
    $null = New-Item -ItemType Directory -Path $render
    # Exact legacy-drag arguments from scripts/d4-04-native-regression.mjs: no seed, no --visual-dpi override.
    $arguments = @('--data-dir', $data, '--drag-regression', '--drag-render', $render)
    $started = [DateTime]::UtcNow
    $record = [ordered]@{ iteration = $Number; startedAtUtc = $started.ToString('o'); endedAtUtc = $null; args = $arguments; workingDirectory = $repo; gui = $true; environment = 'inherited, matching original runner; no environment overrides'; executableSha256 = $actualExeSha; processId = $null; exitCode = $null; exitCodeHex = $null; timedOut = $false; killed = $false; processStillRunning = $false; processError = $null; outputCaptureComplete = $false; outputErrors = @(); failLines = @(); observedPassed = $false; eventCollection = $null; dumpSnapshot = @() }
    $process = [Diagnostics.Process]::new()
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $exe; $info.WorkingDirectory = $repo; $info.UseShellExecute = $false
    $info.CreateNoWindow = $false; $info.WindowStyle = [Diagnostics.ProcessWindowStyle]::Normal
    $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
    foreach ($argument in $arguments) { $info.ArgumentList.Add($argument) }
    $process.StartInfo = $info
    $stdoutPath = Join-Path $directory 'stdout.log'; $stderrPath = Join-Path $directory 'stderr.log'
    $stdoutStream = [IO.File]::Open($stdoutPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
    $stderrStream = [IO.File]::Open($stderrPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::Read)
    $startedProcess = $false; $copyOut = $null; $copyErr = $null
    Write-Json (Join-Path $directory 'execution.json') $record
    try {
        Require ($process.Start()) 'Native process failed to start.'
        $startedProcess = $true; $record.processId = $process.Id
        $copyOut = $process.StandardOutput.BaseStream.CopyToAsync($stdoutStream)
        $copyErr = $process.StandardError.BaseStream.CopyToAsync($stderrStream)
        Write-Json (Join-Path $directory 'execution.json') $record
        $watch = [Diagnostics.Stopwatch]::StartNew()
        while (-not $process.WaitForExit(250)) {
            if ($watch.ElapsedMilliseconds -ge $processTimeoutMs) {
                $record.timedOut = $true
                try { $process.Kill($true); $record.killed = $true } catch { $record.processError = 'Timeout kill failed: ' + $_.Exception.Message }
                if (-not $process.WaitForExit(5000)) { $record.processStillRunning = $true }
                break
            }
        }
        if ($process.HasExited) {
            $record.exitCode = $process.ExitCode
            $record.exitCodeHex = '0x{0:X8}' -f [BitConverter]::ToUInt32([BitConverter]::GetBytes([int]$process.ExitCode), 0)
        }
        foreach ($copy in @($copyOut, $copyErr)) {
            try { if (-not $copy.Wait(5000)) { $record.outputErrors += 'Redirected stream did not finish within five seconds.' } }
            catch { $record.outputErrors += $_.Exception.Message }
        }
        $record.outputCaptureComplete = $copyOut.IsCompletedSuccessfully -and $copyErr.IsCompletedSuccessfully
    } catch { $record.processError = $_.Exception.Message }
    finally {
        if ($startedProcess -and -not $process.HasExited) {
            try { $process.Kill($true); $record.killed = $true; $record.processStillRunning = -not $process.WaitForExit(5000) }
            catch { $record.processStillRunning = $true; $record.outputErrors += 'Final process cleanup: ' + $_.Exception.Message }
        }
        if ($startedProcess) {
            $process.StandardOutput.Dispose(); $process.StandardError.Dispose()
        }
        $stdoutStream.Dispose(); $stderrStream.Dispose(); $process.Dispose()
    }
    $record.endedAtUtc = [DateTime]::UtcNow.ToString('o')
    $record.stdoutSha256 = Hash $stdoutPath; $record.stderrSha256 = Hash $stderrPath
    $stdout = [IO.File]::ReadAllText($stdoutPath, $utf8)
    $record.failLines = @($stdout -split '\r?\n' | Where-Object { $_ -cmatch '^FAIL\b' })
    $summaries = @([regex]::Matches($stdout, '(?m)^DRAG REGRESSION (\d+) checks, (\d+) failures\r?$'))
    $record.summaryComplete = $summaries.Count -eq 1 -and [int]$summaries[0].Groups[1].Value -eq 101 -and [int]$summaries[0].Groups[2].Value -eq 0
    $record.expectedCheckCount = 101
    $record.stdoutTail = @($stdout -split '\r?\n' | Where-Object { $_ -ne '' } | Select-Object -Last 12)
    $record.observedPassed = $record.exitCode -eq 0 -and -not $record.timedOut -and -not $record.processStillRunning -and $null -eq $record.processError -and $record.outputCaptureComplete -and $record.failLines.Count -eq 0 -and $record.summaryComplete
    # Wait only after the target process exits; pending WER/event records may still arrive after this bounded window.
    $wait = [Diagnostics.Stopwatch]::StartNew()
    while ($wait.ElapsedMilliseconds -lt $eventWaitMs) { Start-Sleep -Milliseconds ([int][Math]::Max(1, [Math]::Min(250, $eventWaitMs - $wait.ElapsedMilliseconds))) }
    $record.actualPostExitWaitMs = $wait.ElapsedMilliseconds
    $record.eventCollection = Collect-Events $directory $started ([DateTime]::UtcNow) $(if ($null -eq $record.processId) { 0 } else { $record.processId })
    $record.dumpSnapshot = @(Snapshot-Dumps)
    Write-Json (Join-Path $directory 'execution.json') $record
    $results.Add($record)
    Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
    Write-Host ('Diagnostic iteration {0}: exit={1}; timeout={2}; observedPassed={3}; original failure remains unresolved.' -f $Number, $record.exitCodeHex, $record.timedOut, $record.observedPassed)
    Require (-not $record.processStillRunning) 'A diagnostic process survived cleanup; remaining repetitions must not start.'
}

try {
    $registryBase = [Microsoft.Win32.RegistryKey]::OpenBaseKey([Microsoft.Win32.RegistryHive]::LocalMachine, [Microsoft.Win32.RegistryView]::Registry64)
    $registryParent = $registryBase.OpenSubKey($werPath, $true)
    Require ($null -ne $registryParent) 'Expected existing WER parent key is unavailable; no broad registry path creation is allowed.'
    $local = $registryBase.OpenSubKey($localDumpsPath, $true)
    $localDumpsExisted = $null -ne $local
    if ($null -ne $local) { $local.Dispose() }
    $imageKey = $registryBase.OpenSubKey($imagePath, $true)
    $imageExisted = $null -ne $imageKey
    $values = @($valueNames | ForEach-Object { Read-RegistryValue $imageKey $_ })
    $backup = [pscustomobject]@{ hive = 'HKEY_LOCAL_MACHINE'; registryView = 'Registry64'; key = $imagePath; localDumpsParentExisted = $localDumpsExisted; imageKeyExisted = $imageExisted; values = $values; capturedAtUtc = [DateTime]::UtcNow.ToString('o') }
    # CLIXML retains original numeric/binary/multistring value types. JSON is the human-readable mirror.
    $backup | Export-Clixml -LiteralPath (Join-Path $output 'registry-before.clixml') -Depth 12 -Encoding utf8
    Write-Json (Join-Path $output 'registry-before.json') $backup
    $manifest.registryBackup = @{ file = 'registry-before.clixml'; sha256 = Hash (Join-Path $output 'registry-before.clixml'); key = 'HKLM64\' + $imagePath }
    Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
    if ($EnableFullPageHeap) {
        $pageHeapOriginalSnapshot = Get-PageHeapSnapshot $registryBase $pageHeapRegistryPath
        $manifest.pageHeap.originalConfiguration = Write-PageHeapSnapshot 'before' $pageHeapOriginalSnapshot
        Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
        if ($null -eq $gflagsPath) {
            $pageHeapTouched = $true
            $pageHeapParent = $registryBase.OpenSubKey($pageHeapParentPath, $true)
            Require ($null -ne $pageHeapParent) 'The existing IFEO parent key is unavailable; broad registry path creation is not allowed.'
            try {
                $pageHeapKey = $pageHeapParent.OpenSubKey($exeName, $true)
                if ($null -eq $pageHeapKey) { $pageHeapKey = $pageHeapParent.CreateSubKey($exeName, $true) }
                Require ($null -ne $pageHeapKey) 'The target executable IFEO key could not be opened for Full PageHeap configuration.'
                $previousGlobalFlags = Get-PageHeapDword $pageHeapOriginalSnapshot 'GlobalFlag'
                if ($null -eq $previousGlobalFlags) { $previousGlobalFlags = [uint32]0 }
                $previousGlobalFlagsDword = [BitConverter]::ToInt32([BitConverter]::GetBytes($previousGlobalFlags), 0)
                $globalFlagsDword = [int32]($previousGlobalFlagsDword -bor [int32]$pageHeapGlobalFlag)
                $enabledGlobalFlags = [BitConverter]::ToUInt32([BitConverter]::GetBytes($globalFlagsDword), 0)
                $pageHeapKey.SetValue('GlobalFlag', $globalFlagsDword, [Microsoft.Win32.RegistryValueKind]::DWord)
                $pageHeapKey.SetValue('PageHeapFlags', [int]$pageHeapFullFlag, [Microsoft.Win32.RegistryValueKind]::DWord)
                $pageHeapKey.Flush()
            } finally {
                if ($null -ne $pageHeapKey) { $pageHeapKey.Dispose(); $pageHeapKey = $null }
                $pageHeapParent.Dispose(); $pageHeapParent = $null
            }
            $enabledSnapshot = Get-PageHeapSnapshot $registryBase $pageHeapRegistryPath
            $manifest.pageHeap.enabledConfiguration = Write-PageHeapSnapshot 'enabled' $enabledSnapshot
            $manifest.pageHeap.directRegistryWrite = @{ globalFlag = $enabledGlobalFlags; pageHeapFlags = $pageHeapFullFlag }
            $manifest.pageHeap.fullPageHeapVerified = Test-FullPageHeap $enabledSnapshot
            if (-not $manifest.pageHeap.fullPageHeapVerified) {
                $manifest.pageHeap.status = 'enable-verification-failed'
                Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
                throw 'Full PageHeap could not be verified from the target executable IFEO configuration.'
            }
            $manifest.pageHeap.status = 'enabled-full'
            $pageHeapGateReady = $true
            Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
        } else {
            $beforeQuery = Invoke-GFlags 'query-before' @('/p', '/query', $exeName)
            $manifest.pageHeap.beforeQuery = $beforeQuery
            Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
            Require (Test-GFlagsSuccess $beforeQuery) 'GFlags could not report the target executable original PageHeap state with complete output.'
            $pageHeapTouched = $true
            $enableCommand = Invoke-GFlags 'enable-full' @('/p', '/enable', $exeName, '/full')
            $manifest.pageHeap.enableCommand = $enableCommand
            Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
            Require (Test-GFlagsSuccess $enableCommand) 'GFlags failed to enable Full PageHeap with a completed process and complete output.'
            $enabledSnapshot = Get-PageHeapSnapshot $registryBase $pageHeapRegistryPath
            $manifest.pageHeap.enabledConfiguration = Write-PageHeapSnapshot 'enabled' $enabledSnapshot
            $enabledQuery = Invoke-GFlags 'query-enabled' @('/p', '/query', $exeName)
            $manifest.pageHeap.enabledQuery = $enabledQuery
            $manifest.pageHeap.fullPageHeapVerified = Test-FullPageHeap $enabledSnapshot
            if (-not (Test-GFlagsSuccess $enabledQuery) -or -not $manifest.pageHeap.fullPageHeapVerified) {
                $manifest.pageHeap.status = 'enable-verification-failed'
                Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
                throw 'Full PageHeap could not be verified from both GFlags query and the target IFEO configuration.'
            }
            $manifest.pageHeap.status = 'enabled-full'
            $pageHeapGateReady = $true
            Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
        }
    }
    if ($pageHeapGateReady) {
        if (-not $localDumpsExisted) { $local = $registryParent.CreateSubKey('LocalDumps', $true); $local.Dispose(); $localDumpsCreated = $true }
        if (-not $imageExisted) { $imageKey = $registryBase.CreateSubKey($imagePath, $true); $imageCreated = $true }
        $registryTouched = $true
        $imageKey.SetValue('DumpFolder', $dumpDirectory, [Microsoft.Win32.RegistryValueKind]::ExpandString)
        $imageKey.SetValue('DumpCount', 10, [Microsoft.Win32.RegistryValueKind]::DWord)
        $imageKey.SetValue('DumpType', 2, [Microsoft.Win32.RegistryValueKind]::DWord)
        $imageKey.Flush()
        Write-Json (Join-Path $output 'registry-active.json') @($valueNames | ForEach-Object { Read-RegistryValue $imageKey $_ })
        for ($number = 1; $number -le $iterations; $number++) { Run-Iteration $number }
        if ($EnableFullPageHeap) {
            $debuggerScript = Join-Path $repo 'tests/d4-09/windows/run-debugger.mjs'
            $debuggerOutput = Join-Path $runnerTemp ('d409-debugger-evidence-pageheap-{0}-{1}' -f $env:GITHUB_RUN_ID, $env:GITHUB_RUN_ATTEMPT)
            $debuggerReportPath = Join-Path $debuggerOutput 'debugger-report.json'
            $debuggerLog = Join-Path $output 'external-debugger-wrapper.log'
            $nodeCommand = Get-Command node -ErrorAction Stop
            $priorIterations = $env:D409_DEBUGGER_ITERATIONS
            $priorPageHeap = $env:D409_PAGEHEAP_ACTIVE
            try {
                $env:D409_DEBUGGER_ITERATIONS = [string]$iterations
                $env:D409_PAGEHEAP_ACTIVE = '1'
                & $nodeCommand.Source $debuggerScript $exe $externalDebugger $originalReportPath $debuggerOutput 2>&1 | Tee-Object -FilePath $debuggerLog
                $debuggerExitCode = $LASTEXITCODE
            } finally {
                if ($null -eq $priorIterations) { Remove-Item Env:D409_DEBUGGER_ITERATIONS -ErrorAction SilentlyContinue } else { $env:D409_DEBUGGER_ITERATIONS = $priorIterations }
                if ($null -eq $priorPageHeap) { Remove-Item Env:D409_PAGEHEAP_ACTIVE -ErrorAction SilentlyContinue } else { $env:D409_PAGEHEAP_ACTIVE = $priorPageHeap }
            }
            Require (Test-Path -LiteralPath $debuggerReportPath -PathType Leaf) 'The external debugger did not preserve its report.'
            $debuggerReport = Get-Content -LiteralPath $debuggerReportPath -Raw -Encoding utf8 | ConvertFrom-Json
            $debuggerRows = @($debuggerReport.runResults)
            $invalidDebugRows = @($debuggerRows | Where-Object { -not $_.integrity -or -not $_.symbolsMatched })
            $debuggerIntegrity = (
                $debuggerReport.sourceSha -ceq $head -and
                [string]$debuggerReport.runId -ceq $env:GITHUB_RUN_ID -and
                [string]$debuggerReport.runAttempt -ceq $env:GITHUB_RUN_ATTEMPT -and
                $debuggerReport.pageHeapActive -eq $true -and
                $debuggerReport.requestedIterations -eq $iterations -and
                $debuggerReport.executedIterations -eq $iterations -and
                $debuggerRows.Count -eq $iterations -and
                $null -eq $debuggerReport.fatalError -and
                $invalidDebugRows.Count -eq 0
            )
            $debuggerSummaries = @(
                foreach ($row in $debuggerRows) {
                    $exceptions = @(
                        foreach ($exception in @($row.exceptions)) {
                            [ordered]@{ code = $exception.code; firstChance = $exception.firstChance; address = $exception.address }
                        }
                    )
                    $captures = @(
                        foreach ($capture in @($row.captures)) {
                            [ordered]@{ capture = $capture.capture; written = $capture.written; win32Error = $capture.win32Error; path = $capture.path }
                        }
                    )
                    $stackFrames = @(
                        foreach ($frame in @($row.stackFrames)) {
                            [ordered]@{ capture = $frame.capture; index = $frame.index; pc = $frame.pc; module = $frame.module; rva = $frame.rva; symbol = $frame.symbol; sourceFile = $frame.sourceFile; sourceLine = $frame.sourceLine; pdbUnmatched = $frame.pdbUnmatched }
                        }
                    )
                    $stackEnds = @(
                        foreach ($stackEnd in @($row.stackEnds)) {
                            [ordered]@{ capture = $stackEnd.capture; frames = $stackEnd.frames; maximumFrames = $stackEnd.maximumFrames }
                        }
                    )
                    [ordered]@{
                        iteration = $row.iteration
                        childExitHex = $row.childExit.childExitHex
                        observedPass = $row.observedPass
                        integrity = $row.integrity
                        symbolsMatched = $row.symbolsMatched
                        exceptions = $exceptions
                        captures = $captures
                        stackFrames = $stackFrames
                        stackEnds = $stackEnds
                    }
                }
            )
            $manifest.pageHeap.externalDebugger = [ordered]@{
                path = $externalDebugger; sha256 = Hash $externalDebugger
                script = $debuggerScript; scriptSha256 = Hash $debuggerScript
                outputDirectory = $debuggerOutput; report = $debuggerReportPath
                reportSha256 = Hash $debuggerReportPath; wrapperLog = [IO.Path]::GetFileName($debuggerLog)
                wrapperExitCode = $debuggerExitCode; requestedIterations = $debuggerReport.requestedIterations
                executedIterations = $debuggerReport.executedIterations; integrityVerified = $debuggerIntegrity
                allRepetitionsObservedPass = $debuggerReport.passed
                runResults = $debuggerSummaries
            }
            Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
            Require $debuggerIntegrity 'The PageHeap external debugger did not complete all fixed repetitions with matching symbols and intact event capture.'
            Write-Host ('PageHeap external debugger: {0} repetitions; all symbols matched; all evidence retained; application pass={1}.' -f $debuggerReport.executedIterations, $debuggerReport.passed)
        }
    } else {
        $manifest.pageHeap.skippedReason = $manifest.pageHeap.skippedReason ?? 'The requested PageHeap configuration was not verified; no instrumented drag was started.'
    }
} catch { $errors.Add($_.ToString()) }
finally {
    if ($null -ne $backup -and ($registryTouched -or $imageCreated)) {
        foreach ($before in $backup.values) {
            try {
                if ($before.existed) { $imageKey.SetValue($before.name, $before.value, [Enum]::Parse([Microsoft.Win32.RegistryValueKind], $before.kind)) }
                else { $imageKey.DeleteValue($before.name, $false) }
            } catch { $restoreErrors.Add('Restore ' + $before.name + ': ' + $_.Exception.Message) }
        }
        try {
            $imageKey.Flush()
            $afterValues = @($valueNames | ForEach-Object { Read-RegistryValue $imageKey $_ })
            for ($i = 0; $i -lt $backup.values.Count; $i++) { Require (Registry-Equal $backup.values[$i] $afterValues[$i]) ('Registry restore mismatch: ' + $backup.values[$i].name) }
            Write-Json (Join-Path $output 'registry-restored-values.json') $afterValues
        } catch { $restoreErrors.Add('Verify restored values: ' + $_.Exception.Message) }
    }
    if ($null -ne $imageKey) { $imageKey.Dispose(); $imageKey = $null }
    if ($null -ne $registryBase -and $imageCreated) {
        try {
            $key = $registryBase.OpenSubKey($imagePath)
            if ($null -ne $key) {
                $empty = $key.ValueCount -eq 0 -and $key.SubKeyCount -eq 0; $key.Dispose()
                Require $empty 'New image key contains unexpected values/subkeys; preserving it instead of recursive deletion.'
                $registryBase.DeleteSubKey($imagePath, $false)
            }
        } catch { $restoreErrors.Add('Remove newly created empty image key: ' + $_.Exception.Message) }
    }
    if ($null -ne $registryBase -and $localDumpsCreated) {
        try {
            $key = $registryBase.OpenSubKey($localDumpsPath)
            if ($null -ne $key) {
                $empty = $key.ValueCount -eq 0 -and $key.SubKeyCount -eq 0; $key.Dispose()
                Require $empty 'New LocalDumps parent is no longer empty; preserving it instead of recursive deletion.'
                $registryBase.DeleteSubKey($localDumpsPath, $false)
            }
        } catch { $restoreErrors.Add('Remove newly created empty LocalDumps parent: ' + $_.Exception.Message) }
    }
    if ($pageHeapTouched -and $null -ne $pageHeapOriginalSnapshot -and $null -ne $registryBase) {
        $registryRestoreOk = $false; $queryRestoreOk = $false
        if ($manifest.pageHeap.method -ceq 'gflags') {
            try {
                $manifest.pageHeap.disableCommand = Invoke-GFlags 'disable' @('/p', '/disable', $exeName)
                $manifest.pageHeap.disableCommandSucceeded = Test-GFlagsSuccess $manifest.pageHeap.disableCommand
            } catch { $manifest.pageHeap.disableCommandError = $_.Exception.Message }
        }
        try {
            Restore-PageHeapSnapshot $registryBase $pageHeapRegistryPath $pageHeapOriginalSnapshot
            $restoredSnapshot = Get-PageHeapSnapshot $registryBase $pageHeapRegistryPath
            $manifest.pageHeap.restoredConfiguration = Write-PageHeapSnapshot 'restored' $restoredSnapshot
            $registryRestoreOk = PageHeap-SnapshotsEqual $pageHeapOriginalSnapshot $restoredSnapshot
            if (-not $registryRestoreOk) { $restoreErrors.Add('Restored PageHeap IFEO values or key existence do not match the captured original configuration.') }
        } catch { $restoreErrors.Add('Restore PageHeap IFEO configuration: ' + $_.Exception.Message) }
        if ($manifest.pageHeap.method -ceq 'gflags') {
            try {
                $manifest.pageHeap.restoredQuery = Invoke-GFlags 'query-restored' @('/p', '/query', $exeName)
                $restoredQuery = $manifest.pageHeap.restoredQuery
                $queryRestoreOk = Test-GFlagsSuccess $restoredQuery
                $manifest.pageHeap.restoredQueryMatchesBefore = $queryRestoreOk -and $restoredQuery.stdout.sha256 -ceq $manifest.pageHeap.beforeQuery.stdout.sha256 -and $restoredQuery.stderr.sha256 -ceq $manifest.pageHeap.beforeQuery.stderr.sha256
                $queryRestoreOk = $queryRestoreOk -and $manifest.pageHeap.restoredQueryMatchesBefore
            } catch { $restoreErrors.Add('Query restored PageHeap configuration: ' + $_.Exception.Message) }
        } else {
            $queryRestoreOk = $true
        }
        $manifest.pageHeap.processQuiescent = $script:pageHeapProcessQuiescent
        $manifest.pageHeap.restorationVerified = $registryRestoreOk -and $queryRestoreOk -and $script:pageHeapProcessQuiescent -and ($manifest.pageHeap.method -ceq 'registry-direct' -or $manifest.pageHeap.disableCommandSucceeded)
        if (-not $manifest.pageHeap.restorationVerified) { $restoreErrors.Add('PageHeap configuration restoration could not be verified.') }
        $manifest.pageHeap.status = if ($manifest.pageHeap.restorationVerified) { 'restored' } else { 'restoration-failed' }
        Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
    }
    if ($null -ne $registryParent) { $registryParent.Dispose() }
    if ($null -ne $registryBase) { $registryBase.Dispose() }
    try { Require ((Hash $exe) -ceq $actualExeSha) 'Original executable bytes changed during diagnostics.'; Require ((Hash $originalReportPath) -ceq $originalReportHash) 'Original regression report changed during diagnostics.' }
    catch { $errors.Add($_.Exception.Message) }
    $manifest.completedAtUtc = [DateTime]::UtcNow.ToString('o')
    $manifest.registryRestored = $null -ne $backup -and $restoreErrors.Count -eq 0
    $manifest.pageHeapRestorationVerified = $manifest.pageHeap.restorationVerified
    $manifest.completedIterations = $results.Count
    $manifest.allRepetitionsObservedPass = $results.Count -eq $iterations -and @($results | Where-Object { -not $_.observedPassed }).Count -eq 0
    $manifest.originalFailureResolved = $false
    try { $manifest.finalDumpInventory = @(Snapshot-Dumps) } catch { $errors.Add('Final dump inventory: ' + $_.Exception.Message) }
    Write-Json (Join-Path $output 'registry-restore-receipt.json') @{ restored = $manifest.registryRestored; errors = $restoreErrors.ToArray(); atUtc = [DateTime]::UtcNow.ToString('o'); newImageKeyCreated = $imageCreated; newLocalDumpsParentCreated = $localDumpsCreated }
    Write-Json (Join-Path $output 'diagnostic-manifest.json') $manifest
    $files = @(Get-ChildItem -LiteralPath $output -Force -File -Recurse | Where-Object { $_.Name -ne 'SHA256SUMS.txt' })
    $lines = foreach ($file in $files) { try { (Hash $file.FullName) + '  ' + [IO.Path]::GetRelativePath($output, $file.FullName).Replace('\', '/') } catch { '# UNHASHED ' + [IO.Path]::GetRelativePath($output, $file.FullName) + ' : ' + $_.Exception.Message } }
    [IO.File]::WriteAllLines((Join-Path $output 'SHA256SUMS.txt'), [string[]]$lines, $utf8)
}

if ($errors.Count -gt 0 -or $restoreErrors.Count -gt 0 -or $results.Count -ne $iterations) { exit 2 }
if (@($results | Where-Object { -not $_.observedPassed }).Count -gt 0) { exit 1 }
# Exit zero means only that these supplementary executions passed. Original failure/admission is unchanged.
exit 0
