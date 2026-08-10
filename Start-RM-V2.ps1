$ErrorActionPreference = "Stop"

$projectDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$clientDirectory = Join-Path $projectDirectory "client"
$environmentFile = Join-Path $clientDirectory ".env"
$environmentExample = Join-Path $clientDirectory ".env.example"
$packageFile = Join-Path $clientDirectory "package.json"

try {
  $Host.UI.RawUI.WindowTitle = "RM-V2 - DeepSeek CLI"
}
catch {
  # Some terminal hosts do not support changing the window title.
}

function Wait-BeforeExit {
  param([string]$Message)
  Write-Host ""
  Read-Host $Message | Out-Null
}

try {
  if (-not (Test-Path -LiteralPath $packageFile)) {
    throw "RM-V2 client was not found at: $clientDirectory"
  }

  Set-Location -LiteralPath $clientDirectory

  if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) {
    throw "Node.js was not found. Install Node.js LTS and launch RM-V2 again."
  }

  if (-not (Test-Path -LiteralPath "node_modules")) {
    Write-Host "First run: installing dependencies..." -ForegroundColor Cyan
    & npm.cmd ci
    if ($LASTEXITCODE -ne 0) {
      throw "npm ci failed."
    }
  }

  if (-not (Test-Path -LiteralPath $environmentFile)) {
    Copy-Item -LiteralPath $environmentExample -Destination $environmentFile
    Write-Host "Created the first-run config: $environmentFile" -ForegroundColor Yellow
    Write-Host "Enter your DEEPSEEK_API_KEY and verify the private profile directory." -ForegroundColor Yellow
    Start-Process notepad.exe -ArgumentList $environmentFile
    Wait-BeforeExit "Save the config, close this window, and launch RM-V2 again. Press Enter to close"
    exit 0
  }

  Write-Host "Checking the RM-V2 environment..." -ForegroundColor Cyan
  & npm.cmd run doctor
  if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "Environment check failed. Edit: $environmentFile" -ForegroundColor Red
    Start-Process notepad.exe -ArgumentList $environmentFile
    Wait-BeforeExit "The config is open. Save your changes and press Enter to close"
    exit 1
  }

  Write-Host ""
  Write-Host "Starting RM-V2 DeepSeek CLI..." -ForegroundColor Green
  & npm.cmd run dev
  if ($LASTEXITCODE -ne 0) {
    throw "RM-V2 CLI exited with code: $LASTEXITCODE"
  }
}
catch {
  Write-Host ""
  Write-Host ("RM-V2 failed to start: " + $_.Exception.Message) -ForegroundColor Red
  Wait-BeforeExit "Press Enter to close"
  exit 1
}
