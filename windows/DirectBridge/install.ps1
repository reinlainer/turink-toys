# Installs, updates or removes DirectBridge. Needs administrator rights.
#
# Files go to Program Files\DirectBridge. The data folder in ProgramData
# belongs to administrators and is readable by everyone; the settings file
# inside it is the one file people may write. Two scheduled tasks start at
# sign-in: the agent with administrator rights (without a prompt) and the tray
# without. Both keep going on battery.

param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$Dst = Join-Path $env:ProgramFiles 'DirectBridge'
$Shortcut = Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\DirectBridge.lnk'
$Files = @(
    'agent.ps1', 'common.ps1', 'routes.ps1', 'directbridge.ps1', 'directbridge.cmd', 'install.ps1', 'tray.ps1', 'strings.ko.json',
    'tun2socks.exe', 'wintun.dll',
    'ui\theme.xaml', 'ui\flyout.xaml', 'ui\settings.xaml',
    'fonts\PretendardStd-Regular.ttf', 'fonts\PretendardStd-Medium.ttf', 'fonts\PretendardStd-SemiBold.ttf', 'fonts\PretendardStd-Bold.ttf', 'fonts\OFL.txt')
$Keep = @($Files | ForEach-Object { $_.Split('\')[0] }) + 'directbridge.ico'

function Write-InstallLog([string]$msg) {
    try { New-Item -ItemType Directory -Force $DB.Dir | Out-Null; Add-Content $DB.Log ('{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg) -Encoding UTF8 } catch { }
}

# conhost --headless keeps the console of the hidden PowerShell from flashing
# up. It also hides the script's exit code from the task scheduler, so a task
# that ends is not restarted by it; the tray starts the agent again instead.
function Register-Task([string]$name, [string]$script, [string]$runLevel, [string]$extra, [string]$description) {
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless powershell.exe -NoProfile -ExecutionPolicy Bypass {0} -File "{1}"' -f $extra, (Join-Path $Dst $script))
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel $runLevel
    # Priority 4 is normal; the default (7) would run the agent and the tun2socks
    # it starts, which carries all traffic, below normal.
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable -Priority 4
    Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description $description -Force | Out-Null
}

# The tray goes first: it would otherwise start the agent again while it is being stopped.
function Stop-Tray {
    Stop-ScheduledTask -TaskName $TrayTask -ErrorAction SilentlyContinue
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
        Where-Object { $_.CommandLine -match '\\tray\.ps1' -and $_.CommandLine -notmatch '-SaveIcon|-Preview' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

# Asks a running agent to put everything back and end, and waits for it. The
# stop file stays until the agent starts again, so nothing restarts it meanwhile.
function Stop-Agent {
    if (Test-Path $DB.Dir) { Write-TextFile $DB.Stop '' }
    if (-not (Test-AgentRunning)) { return }
    foreach ($i in 1..60) { if (-not (Test-AgentRunning)) { return }; Start-Sleep -Milliseconds 300 }
    Stop-ScheduledTask -TaskName $AgentTask -ErrorAction SilentlyContinue
    Write-InstallLog 'the running agent did not stop by itself and was ended'
}

# Whatever an agent that was ended (or crashed earlier) left behind: tun2socks,
# routes, the changed interface setting. The agent being installed does it when
# it is here (an older installed copy may not know -CleanUp); a removal, which
# runs from a copy of this file alone, uses the installed one.
function Invoke-CleanUp {
    $agent = @((Join-Path $PSScriptRoot 'agent.ps1'), (Join-Path $Dst 'agent.ps1')) | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $agent) { return }
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $agent -CleanUp
}

# Starts a task and waits until it runs. Right after a stop the scheduler may
# still count the old run and ignore a start, so it waits and tries again.
function Start-Task([string]$name, [scriptblock]$isRunning) {
    foreach ($try in 1..3) {
        foreach ($i in 1..20) { if ((Get-ScheduledTask -TaskName $name).State -ne 'Running') { break }; Start-Sleep -Milliseconds 250 }
        Start-ScheduledTask -TaskName $name
        foreach ($i in 1..20) { if (& $isRunning) { return }; Start-Sleep -Milliseconds 250 }
    }
    throw "$name did not start."
}

try {
    Stop-Tray
    Stop-Agent
    Invoke-CleanUp

    if ($Uninstall) {
        # The agent was the one to put the network back; with it stopped, the rest goes.
        Unregister-ScheduledTask -TaskName $AgentTask -Confirm:$false -ErrorAction SilentlyContinue
        Unregister-ScheduledTask -TaskName $TrayTask -Confirm:$false -ErrorAction SilentlyContinue
        Remove-Item $DB.Dir -Recurse -Force -ErrorAction SilentlyContinue
        Remove-Item $Shortcut -Force -ErrorAction SilentlyContinue
        Remove-Item $Dst -Recurse -Force -ErrorAction SilentlyContinue
        exit 0
    }

    $src = $PSScriptRoot
    foreach ($f in $Files) { if (-not (Test-Path (Join-Path $src $f))) { throw "$f is missing next to install.ps1 (run prepare.ps1 first)" } }

    New-Item -ItemType Directory -Force (Join-Path $Dst 'ui'), (Join-Path $Dst 'fonts') | Out-Null
    # Only changed files are copied: Windows' font cache keeps the installed
    # fonts open, and an unchanged file needs no copy anyway.
    if ((Resolve-Path $src).Path -ne (Resolve-Path $Dst).Path) {
        foreach ($f in $Files) {
            $from = Join-Path $src $f; $to = Join-Path $Dst $f
            if ((Test-Path $to) -and (Get-FileHash $from).Hash -eq (Get-FileHash $to).Hash) { continue }
            Copy-Item $from $to -Force
        }
    }
    Get-ChildItem $Dst | Where-Object { $Keep -notcontains $_.Name } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

    # Start menu entry that opens the settings window.
    $ico = Join-Path $Dst 'directbridge.ico'
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File (Join-Path $Dst 'tray.ps1') -SaveIcon $ico
    $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut($Shortcut)
    $lnk.TargetPath = 'conhost.exe'
    $lnk.Arguments = ('--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "{0}" -Open' -f (Join-Path $Dst 'tray.ps1'))
    $lnk.IconLocation = "$ico,0"
    $lnk.Description = 'DirectBridge'
    $lnk.Save()

    # The elevated agent acts on what this folder holds, so it belongs to
    # administrators (whoever created it before), everyone may read it, and only
    # the person who installed may write the settings file inside.
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    New-Item -ItemType Directory -Force $DB.Dir | Out-Null
    & icacls $DB.Dir /setowner '*S-1-5-32-544' /T /C /Q | Out-Null
    & icacls $DB.Dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-32-545:(OI)(CI)RX' | Out-Null
    if ($LASTEXITCODE) { throw 'Could not set the data folder permissions.' }
    Get-ChildItem $DB.Dir -File | ForEach-Object { & icacls $_.FullName /reset /Q | Out-Null }
    if (-not (Test-Path $DB.Config)) {
        Write-TextFile $DB.Config (ConvertTo-ConfigJson ([pscustomobject]@{ Enabled = $true; Server = $DefaultServer; Port = $DefaultPort; Exclude = @() }))
    }
    & icacls $DB.Config /grant "*${user}:(M)" | Out-Null
    if ($LASTEXITCODE) { throw 'Could not let you change the settings file.' }

    Register-Task $AgentTask 'agent.ps1' 'Highest' '' 'DirectBridge: sends internet traffic through the DirectBridge phone while its Wi-Fi Direct network is connected.'
    Register-Task $TrayTask 'tray.ps1' 'Limited' '-STA' 'DirectBridge: tray icon and settings; starts the agent again if it ends.'
    Remove-Item $DB.Stop -Force -ErrorAction SilentlyContinue
    Start-Task $AgentTask { Test-AgentRunning }
    Start-Task $TrayTask { [bool](Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match '\\tray\.ps1' -and $_.CommandLine -notmatch '-SaveIcon|-Preview' }) }
    Write-InstallLog 'installed'
    exit 0
} catch {
    Write-InstallLog "install error: $($_.Exception.Message)"
    exit 1
}
