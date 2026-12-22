# PC helper for the competition dates check

GitHub checks the conference pages every Monday (`.github/workflows/competition-dates.yml`). This
Windows script covers what GitHub can't do for itself:

- **Keeps the check on.** GitHub pauses weekly jobs after 60 days with no activity in the
  repository. If that happens, the script turns the check back on, and if it hasn't run for over
  8 days, starts a run. A check someone turned off by hand stays off.
- **Reads sites that block GitHub.** For each page GitHub's last check couldn't read, the script
  checks it from the PC, including the calendar PDFs and pictures it links to.

It only reads and reports, like the GitHub check. When something needs a look, it posts the report
on one GitHub issue, "PC check of PBE competition dates". It never changes the dates or the site.

It works once the dates page pull request is merged, since it uses the checker on the main branch.

## Set it up

All steps are in PowerShell (Start menu, type PowerShell). Nothing here needs administrator rights
except installing the tools, which Windows may ask you to approve.

1. Install the tools, then close and reopen PowerShell:

   ```powershell
   winget install -e --id Git.Git
   winget install -e --id OpenJS.NodeJS.LTS
   winget install -e --id GitHub.cli
   ```

   For calendar PDFs and pictures, also install Poppler and Tesseract (optional):

   ```powershell
   winget install -e --id oschwartz10612.Poppler
   winget install -e --id UB-Mannheim.TesseractOCR
   ```

2. Sign in to GitHub with the account that can change `antgiant/pbefocus.com`. Pick GitHub.com,
   HTTPS and "Login with a web browser":

   ```powershell
   gh auth login
   ```

3. Download the scripts:

   ```powershell
   git clone https://github.com/antgiant/pbefocus.com.git "$env:USERPROFILE\pbefocus-setup"
   cd "$env:USERPROFILE\pbefocus-setup"
   ```

4. Try it without changing anything on GitHub. It prints what it would do:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\pc\pbe-dates-pc-check.ps1 -DryRun
   ```

5. Schedule it for Mondays at 10 AM (if the PC is off then, it runs the next time it's on):

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\pc\install-pc-check.ps1
   ```

   Pick another time with `-At "7:30PM"`. Remove it with `-Remove`.

The script keeps its files in `%LOCALAPPDATA%\PBEfocus`: a copy of the repository, its own record of
what it last saw, the last report, and a log (`pc-check.log`).

## On a Mac or Linux computer instead

The same script runs with PowerShell 7. Its files go in `~/.pbefocus` instead.

1. Install the tools. On a Mac with Homebrew:

   ```sh
   brew install powershell git node gh poppler tesseract
   ```

2. Sign in and download the scripts, as in steps 2 and 3 above (`gh auth login`, then
   `git clone https://github.com/antgiant/pbefocus.com.git ~/pbefocus-setup`).

3. Try it: `pwsh -NoProfile -File ~/pbefocus-setup/scripts/pc/pbe-dates-pc-check.ps1 -DryRun`

4. Schedule it for Mondays at 10 AM with `crontab -e`, adding these two lines (on an Intel Mac or
   Linux, use `/usr/local/bin` where it says `/opt/homebrew/bin`). It runs only while the computer
   is awake at that time:

   ```sh
   PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin
   0 10 * * 1 pwsh -NoProfile -File "$HOME/pbefocus-setup/scripts/pc/pbe-dates-pc-check.ps1"
   ```
