param(
    [ValidateSet("rules", "llm")]
    [string]$BestEngine = "rules",

    [string[]]$Configs = @("A", "B", "Best")
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path "HELDOUT.md")) {
    throw "HELDOUT.md not found! Commit the shared held-out list unchanged as HELDOUT.md before running."
}

foreach ($cfg in $Configs) {
    & "$PSScriptRoot\run_config.ps1" -Config $cfg -TasksFile "HELDOUT.md" -JobsDir "runs/$cfg" -BestEngine $BestEngine
}

Write-Host "`n=== Verifying Best Traces ===" -ForegroundColor Green
python scripts/check_traces.py

Write-Host "`n=== Generating RESULTS.md ===" -ForegroundColor Green
python scripts/make_results.py

Write-Host "`n=== Scanning Failure Signatures & Computing Brier Score ===" -ForegroundColor Green
python scripts/detect_failures.py --update-failures
python scripts/brier.py
python scripts/drift.py
