<#
.SYNOPSIS
Prepares the site for a commit: updates the Rust dependencies, builds any wasm crate the site serves with its notices, minifies the CSS and JavaScript, rebuilds the sitemap, prerenders the pages, updates the screenshots, runs the tests that CI runs, and then increments the version.

.DESCRIPTION
Select this script in Task Proxy's Git Controller to run it before every commit. If any step fails, the commit is cancelled.

.PARAMETER Version
Which part of the version to increment.

.PARAMETER SkipCargoUpdate
Do not run cargo update, so Cargo.lock keeps the dependency versions it has.

.PARAMETER SkipIncrementVersion
Leave the version as it is.

.PARAMETER SkipMinify
Do not regenerate the .min.js and .min.css files.

.PARAMETER SkipSiteMap
Do not rebuild sitemap.xml.

.PARAMETER SkipPrerender
Do not rewrite the prerendered pages in webapp/pages, or the search index. Publish only writes them when the site has pages in webapp/d.

.PARAMETER SkipScreenshots
Do not run PowerShell/screenshots.ps1. Publish only runs it when the project has one.

.PARAMETER SkipTests
Do not run the tests that the deploy workflow runs. They run last, on the minified files and the new version.
#>
[CmdletBinding()]
param(
    [ValidateSet('patch', 'minor', 'major')]
    [string]$Version = 'patch',
    [switch]$SkipCargoUpdate,
    [switch]$SkipIncrementVersion,
    [switch]$SkipMinify,
    [switch]$SkipSiteMap,
    [switch]$SkipPrerender,
    [switch]$SkipScreenshots,
    [switch]$SkipTests
)
$ErrorActionPreference = 'Stop'

# A Publish that fails leaves everything it printed in .logs (which git ignores), so the failure can be read after the
# terminal is gone. Each Publish starts by clearing the logs before it, and one that passes leaves none.
$publishLogs = Join-Path (Split-Path $PSScriptRoot -Parent) '.logs'
if (Test-Path -LiteralPath $publishLogs) { Get-ChildItem -LiteralPath $publishLogs -Force | Remove-Item -Recurse -Force }
$null = New-Item -ItemType Directory -Force -Path $publishLogs
$publishLog = Join-Path $publishLogs ('publish-{0:yyyy-MM-dd-HHmmss}.log' -f (Get-Date))
$null = Start-Transcript -LiteralPath $publishLog -UseMinimalHeader
# While the log is kept, PowerShell takes what programs print to stderr (cargo's progress, git's notes) for errors
# and shows it red. Show it plain; a real failure stops at the trap, which shows red again.
$publishErrorStyle = $PSStyle.Formatting.Error
$PSStyle.Formatting.Error = ''
trap {
    $PSStyle.Formatting.Error = $publishErrorStyle
    $null = Stop-Transcript
    Add-Content -LiteralPath $publishLog -Value ($_ | Out-String)
    Write-Host "Publish failed. What it printed is in $publishLog" -ForegroundColor Red
    break
}
function Complete-PublishLog {
    $PSStyle.Formatting.Error = $publishErrorStyle
    $null = Stop-Transcript
    Remove-Item -LiteralPath $publishLog -Force -ErrorAction SilentlyContinue
}

# Some steps clear the screen when they start, which would hide what the earlier steps did.
function Clear-Host { }

function Invoke-Step([string]$Name, [string]$Script, [hashtable]$Arguments = @{}) {
    Write-Host "== $Name" -ForegroundColor Cyan
    $global:LASTEXITCODE = 0
    & (Join-Path $PSScriptRoot $Script) @Arguments
    if ($LASTEXITCODE) { throw "$Name failed with exit code $LASTEXITCODE." }
}

function Invoke-Check([string]$Name, [scriptblock]$Command) {
    Write-Host "== $Name" -ForegroundColor Cyan
    $global:LASTEXITCODE = 0
    # (Its errors are read with its output, as text: a program's stderr run in a script block was written to the
    # log twice, 2026-12-08)
    & ([scriptblock]::Create("$Command 2>&1")) | ForEach-Object { "$_" } | Out-Host
    if ($LASTEXITCODE) { throw "$Name failed with exit code $LASTEXITCODE." }
}

# Checks that don't need each other's results, run at the same time: each in a PowerShell of its own, from this folder,
# with this one's environment, given as @{ Name; Command } (PowerShell, as text). Each one's output is shown once it
# ends, in the order given, so outputs never interleave, and every one that failed is named when Publish fails.
function Invoke-Together([object[]]$Checks) {
    $Checks = @($Checks | Where-Object { $_ })
    if ($Checks.Count -eq 0) { return }
    # PowerShell for them: pwsh where it's installed, else Proxy Terminal's proxsh, else this one
    $shell = (Get-Command pwsh -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if (-not $shell) { $shell = (Get-Command proxsh -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source }
    if (-not $shell) { $shell = (Get-Process -Id $PID).Path }
    $work = [System.IO.Directory]::CreateTempSubdirectory('publish-checks-').FullName
    $here = (Get-Location).ProviderPath
    try {
        $started = for ($at = 0; $at -lt $Checks.Count; $at++) {
            $check = $Checks[$at]
            $script = Join-Path $work "check-$at.ps1"
            # (Its errors are read with its output, as text, as Invoke-Check reads them)
            Set-Content -LiteralPath $script -Value @(
                "Set-Location -LiteralPath $(ConvertTo-Quoted $here)"
                '$global:LASTEXITCODE = 0'
                "& { $($check.Command) } 2>&1 | ForEach-Object { `"`$_`" }"
                'exit $LASTEXITCODE'
            )
            Write-Host "== $($check.Name) (started)" -ForegroundColor Cyan
            $output = Join-Path $work "check-$at.out"
            $errors = Join-Path $work "check-$at.err"
            $process = Start-Process -FilePath $shell -ArgumentList "-NoProfile -NonInteractive -File `"$script`"" -RedirectStandardOutput $output -RedirectStandardError $errors -PassThru -NoNewWindow
            [pscustomobject]@{ Name = $check.Name; Output = $output; Errors = $errors; Process = $process }
        }
        $failed = foreach ($run in $started) {
            $run.Process.WaitForExit()
            Write-Host "== $($run.Name)" -ForegroundColor Cyan
            foreach ($file in $run.Output, $run.Errors) {
                if ((Test-Path -LiteralPath $file) -and (Get-Item -LiteralPath $file).Length -gt 0) { Get-Content -LiteralPath $file | Out-Host }
            }
            if ($run.Process.ExitCode) { "$($run.Name) failed with exit code $($run.Process.ExitCode)." }
        }
        if ($failed) {
            # (Each on a line of its own, as the error's own text is wrapped)
            foreach ($line in $failed) { Write-Host $line -ForegroundColor Red }
            throw ($failed -join ' ')
        }
    }
    finally {
        Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
    }
}

# Text as a PowerShell string that reads as it is.
function ConvertTo-Quoted([string]$Text) { "'" + $Text.Replace("'", "''") + "'" }

# Components that call webui.worker load the Rust code from webapp/pkg in the UI tests.
function Test-UsesWorker {
    if (-not (Test-Path 'webapp/wc')) { return $false }
    $sources = Get-ChildItem 'webapp/wc' -Filter '*.js' -Recurse | Where-Object { $_.Name -notlike '*.min.js' }
    return [bool]($sources | Select-String -Pattern 'webui.worker' -SimpleMatch -List)
}

# webapp/pkg is not committed, so the deploy workflow builds it fresh before the UI tests. Build it here too, so an
# old local copy can't pass tests that fail in CI, and a missing one fails here instead of after the push.
function Build-Worker {
    if (-not (Get-Command wasm-pack -ErrorAction SilentlyContinue)) {
        throw 'The UI tests need webapp/pkg, which is built with wasm-pack. Install it with: cargo install wasm-pack'
    }
    # (Back with Set-Location -LiteralPath: Pop-Location reads [ ] in a folder's name as a wildcard, 2026-12-10)
    $startedIn = (Get-Location).ProviderPath
    Set-Location -LiteralPath 'webapp'
    try {
        Invoke-Check 'Build the Rust worker for the UI tests' { wasm-pack build --target web --out-dir pkg }
    }
    finally {
        Set-Location -LiteralPath $startedIn
    }
}

# The HTML file for each page that release builds serve, with its own title, description, and text for search engines
# and link previews. They are committed, so the server builds nothing but the site itself.
function Build-Pages {
    if (-not (Get-Command webapp_post_build -ErrorAction SilentlyContinue)) {
        throw 'Prerendering the pages needs webapp_post_build. Install it with: cargo install webapp_post_build --git https://github.com/StoicDreams/WebUI'
    }
    $startedIn = (Get-Location).ProviderPath
    Set-Location -LiteralPath 'webapp'
    try {
        $global:LASTEXITCODE = 0
        Write-Host '== Prerender the pages' -ForegroundColor Cyan
        webapp_post_build prerender
        if ($LASTEXITCODE) {
            throw "Prerender the pages failed with exit code $LASTEXITCODE. If webapp_post_build has no prerender command, update it with: cargo install webapp_post_build --git https://github.com/StoicDreams/WebUI --force"
        }
        # The index webui-site-search searches, for sites whose shell has the Search bubble.
        if ((Test-Path 'index.html') -and (Get-Content 'index.html' -Raw) -match '<webui-site-search') {
            $global:LASTEXITCODE = 0
            Write-Host '== Build the search index' -ForegroundColor Cyan
            webapp_post_build search-index
            if ($LASTEXITCODE) {
                throw "Building the search index failed with exit code $LASTEXITCODE. If webapp_post_build has no search-index command, update it with: cargo install webapp_post_build --git https://github.com/StoicDreams/WebUI --force"
            }
        }
    }
    finally {
        Set-Location -LiteralPath $startedIn
    }
}

# The same tests the deploy workflow runs, found from the project, so a push that would fail CI is caught here first.
# What they need is built first, one thing after another; then the tests themselves all run at once (Invoke-Together).
function Invoke-Tests {
    $checks = [System.Collections.Generic.List[object]]::new()
    # The PowerShell scripts' tests, with Pester (TestScripts.ps1).
    if (Test-Path 'tests/powershell') { $checks.Add(@{ Name = "Run the scripts' tests"; Command = "& $(ConvertTo-Quoted (Join-Path $PSScriptRoot 'TestScripts.ps1'))" }) }
    if (Test-Path 'src-tauri') {
        # The backend embeds dist/, so it has to exist before the Rust tests compile.
        if (-not (Test-Path 'dist')) { Invoke-Check 'Build the frontend' { trunk build } }
        $checks.Add(@{ Name = 'Run the Rust tests'; Command = 'cargo test -p taskproxy' })
    }
    elseif (Test-Path 'Cargo.toml') {
        $checks.Add(@{ Name = 'Run the Rust tests'; Command = 'cargo test' })
    }
    if (Test-Path 'package.json') {
        if (-not (Test-Path 'node_modules') -and (Test-Path 'package-lock.json')) { Invoke-Check 'Install the test tools' { npm ci } }
        if (Test-UsesWorker) { Build-Worker }
        $scripts = (Get-Content 'package.json' -Raw | ConvertFrom-Json).scripts
        # Playwright reads CI, which turns on the same retries and checks the deploy workflow gets.
        $ci = "`$env:CI = 'true'; "
        if ($scripts.'test:min') { $checks.Add(@{ Name = 'Run the UI tests on the minified files'; Command = "${ci}npm run test:min" }) }
        # (test as the unit tests then the browser tests: the two at once)
        elseif ($scripts.'test:unit' -and $scripts.'test:browser' -and $scripts.test -eq "$($scripts.'test:unit') && $($scripts.'test:browser')") {
            $checks.Add(@{ Name = 'Run the unit tests'; Command = "${ci}npm run test:unit" })
            $checks.Add(@{ Name = 'Run the browser tests'; Command = "${ci}npm run test:browser" })
        }
        elseif ($scripts.test) { $checks.Add(@{ Name = 'Run the UI tests'; Command = "${ci}npm test" }) }
    }
    Invoke-Together $checks
}

# PW_NICE, a machine setting, keeps tests run on their own from slowing the computer. Publish leaves it out, for the
# screenshots too: its checks run beside each other and other builds, and at idle priority the tests got no processor
# time and failed at their time limits (2026-12-15).
$niceSetting = $env:PW_NICE
$startedIn = (Get-Location).ProviderPath
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
try {
    $env:PW_NICE = $null
    # First, so the build and the tests below use the updated dependencies. It moves Cargo.lock to the newest
    # semver-compatible versions, which picks up security fixes such as the ones Dependabot reports.
    if (-not $SkipCargoUpdate -and (Test-Path 'Cargo.toml')) { Invoke-Check 'Update the Rust dependencies' { cargo update } }
    # A site that serves a wasm crate of its own (Task Proxy's remote viewer, remote-view/) builds it into the site's
    # files, where it's committed as the minified files are, and writes the third-party notices served with it.
    if (Test-Path 'remote-view/Trunk.toml') {
        $viewFrom = (Get-Location).ProviderPath
        Set-Location -LiteralPath 'remote-view'
        try { Invoke-Check 'Build the remote viewer' { trunk build --release } }
        finally { Set-Location -LiteralPath $viewFrom }
    }
    if (Test-Path (Join-Path $PSScriptRoot 'Notices.ps1')) { Invoke-Step 'Write the third-party notices' 'Notices.ps1' }
    # MyFiCDN's search engine, built from search/ into cdn/webui/search before minifying, so what ships matches its source.
    if (Test-Path (Join-Path $PSScriptRoot 'BuildSearch.ps1')) { Invoke-Step 'Build the search engine' 'BuildSearch.ps1' }
    if (-not $SkipMinify) { Invoke-Step 'Minify CSS and JavaScript' 'Minify.ps1' }
    if (-not $SkipSiteMap) { Invoke-Step 'Build the sitemap' 'BuildSiteMap.ps1' }
    # After Minify, since each page links to the minified CSS by a hash of it, and before the screenshots and tests,
    # which open the prerendered pages the way the deployed site serves them.
    if (-not $SkipPrerender -and (Test-Path 'webapp/d')) { Build-Pages }
    # Screenshots are taken from the minified files, and before the tests, so the tests check the new images.
    if (-not $SkipScreenshots -and (Test-Path (Join-Path $PSScriptRoot 'screenshots.ps1'))) { Invoke-Step 'Update the screenshots' 'screenshots.ps1' }
    if (-not $SkipTests) { Invoke-Tests }
    # Last, once everything has passed, so a Publish that fails leaves the version alone and running it again bumps it
    # only once, and so the new version never changes what the tests used.
    if (-not $SkipIncrementVersion) {
        $versionArguments = @{}
        if ($Version -eq 'major') { $versionArguments.major = $true }
        if ($Version -eq 'minor') { $versionArguments.minor = $true }
        Invoke-Step "Increment the $Version version" 'IncrementVersion.ps1' $versionArguments
        # Cargo.lock names this project's own version too, which only this updates, without touching dependencies.
        if (Test-Path 'Cargo.toml') { Invoke-Check 'Update the version in Cargo.lock' { cargo update --workspace --offline } }
    }
    Complete-PublishLog
    Write-Host 'Ready to commit.' -ForegroundColor Green
}
finally {
    $env:PW_NICE = $niceSetting
    Set-Location -LiteralPath $startedIn
}
