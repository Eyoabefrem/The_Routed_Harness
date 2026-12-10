param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("A", "B", "rules", "llm", "Best")]
    [string]$Config,

    [string[]]$TaskIds = @(),

    [string]$TasksFile = "",

    [string]$JobsDir = "",

    [string]$BestEngine = "rules",

    [int]$MaxInfraRetries = 2
)

$ErrorActionPreference = "Stop"

$env:SSL_CERT_FILE = (python -c "import certifi; print(certifi.where())").Trim()
$env:PYTHONPATH = "."

if ($TasksFile -ne "") {
    if (-not (Test-Path $TasksFile)) {
        throw "TasksFile not found: $TasksFile"
    }
    $content = Get-Content $TasksFile -Raw
    $matches = [regex]::Matches($content, "\b([A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+)\b")
    foreach ($m in $matches) {
        $id = $m.Groups[1].Value
        if ($TaskIds -notcontains $id) {
            $TaskIds += $id
        }
    }
}

if ($TaskIds.Count -eq 0) {
    throw "Provide -TaskIds or -TasksFile containing at least one SWE-rebench task ID."
}

if ($JobsDir -eq "") {
    $JobsDir = "runs/$Config"
}

$StrongModel = "gemini/gemini-4-hydrogen"
$CheapModel  = "openrouter/openai/gpt-5-nano"

switch ($Config) {
    "A"     { $Model = $StrongModel; $Engine = "rules"; $Disabled = "1" }
    "B"     { $Model = $CheapModel;  $Engine = "rules"; $Disabled = "1" }
    "rules" { $Model = $StrongModel; $Engine = "rules"; $Disabled = "0" }
    "llm"   { $Model = $StrongModel; $Engine = "llm";   $Disabled = "0" }
    "Best"  { $Model = $StrongModel; $Engine = $BestEngine; $Disabled = "0" }
}

foreach ($TaskId in $TaskIds) {
    $attempt = 0
    $done = $false
    while (-not $done) {
        $attempt += 1
        Write-Host "=== [$Config] Task: $TaskId (attempt $attempt) ===" -ForegroundColor Cyan

        harbor run `
            --repo https://huggingface.co/datasets/ibragim-bad/SWE-rebench-V2.1-harbor `
            --dataset swe-rebench-v2.1 `
            --include-task-name $TaskId `
            --agent "scripts.harbor_pi_routed:RoutedPi" `
            --ak "extension_dir=plugin/src" `
            --ak "extension_entry=index.ts" `
            --ak "routed_config=$Config" `
            --ak "routed_engine=$Engine" `
            --ak "routed_disabled=$Disabled" `
            --model $Model `
            --jobs-dir $JobsDir `
            --env-file ".env" `
            --n-concurrent 1

        # Check latest job result.json for infrastructure exception vs completed trial
        $latestJob = Get-ChildItem $JobsDir -Directory -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1

        $hadInfraError = $false
        if ($null -ne $latestJob -and (Test-Path "$($latestJob.FullName)\result.json")) {
            $resJson = Get-Content "$($latestJob.FullName)\result.json" -Raw | ConvertFrom-Json
            if ($resJson.stats.n_errored_trials -gt 0) {
                $hadInfraError = $true
            }
        } else {
            $hadInfraError = $true
        }

        if ($hadInfraError -and $attempt -le $MaxInfraRetries) {
            Write-Host "Infra error detected on $TaskId ($Config); logging retry #$attempt..." -ForegroundColor Yellow
            New-Item -ItemType Directory -Force "runs" | Out-Null
            $logLine = (@{
                ts = (Get-Date).ToUniversalTime().ToString("o")
                config = $Config
                task_id = $TaskId
                attempt = $attempt
                job_dir = if ($latestJob) { $latestJob.FullName } else { "" }
            } | ConvertTo-Json -Compress)
            Add-Content -Path "runs/infra_retries.jsonl" -Value $logLine
            Start-Sleep -Seconds 10
        } else {
            $done = $true
        }
    }
}

if ($Config -eq "Best" -and $JobsDir -eq "runs/Best") {
    python scripts/finalize_run.py $JobsDir --copy-traces-dir traces
} else {
    python scripts/finalize_run.py $JobsDir
}
