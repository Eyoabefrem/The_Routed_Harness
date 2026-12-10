param(
    [string[]]$Configs = @("A", "B", "rules", "llm")
)

$ErrorActionPreference = "Stop"

# Exclude Phase 0 baseline task (100phlecs__tailwind_formatter-19); use the 3 smoke/tuning tasks
$TuningIds = @(
    "100phlecs__tailwind_formatter-22",
    "100phlecs__tailwind_formatter-64",
    "0b01001001__spectree-64"
)

foreach ($cfg in $Configs) {
    & "$PSScriptRoot\run_config.ps1" -Config $cfg -TaskIds $TuningIds -JobsDir "tuning/runs/$cfg"
}

Write-Host "`n=== Tuning Estimate-vs-Reported Drift ===" -ForegroundColor Green
python scripts/drift.py

Write-Host "`n=== Tuning Summary & D8 Selection ===" -ForegroundColor Green
python scripts/summarize_tuning.py
