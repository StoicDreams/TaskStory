<#
.SYNOPSIS
Runs the PowerShell scripts' tests (tests/powershell/*.Tests.ps1) with Pester.

.DESCRIPTION
The same in every Stoic Dreams project, so change it in all of them at once. Publish.ps1 runs it.
Pester 5.5 or later is installed for your user the first time, from the PowerShell Gallery, when this computer has none.
Each test runs a script in a temporary folder, never in this project. The tests run one at a time, and nothing is
retried: a test that only sometimes passes is a bug to fix.

.PARAMETER Path
Test files to run, relative to the project root. By default, every *.Tests.ps1 file in tests/powershell.

.PARAMETER Name
Run only the tests whose full name (the Describe and It names, joined by '.') matches one of these wildcards, such as
'*Publish.ps1*runs every step*'.
#>
[CmdletBinding()]
param(
    [string[]]$Path,
    [string[]]$Name
)
$ErrorActionPreference = 'Stop'

$minimum = [version]'5.5.0'
if (-not (Get-Module -ListAvailable -Name Pester | Where-Object Version -GE $minimum)) {
    Write-Host "Installing Pester $minimum or later for your user, which the scripts' tests need." -ForegroundColor Cyan
    Install-Module -Name Pester -MinimumVersion $minimum -Scope CurrentUser -Force -SkipPublisherCheck
}
Import-Module -Name Pester -MinimumVersion $minimum

# (Back with Set-Location -LiteralPath: Pop-Location reads [ ] in the folder it returns to as a wildcard, 2026-12-10)
$startedIn = (Get-Location).ProviderPath
$repo = Split-Path $PSScriptRoot -Parent
# (Pester goes back to the folder it started in with Set-Location -Path, which reads [ ] as a wildcard too, so a
# folder named with them is reached through a drive of its own, 2026-12-10)
if ([WildcardPattern]::ContainsWildcardCharacters($repo)) {
    $null = New-PSDrive -Name ScriptTests -PSProvider FileSystem -Root $repo -Scope Script
    Set-Location -LiteralPath 'ScriptTests:'
}
else { Set-Location -LiteralPath $repo }
try {
    $config = New-PesterConfiguration
    $config.Run.Path = if ($Path) { $Path } else { 'tests/powershell' }
    $config.Run.PassThru = $true
    if ($Name) { $config.Filter.FullName = $Name }
    $config.Output.Verbosity = 'Detailed'
    $result = Invoke-Pester -Configuration $config
    # Not Run.Exit, which would end Publish.ps1 when it runs this.
    if ($result.Result -ne 'Passed') { exit 1 }
    if ($result.PassedCount -eq 0) {
        Write-Host 'No tests ran.' -ForegroundColor Red
        exit 1
    }
}
finally {
    Set-Location -LiteralPath $startedIn
}
