<#
.SYNOPSIS
  Weekly Windows PC helper for the PBE competition dates check (see scripts/pc/README.md).

.DESCRIPTION
  GitHub runs the main check (.github/workflows/competition-dates.yml) every Monday. This script
  covers the two things GitHub can't do for itself:

  1. Keep it on. GitHub pauses a repository's weekly jobs after 60 days with no activity. If the
     check has been paused for that reason, this turns it back on, and if it hasn't run for over
     8 days, this starts a run. A check that someone turned off on purpose is left off.
  2. Read the sites GitHub can't. Some sites refuse GitHub's servers. This reads GitHub's last
     check, and for each source page it could not read, checks that page from this PC instead.

  Like the GitHub check, it only reads and reports: it never changes the dates or the website.
  When something needs a look, it posts the report as a comment on one GitHub issue,
  "PC check of PBE competition dates" (opening it the first time).

  It needs Git, Node.js 18 or later, and the GitHub CLI (gh), signed in with "gh auth login" to an
  account that can write to the repository. Poppler and Tesseract are optional; without them it
  can't read calendar PDFs and pictures.

  Its files (a copy of the repository, its own comparison state, the last report and a log) are
  in %LOCALAPPDATA%\PBEfocus.

.PARAMETER DryRun
  Do everything except change anything on GitHub: print what it would turn on, start or post.
#>
param([switch]$DryRun)

$ErrorActionPreference = "Continue"
$Repo = "antgiant/pbefocus.com"
$Owner = $Repo.Split("/")[0]
$Workflow = "competition-dates.yml"
$CheckBranch = "competition-check"
$IssueTitle = "PC check of PBE competition dates"
# %LOCALAPPDATA%\PBEfocus on Windows; ~/.pbefocus elsewhere (it also runs with PowerShell 7 on a Mac or Linux)
$OnWindows = $env:OS -eq "Windows_NT"
$WorkDir = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "PBEfocus" } else { Join-Path $HOME ".pbefocus" }
$Clone = Join-Path $WorkDir "pbefocus.com"
$LogFile = Join-Path $WorkDir "pc-check.log"
$Utf8 = New-Object System.Text.UTF8Encoding $false # JSON files without a byte-order mark, for Node

New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null

function Write-Log([string]$Message) {
  $line = "{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm"), $Message
  Write-Host $line
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

# Run gh and return its output as one string, or $null if it failed
function Invoke-Gh([string[]]$ArgList) {
  $out = & gh @ArgList 2>&1
  if ($LASTEXITCODE -ne 0) {
    Write-Log ("gh " + ($ArgList -join " ") + " failed: " + (($out | Out-String).Trim()))
    return $null
  }
  return ($out | Out-String)
}

function Get-GhJson([string]$Path) {
  $text = Invoke-Gh @("api", $Path)
  if ($null -eq $text) { return $null }
  return $text | ConvertFrom-Json
}

# Poppler and Tesseract are often installed without being added to PATH
function Add-ToolPaths {
  if (-not $OnWindows) { return }
  $dirs = @(Join-Path $env:ProgramFiles "Tesseract-OCR")
  $dirs += Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages") -Filter "pdftotext.exe" -Recurse -ErrorAction SilentlyContinue | ForEach-Object { $_.DirectoryName }
  $dirs += Get-ChildItem -Path $env:ProgramFiles -Filter "pdftotext.exe" -Recurse -Depth 4 -ErrorAction SilentlyContinue | ForEach-Object { $_.DirectoryName }
  foreach ($d in $dirs) { if ($d -and (Test-Path $d) -and ($env:PATH -notlike "*$d*")) { $env:PATH = "$d;$env:PATH" } }
}

Write-Log ("Starting" + $(if ($DryRun) { " (dry run: nothing will change on GitHub)" } else { "" }))
$notes = @()

foreach ($tool in "git", "node", "gh") {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    Write-Log "Stopped: $tool is not installed. See scripts/pc/README.md for setup."
    exit 1
  }
}
& gh auth status *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Log "Stopped: the GitHub CLI is not signed in. Run: gh auth login"
  exit 1
}
Add-ToolPaths
foreach ($tool in "pdftotext", "pdftoppm", "tesseract") {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { Write-Log "Note: $tool not found, so calendar PDFs and pictures will be skipped." }
}

# 1. Keep the weekly GitHub check on
$wf = Get-GhJson "repos/$Repo/actions/workflows/$Workflow"
if ($null -eq $wf) {
  Write-Log "The weekly check isn't on GitHub's main branch yet (or can't be read), so there is nothing to keep on."
} else {
  Write-Log "Weekly check on GitHub: $($wf.state)"
  if ($wf.state -eq "disabled_inactivity") {
    if ($DryRun) { Write-Log "Would turn the weekly check back on." }
    elseif ($null -ne (Invoke-Gh @("api", "-X", "PUT", "repos/$Repo/actions/workflows/$Workflow/enable"))) {
      Write-Log "Turned the weekly check back on."
      $notes += "- GitHub had paused the weekly check after 60 days with no activity. The PC turned it back on."
      $wf.state = "active"
    }
  } elseif ($wf.state -ne "active") {
    Write-Log "The weekly check was turned off by hand, so it stays off."
  }
  if ($wf.state -eq "active") {
    $runs = Get-GhJson "repos/$Repo/actions/workflows/$Workflow/runs?per_page=1"
    $last = if ($runs -and $runs.workflow_runs.Count -gt 0) { $runs.workflow_runs[0] } else { $null }
    if ($last) {
      Write-Log "Last GitHub run: $($last.created_at) ($($last.status) $($last.conclusion))"
      if ($last.conclusion -eq "failure") { $notes += "- GitHub's last weekly check failed: $($last.html_url)" }
    }
    if (-not $last -or ([datetime]::Parse($last.created_at) -lt (Get-Date).AddDays(-8))) {
      if ($DryRun) { Write-Log "Would start a run of the weekly check (none in the last 8 days)." }
      elseif ($null -ne (Invoke-Gh @("api", "-X", "POST", "repos/$Repo/actions/workflows/$Workflow/dispatches", "-f", "ref=main"))) {
        Write-Log "Started a run of the weekly check (none in the last 8 days)."
      }
    }
  }
}

# 2. Check from this PC the pages GitHub couldn't read
if (-not (Test-Path (Join-Path $Clone ".git"))) {
  & git clone --quiet "https://github.com/$Repo.git" $Clone
  if ($LASTEXITCODE -ne 0) { Write-Log "Stopped: could not download the repository."; exit 1 }
}
& git -C $Clone fetch --quiet origin
& git -C $Clone checkout --quiet --detach origin/main
if ($LASTEXITCODE -ne 0) { Write-Log "Stopped: could not update the repository copy in $Clone."; exit 1 }

# GitHub's latest results are on the review branch (it keeps the state file even when the repository
# won't let it open a pull request); before the first check has run, there is nothing there yet
$ref = "origin/main"
& git -C $Clone rev-parse --verify --quiet "origin/$CheckBranch" *> $null
if ($LASTEXITCODE -eq 0) { $ref = "origin/$CheckBranch" }
$githubState = (& git -C $Clone show "${ref}:data/competition-sources-state.json" 2>$null) -join "`n"
if ($LASTEXITCODE -ne 0 -or -not $githubState) {
  Write-Log "GitHub hasn't saved a check yet, so there is nothing to fill in from the PC."
} else {
  $githubStateFile = Join-Path $WorkDir "github-state.json"
  [System.IO.File]::WriteAllText($githubStateFile, $githubState, $Utf8)
  # A dry run keeps its own state, so the first real run still reports what it finds
  $stateFile = Join-Path $WorkDir $(if ($DryRun) { "pc-state-dry-run.json" } else { "pc-state.json" })
  $report = Join-Path $WorkDir "pc-report.md"
  $status = Join-Path $WorkDir "pc-status.txt"
  & node (Join-Path (Join-Path $Clone "scripts") "check-competition-sources.mjs") `
    --state $stateFile --only-failing $githubStateFile --from-pc `
    --report $report --status $status
  if ($LASTEXITCODE -ne 0) {
    $notes += "- The PC check itself failed. The log is on the PC at $LogFile."
    Write-Log "The PC check failed."
  } elseif ((Get-Content $status -Raw) -match "needs_review=true") {
    $notes += "" , (Get-Content $report -Raw)
  } else {
    Write-Log (Get-Content $report -Raw).Trim()
  }
}

# 3. Report anything that needs a look on one GitHub issue
if ($notes.Count -gt 0) {
  $body = Join-Path $WorkDir "pc-issue.md"
  [System.IO.File]::WriteAllText($body, ($notes -join "`n") + "`n", $Utf8)
  $issues = Get-GhJson "repos/$Repo/issues?state=open&per_page=100"
  $issue = @($issues) | Where-Object { $_.title -eq $IssueTitle -and -not $_.pull_request } | Select-Object -First 1
  if ($DryRun) {
    Write-Log ("Would post this to the GitHub issue `"$IssueTitle`":`n" + (Get-Content $body -Raw))
  } elseif ($issue) {
    if ($null -ne (Invoke-Gh @("api", "repos/$Repo/issues/$($issue.number)/comments", "-F", "body=@$body"))) { Write-Log "Posted the report on issue #$($issue.number)." }
  } else {
    if ($null -ne (Invoke-Gh @("api", "repos/$Repo/issues", "-f", "title=$IssueTitle", "-F", "body=@$body"))) { Write-Log "Opened the issue `"$IssueTitle`" with the report." }
  }
} else {
  Write-Log "Nothing needs a look."
}
Write-Log "Done."
