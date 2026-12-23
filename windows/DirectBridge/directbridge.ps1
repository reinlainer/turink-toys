# DirectBridge command line. Settings changes need no administrator rights;
# install and uninstall ask Windows for approval once.

param([Parameter(Position = 0)][string]$Command = 'help', [Parameter(Position = 1)][string]$Arg1, [Parameter(Position = 2)][string]$Arg2)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$Usage = @'
DirectBridge for Windows

Sends this PC's internet traffic through the DirectBridge phone whenever the
phone's Wi-Fi Direct network is connected, and puts everything back when it is not.

  directbridge status                 show what the tunnel is doing
  directbridge on | off               switch the tunnel on or off
  directbridge target ADDRESS[:PORT]  use another SOCKS5 proxy (IPv4 only)
  directbridge target default         back to the phone (192.168.49.1:8282)
  directbridge exclude                list hosts kept off the tunnel
  directbridge exclude add ADDRESS    keep a host on the PC's other way out
  directbridge exclude remove ADDRESS
  directbridge install                install or update (asks for administrator approval once;
                                      afterwards it starts by itself at sign-in)
  directbridge uninstall              remove it and put the network back
'@

$StateText = @{
    off     = 'Off'
    waiting = "Waiting for the phone's Wi-Fi Direct network"
    on      = 'On: internet traffic goes through the phone'
    problem = 'The phone answered but no internet came through; using the normal route for now'
    stopped = 'DirectBridge is not running'
}

# True only in an elevated window: with UAC an administrator's normal token is not in the role.
function Test-Admin {
    ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Show-Status {
    if (-not (Test-Path $DB.Config)) { throw 'DirectBridge is not installed. Run "directbridge install".' }
    $cfg = Read-Config
    $s = Read-Status
    Write-Host $StateText[$s.state]
    if ($s.state -ne 'stopped' -and $s.since) { Write-Host ('Since: ' + ([datetime]'1970-01-01').AddSeconds($s.since).ToLocalTime().ToString('HH:mm:ss')) }
    if ($s.interface) { Write-Host "Through: $($s.interface)" }
    $notes = @{
        'no-answer'    = 'The phone network is there but DirectBridge on the phone does not answer.'
        'start-failed' = 'The tunnel could not start; trying again shortly.'
        'no-internet'  = 'No internet came through the phone; trying again shortly.'
        'stopped'      = 'DirectBridge was stopped.'
    }
    if ($s.detail) { Write-Host "Note: $($notes[$s.detail])" }
    $def = if ($cfg.Server -eq $DefaultServer -and $cfg.Port -eq $DefaultPort) { ' (DirectBridge default)' } else { '' }
    Write-Host "Proxy: $($cfg.Server):$($cfg.Port)$def"
    Write-Host ('Switched: ' + $(if ($cfg.Enabled) { 'on' } else { 'off' }))
    if ($cfg.Exclude.Count) { Write-Host "Kept off the tunnel: $($cfg.Exclude -join ', ')" }
}

# Runs install.ps1 with administrator rights (Windows asks for approval when
# this window has none). Removal deletes the installed folder, so it runs from
# a copy of the two files it needs.
function Invoke-Installer([switch]$Uninstall) {
    $installer = Join-Path $PSScriptRoot 'install.ps1'
    if ($Uninstall) {
        $tmp = Join-Path $env:TEMP ('directbridge-' + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory $tmp | Out-Null
        Copy-Item $installer, (Join-Path $PSScriptRoot 'common.ps1') $tmp
        $installer = Join-Path $tmp 'install.ps1'
    }
    $argList = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$installer`"")
    if ($Uninstall) { $argList += '-Uninstall' }
    if (Test-Admin) {
        $proc = Start-Process powershell -WindowStyle Hidden -Wait -PassThru -ArgumentList $argList
    } else {
        $proc = Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList $argList
    }
    if ($tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
    if ($proc.ExitCode -ne 0) { throw "The administrator step did not finish (exit $($proc.ExitCode)). See $($DB.Log)." }
}

switch ($Command) {
    'status' { Show-Status }
    { $_ -in 'on', 'off' } {
        $cfg = Read-Config
        $cfg.Enabled = ($Command -eq 'on')
        Write-Config $cfg
        Write-Host "Switched $Command. It takes effect within a few seconds."
    }
    'target' {
        if (-not $Arg1) { throw 'Give an address, for example: directbridge target 192.168.49.1:8282' }
        $cfg = Read-Config
        if ($Arg1 -eq 'default') { $cfg.Server = $DefaultServer; $cfg.Port = $DefaultPort }
        else {
            $hostPart, $portPart = $Arg1.Split(':', 2)
            $ip = Get-IPv4 $hostPart
            if (-not $ip) { throw "'$hostPart' is not an IPv4 address; host names are not accepted." }
            $port = $DefaultPort
            if ($portPart -and (-not [int]::TryParse($portPart, [ref]$port) -or $port -lt 1 -or $port -gt 65535)) { throw "'$portPart' is not a port number (1-65535)." }
            $cfg.Server = $ip; $cfg.Port = $port
        }
        Write-Config $cfg
        Write-Host "Proxy set to $($cfg.Server):$($cfg.Port)."
    }
    'exclude' {
        $cfg = Read-Config
        if (-not $Arg1) {
            if (-not $cfg.Exclude.Count) { Write-Host 'No hosts are kept off the tunnel.' } else { $cfg.Exclude }
            break
        }
        $ip = Get-IPv4 $Arg2
        if (-not $ip) { throw "'$Arg2' is not an IPv4 address." }
        if ($Arg1 -eq 'add') { $cfg.Exclude = @($cfg.Exclude) + $ip }
        elseif ($Arg1 -eq 'remove') { $cfg.Exclude = @($cfg.Exclude | Where-Object { $_ -ne $ip }) }
        else { throw 'Use exclude add or exclude remove.' }
        Write-Config $cfg
        Write-Host ('Kept off the tunnel: ' + ((Read-Config).Exclude -join ', '))
    }
    'install' {
        Invoke-Installer
        Write-Host "Installed. The tunnel comes on by itself whenever the phone's Wi-Fi Direct network is connected."
    }
    'uninstall' {
        Invoke-Installer -Uninstall
        Write-Host 'Removed. Network settings are back to normal.'
    }
    default { Write-Host $Usage }
}
