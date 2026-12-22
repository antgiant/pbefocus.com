<#
.SYNOPSIS
  Sets up (or removes) the weekly Windows Task Scheduler entry for pbe-dates-pc-check.ps1.

.DESCRIPTION
  Copies pbe-dates-pc-check.ps1 to %LOCALAPPDATA%\PBEfocus and schedules it every Monday. If the PC
  is off or asleep then, it runs the next time the PC is on. It runs as you, only while you are
  signed in to Windows, so it needs no password and no administrator rights.

.PARAMETER At
  The time of day to run on Mondays. Default 10:00 AM, after GitHub's own check at 13:17 UTC
  (8:17 AM Eastern) has had time to finish.

.PARAMETER Remove
  Remove the scheduled task (the files in %LOCALAPPDATA%\PBEfocus are left in place).
#>
param([string]$At = "10:00AM", [switch]$Remove)

$ErrorActionPreference = "Stop"
$TaskName = "PBEfocus competition dates check"

if ($Remove) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removed the scheduled task `"$TaskName`"."
  exit 0
}

$WorkDir = Join-Path $env:LOCALAPPDATA "PBEfocus"
New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
$Script = Join-Path $WorkDir "pbe-dates-pc-check.ps1"
Copy-Item -Path (Join-Path $PSScriptRoot "pbe-dates-pc-check.ps1") -Destination $Script -Force

$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Script`""
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description "Keeps the weekly PBE competition dates check on GitHub running, and checks the sites GitHub can't read. Only reads and reports." -Force | Out-Null

Write-Host "Scheduled `"$TaskName`" for Mondays at $At (or the next time the PC is on)."
Write-Host "To run it now: Start-ScheduledTask -TaskName `"$TaskName`""
Write-Host "Its log: $(Join-Path $WorkDir 'pc-check.log')"
