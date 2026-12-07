param([string]$Python = "", [string]$JavaHome = "", [switch]$SkipBackend)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path $PSScriptRoot -Parent
if (-not $Python) { $Python = Join-Path $projectRoot ".venv\Scripts\python.exe" }
if ($JavaHome) { $env:JAVA_HOME = (Resolve-Path -LiteralPath $JavaHome).Path }
$evidenceRoot = Join-Path $projectRoot ("out/review-evidence-" + (Get-Date -Format "yyyyMMdd-HHmmss-fff"))
New-Item -ItemType Directory -Path $evidenceRoot -Force | Out-Null
# Unique temp directories avoid stale ACLs left by another Windows account/session.
$reviewTemp = Join-Path ([System.IO.Path]::GetTempPath()) ("smartbus-review-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $reviewTemp -Force | Out-Null
$checks = @(
    @{ Name = "ml"; Dir = "ml"; Command = $Python; Arguments = @("-m", "pytest", "-q", "-p", "no:cacheprovider", "--basetemp", (Join-Path $reviewTemp "ml")) },
    @{ Name = "bigdata"; Dir = "bigdata"; Command = $Python; Arguments = @("-m", "pytest", "-q", "-p", "no:cacheprovider", "--basetemp", (Join-Path $reviewTemp "bigdata")) },
    @{ Name = "frontend-lint"; Dir = "frontend"; Command = "npm.cmd"; Arguments = @("run", "lint") },
    @{ Name = "frontend-test"; Dir = "frontend"; Command = "npm.cmd"; Arguments = @("test") },
    @{ Name = "frontend-build"; Dir = "frontend"; Command = "npm.cmd"; Arguments = @("run", "build") }
)
if (-not $SkipBackend) {
    $checks += @{ Name = "backend"; Dir = "backend"; Command = ".\mvnw.cmd"; Arguments = @("-B", "verify") }
}
$results = @()
@{ StartedAt = (Get-Date).ToUniversalTime().ToString("o"); Python = $Python;
   JavaHome = $env:JAVA_HOME; BackendSkipped = [bool]$SkipBackend;
   SparkIntegrationRequested = ($env:SMARTBUS_TEST_SPARK -eq "1") } |
    ConvertTo-Json | Set-Content (Join-Path $evidenceRoot "run-context.json")
foreach ($check in $checks) {
    Push-Location (Join-Path $projectRoot $check.Dir)
    try {
        $commandArgs = $check.Arguments
        Get-Command $check.Command -ErrorAction Stop | Out-Null
        # Windows PowerShell represents native stderr (including npm notices) as ErrorRecord.
        # Use the process exit code to decide success, while preserving both output streams.
        $ErrorActionPreference = "Continue"
        & $check.Command @commandArgs 2>&1 | ForEach-Object { "$_" } | Tee-Object -FilePath (Join-Path $evidenceRoot ($check.Name + ".log"))
        $code = $LASTEXITCODE
        $ErrorActionPreference = "Stop"
        $results += [PSCustomObject]@{ Check = $check.Name; ExitCode = $code; Passed = ($code -eq 0) }
    } catch {
        $_ | Out-String | Set-Content (Join-Path $evidenceRoot ($check.Name + ".log"))
        $results += [PSCustomObject]@{ Check = $check.Name; ExitCode = -1; Passed = $false }
    } finally { $ErrorActionPreference = "Stop"; Pop-Location }
}
$results | ConvertTo-Json | Set-Content (Join-Path $evidenceRoot "results.json")
if ($SkipBackend) { Write-Warning "Backend skipped: this run does not verify backend behavior." }
if ($env:SMARTBUS_TEST_SPARK -ne "1") {
    Write-Warning "Spark integration skipped. The temporal-split-spark CI job runs the actual SQL expressions."
}
$results | Format-Table
Write-Output "Evidence: $evidenceRoot"
Remove-Item -Recurse -Force $reviewTemp -ErrorAction SilentlyContinue
if ($results.Where({ -not $_.Passed }).Count) { exit 1 }
exit 0
