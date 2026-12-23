# DirectBridge agent for Windows.
#
# Runs with administrator rights in the signed-in person's session, started by
# the "DirectBridge" scheduled task at sign-in (and again by the tray if it
# ends). Once a second it decides whether this PC's internet traffic should go
# through the DirectBridge phone: whenever the phone's proxy sits on a directly
# attached network (its Wi-Fi Direct network) and answers, tun2socks carries all
# IPv4 traffic to its SOCKS5 through a Wintun adapter, and everything is put
# back when it does not.
#
# Windows rules learned on a PC with a cable, a VPN and a NAC agent:
#  - The phone hands out itself as the Wi-Fi gateway but only serves its proxy.
#    That default route is removed whenever it appears, so traffic that is not
#    tunnelled (security agents included) keeps its earlier way out.
#  - The tunnel takes eight /3 routes (routes.ps1).
#  - Weak host send on the phone's interface (and weak host receive on the
#    tunnel) lets programs that bind to the Wi-Fi address use the tunnel.
#  - Excluded hosts (a security agent's management server that only answers
#    the office network) keep the PC's other way out.
#  - Reaching the phone is checked every second from the Wi-Fi address; the
#    slower internet check runs in the background so it never delays that.
#
# Everything it changes is written to state.json before the change, so a run
# that ends without cleaning up (crash, forced end, power loss) is undone by the
# next one, or by "agent.ps1 -CleanUp" (the installer runs it).
#
# A Windows service would be simpler, but Smart App Control blocks unsigned
# programs that the service manager starts. Scripts run by the signed
# PowerShell host, and the released tun2socks, are allowed.

# CmdletBinding makes an unknown switch an error instead of being ignored.
[CmdletBinding()]
param(
    [switch]$Echo,      # also print the log (when run by hand)
    [switch]$CleanUp    # undo whatever state.json records, end any tun2socks of ours, and exit
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
. (Join-Path $PSScriptRoot 'routes.ps1')

$BinDir = $PSScriptRoot
$Tun2socks = Join-Path $BinDir 'tun2socks.exe'
$TunName = 'DirectBridge'
$TunAddr = '198.18.0.1'
$DnsServers = @('1.1.1.1', '8.8.8.8')

$MissesToDrop = 3          # unreachable checks in a row (one a second) before turning off
$ProbeEverySec = 10        # internet checks while on
$ProbeGraceSec = 20        # a new adapter's address and DNS take a few seconds
$FailsToDrop = 2           # failed internet checks in a row, after the grace, before turning off
$RetryHoldSec = 30         # wait after the tunnel itself could not start
$LeftoverRetrySec = 30     # how often to retry undoing a change that could not be undone
$StatusRefreshSec = 10     # status rewrite when nothing changes, so readers know the agent is alive
$LogMax = 1MB

function Write-Log([string]$msg) {
    $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
    try {
        if ((Test-Path $DB.Log) -and (Get-Item $DB.Log).Length -gt $LogMax) {
            Set-Content $DB.Log (Get-Content $DB.Log -Encoding UTF8 | Select-Object -Last 2000) -Encoding UTF8
        }
        Add-Content $DB.Log $line -Encoding UTF8
    } catch { }
    if ($Echo) { Write-Host $line }
}

# ---------------------------------------------------------------- the machine

function Get-RouteTable {
    $metrics = @{}
    Get-NetIPInterface -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object { $metrics[[int]$_.ifIndex] = [int]$_.InterfaceMetric }
    Get-NetRoute -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object {
        $parts = $_.DestinationPrefix.Split('/')
        [pscustomobject]@{
            Prefix  = $_.DestinationPrefix
            Network = ConvertTo-UInt32 $parts[0]
            Bits    = [int]$parts[1]
            NextHop = $_.NextHop
            Index   = [int]$_.ifIndex
            Metric  = [int]$_.RouteMetric + [int]$metrics[[int]$_.ifIndex]
            Route   = $_
        }
    }
}

# The phone's interface and this PC's address on the phone's network, or $null.
function Get-PhonePath([string]$server) {
    $a = Select-PhoneAddress (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue) $server $TunName
    if (-not $a) { return $null }
    [pscustomobject]@{ Index = [int]$a.InterfaceIndex; Alias = $a.InterfaceAlias; Local = $a.IPAddress }
}

function Remove-PhoneGateways($table, [string]$server) {
    $n = 0
    foreach ($r in Select-PhoneGateways $table $server) {
        try { $r.Route | Remove-NetRoute -Confirm:$false -ErrorAction Stop; $n++ } catch { }
    }
    if ($n) { Write-Log "removed the phone's default route ($n)" }
}

# Connects from this PC's address on the phone's network, so the check leaves
# through that interface and is never answered by the tunnel itself.
function Test-Reach([string]$local, [string]$server, [int]$port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $client.Client.Bind((New-Object System.Net.IPEndPoint ([System.Net.IPAddress]::Parse($local)), 0))
        $task = $client.ConnectAsync($server, $port)
        return ($task.Wait(1500) -and $client.Connected)
    } catch { return $false } finally { $client.Close() }
}

# The internet check runs in the background and is collected on later ticks.
# It ignores the system proxy setting: it must test the route itself.
Add-Type -AssemblyName System.Net.Http
$HttpHandler = New-Object System.Net.Http.HttpClientHandler
$HttpHandler.UseProxy = $false
$Http = New-Object System.Net.Http.HttpClient($HttpHandler)
$Http.Timeout = [TimeSpan]::FromSeconds(6)
function Start-Probe { $Http.GetStringAsync('http://www.msftconnecttest.com/connecttest.txt') }
function Read-Probe($task) {
    if (-not $task.IsCompleted) { return $null }
    ($task.Status -eq 'RanToCompletion') -and ($task.Result.Trim() -eq 'Microsoft Connect Test')
}

# ---------------------------------------------------------------- tunnel up and down

function Save-State($st) { Write-FileAtomic $DB.State ($st | ConvertTo-Json -Depth 4) }

function Set-WeakHostSend([int]$index, [string]$value) {
    Set-NetIPInterface -InterfaceIndex $index -AddressFamily IPv4 -WeakHostSend $value -ErrorAction Stop
}

# Any tun2socks driving the DirectBridge adapter: the one this run started, or
# one left running by an agent that was ended (whichever folder it ran from).
function Stop-Tun2socks {
    $ids = @(Get-CimInstance Win32_Process -Filter "Name='tun2socks.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match "tun://$TunName(\s|$)" } | ForEach-Object { [int]$_.ProcessId })
    foreach ($id in $ids) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
    foreach ($id in $ids) { try { [void](Get-Process -Id $id -ErrorAction Stop).WaitForExit(3000) } catch { } }
    # Wintun removes the adapter shortly after its owner ends; a new tunnel must not find the old one.
    foreach ($i in 1..15) {
        if (-not (Get-NetAdapter -Name $TunName -ErrorAction SilentlyContinue)) { break }
        Start-Sleep -Milliseconds 200
    }
}

function Start-Tunnel($cfg, $path) {
    $st = [ordered]@{ ProxyIndex = $path.Index; WeakSendBefore = ''; Excluded = @() }
    Save-State $st

    # Only routes made here are recorded, so routes the person or another
    # program already had are never taken away.
    $other = Get-OtherWayOut (Get-RouteTable) $path.Index $cfg.Server
    if ($other) {
        foreach ($h in $cfg.Exclude) {
            if (Get-NetRoute -AddressFamily IPv4 -DestinationPrefix "$h/32" -InterfaceIndex $other.Index -ErrorAction SilentlyContinue) { continue }
            try {
                New-NetRoute -DestinationPrefix "$h/32" -InterfaceIndex $other.Index -NextHop $other.NextHop -RouteMetric 0 -PolicyStore ActiveStore -ErrorAction Stop | Out-Null
                $st.Excluded += [ordered]@{ Prefix = "$h/32"; Index = $other.Index; NextHop = $other.NextHop }
                Save-State $st
            } catch { Write-Log "exclude ${h}: $($_.Exception.Message)" }
        }
        if ($cfg.Exclude.Count) { Write-Log "kept off the tunnel via if $($other.Index) ($($other.NextHop)): $($cfg.Exclude -join ', ')" }
    } elseif ($cfg.Exclude.Count) { Write-Log 'no other way out; excluded hosts go through the tunnel too' }

    # tun2socks's own connections to the proxy are bound to the phone's
    # interface, so they never fall into the tunnel's routes.
    Stop-Tun2socks
    $proc = Start-Process -FilePath $Tun2socks -WorkingDirectory $BinDir -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput $DB.TunLog -RedirectStandardError "$($DB.TunLog).err" `
        -ArgumentList @('--device', "tun://$TunName", '--proxy', "socks5://$($cfg.Server):$($cfg.Port)", '--interface', "`"$($path.Alias)`"", '--loglevel', 'error')
    $Run.Child = $proc

    $tun = $null
    foreach ($i in 1..50) {
        if ($proc.HasExited) { throw 'tun2socks ended early; see tun2socks.log.err' }
        $tun = Get-NetAdapter -Name $TunName -ErrorAction SilentlyContinue
        if ($tun) { break }
        Start-Sleep -Milliseconds 200
    }
    if (-not $tun) { throw 'the tunnel adapter did not appear' }
    $Run.TunIndex = [int]$tun.ifIndex

    New-NetIPAddress -InterfaceIndex $tun.ifIndex -IPAddress $TunAddr -PrefixLength 24 -ErrorAction SilentlyContinue | Out-Null
    # Replies to traffic sent from the Wi-Fi address come back in here.
    Set-NetIPInterface -InterfaceIndex $tun.ifIndex -AddressFamily IPv4 -InterfaceMetric 1 -WeakHostReceive Enabled
    Set-DnsClientServerAddress -InterfaceIndex $tun.ifIndex -ServerAddresses $DnsServers
    foreach ($prefix in $TunnelPrefixes) {
        New-NetRoute -DestinationPrefix $prefix -InterfaceIndex $tun.ifIndex -NextHop '0.0.0.0' -RouteMetric 0 -PolicyStore ActiveStore -ErrorAction SilentlyContinue | Out-Null
    }
    if (-not (Test-TunnelRoutes (Get-RouteTable) $tun.ifIndex)) { throw 'the tunnel routes could not be added' }

    # Programs that bind to the Wi-Fi address would otherwise only be sent out
    # of Wi-Fi, where nothing but the proxy answers. The earlier value is saved
    # before the change so it can always be put back.
    try {
        $st.WeakSendBefore = [string](Get-NetIPInterface -InterfaceIndex $path.Index -AddressFamily IPv4).WeakHostSend
        Save-State $st
        Set-WeakHostSend $path.Index 'Enabled'
    } catch { Write-Log "weak host send on if $($path.Index): $($_.Exception.Message)" }
    Clear-DnsClientCache -ErrorAction SilentlyContinue
}

# Undoes everything state.json records, whether this run made it or an earlier
# one. What cannot be undone yet (the phone's Wi-Fi adapter is gone) stays
# recorded and is tried again later.
function Stop-Tunnel {
    $st = Read-JsonFile $DB.State
    $tun = Get-NetAdapter -Name $TunName -ErrorAction SilentlyContinue
    if ($tun) {
        foreach ($prefix in $TunnelPrefixes) { Remove-NetRoute -DestinationPrefix $prefix -InterfaceIndex $tun.ifIndex -Confirm:$false -ErrorAction SilentlyContinue }
    }
    Stop-Tun2socks
    $Run.Child = $null; $Run.TunIndex = 0
    $keepWeakSend = ''
    if ($st) {
        foreach ($r in @($st.Excluded)) {
            if ($r) { Remove-NetRoute -DestinationPrefix $r.Prefix -InterfaceIndex $r.Index -NextHop $r.NextHop -Confirm:$false -ErrorAction SilentlyContinue }
        }
        if ($st.WeakSendBefore) {
            try { Set-WeakHostSend $st.ProxyIndex $st.WeakSendBefore }
            catch { $keepWeakSend = $st.WeakSendBefore; Write-Log "weak host send on if $($st.ProxyIndex) not put back yet: $($_.Exception.Message)" }
        }
    }
    Clear-DnsClientCache -ErrorAction SilentlyContinue
    if ($keepWeakSend) { Save-State ([ordered]@{ ProxyIndex = $st.ProxyIndex; WeakSendBefore = $keepWeakSend; Excluded = @() }) }
    else { Remove-Item $DB.State -Force -ErrorAction SilentlyContinue }
}

if ($CleanUp) {
    $Run = @{ Child = $null; TunIndex = 0 }
    Stop-Tunnel
    exit 0
}

# ---------------------------------------------------------------- status

function Set-Status($cfg, [string]$state, [string]$iface = '', [string]$detail = '') {
    $now = Get-Date
    if ($state -ne $Run.Cur) { $Run.Cur = $state; $Run.Since = $now }
    $key = "$state|$($cfg.Server)|$($cfg.Port)|$iface|$detail"
    if ($key -eq $Run.Written -and ($now - $Run.WrittenAt).TotalSeconds -lt $StatusRefreshSec) { return }
    $body = [ordered]@{ state = $state; since = (ConvertTo-Unix $Run.Since); server = $cfg.Server; port = $cfg.Port; interface = $iface; detail = $detail; updated = (ConvertTo-Unix $now) }
    try { Write-FileAtomic $DB.Status ($body | ConvertTo-Json -Compress); $Run.Written = $key; $Run.WrittenAt = $now } catch { Write-Log "status not written: $($_.Exception.Message)" }
}

# ---------------------------------------------------------------- one decision a second

$Never = [datetime]::MinValue
$Run = @{
    Up = $false; UpKey = ''; UpPath = $null; UpAt = $Never; Child = $null; TunIndex = 0
    Misses = 0; Fails = 0; HoldUntil = $Never; RetryAt = $Never; Problems = 0; LeftoverAt = $Never
    Probe = $null; LastProbe = $Never
    Cur = ''; Since = (Get-Date); Written = ''; WrittenAt = $Never
}

function Stop-Up([string]$why) {
    Stop-Tunnel
    $Run.Up = $false; $Run.UpPath = $null; $Run.Probe = $null
    Write-Log "off ($why)"
}

# While up: is everything still as it was when the tunnel came on?
function Watch-Up($cfg, [string]$key, $table, [datetime]$now) {
    if (-not $cfg.Enabled) { Stop-Up 'switched off'; return }
    if ($key -ne $Run.UpKey) { Stop-Up 'settings changed'; return }
    if (-not ($Run.Child -and -not $Run.Child.HasExited)) { Stop-Up 'tun2socks stopped'; return }
    if (-not (Test-TunnelRoutes $table $Run.TunIndex)) { Stop-Up 'tunnel routes missing'; return }
    if (-not (Test-Reach $Run.UpPath.Local $cfg.Server $cfg.Port)) {
        if (++$Run.Misses -ge $MissesToDrop) { Stop-Up 'proxy unreachable' }
        return
    }
    $Run.Misses = 0
    if ($Run.Probe) {
        $ok = Read-Probe $Run.Probe
        if ($null -ne $ok) {
            $Run.Probe = $null
            if ($ok) { $Run.Fails = 0; $Run.Problems = 0 }
            elseif (($now - $Run.UpAt).TotalSeconds -ge $ProbeGraceSec -and ++$Run.Fails -ge $FailsToDrop) {
                Stop-Up 'no internet through the proxy'
                $Run.Problems++
                $Run.HoldUntil = $now.AddSeconds((Get-ProblemHoldSeconds $Run.Problems))
                return
            }
        }
    }
    if (-not $Run.Probe -and ($now - $Run.LastProbe).TotalSeconds -ge $ProbeEverySec) {
        $Run.Probe = Start-Probe; $Run.LastProbe = $now
    }
}

function Invoke-Tick {
    $cfg = Read-Config
    $now = Get-Date
    $key = "$($cfg.Server):$($cfg.Port)|$($cfg.Exclude -join ',')"
    $table = $null
    $path = $null
    if ($cfg.Enabled) {
        $table = Get-RouteTable
        $path = Get-PhonePath $cfg.Server
        if ($path) { Remove-PhoneGateways $table $cfg.Server }
    }

    if ($Run.Up) {
        if (-not $table) { $table = Get-RouteTable }
        Watch-Up $cfg $key $table $now
        if ($Run.Up) { Set-Status $cfg 'on' $Run.UpPath.Alias; return }
        # Just brought down: look again, the network may have changed with it.
        if ($cfg.Enabled) { $path = Get-PhonePath $cfg.Server }
    }

    # Down. A change that could not be undone earlier is tried again now and then.
    if ((Test-Path $DB.State) -and ($now - $Run.LeftoverAt).TotalSeconds -ge $LeftoverRetrySec) {
        $Run.LeftoverAt = $now
        Stop-Tunnel
    }
    $Run.Misses = 0; $Run.Fails = 0
    if (-not $cfg.Enabled) { $Run.HoldUntil = $Never; $Run.Problems = 0; Set-Status $cfg 'off'; return }
    if ($now -lt $Run.HoldUntil) { Set-Status $cfg 'problem' '' 'no-internet'; return }
    if (-not $path) { $Run.Problems = 0; Set-Status $cfg 'waiting'; return }
    if ($now -lt $Run.RetryAt) { Set-Status $cfg 'waiting' $path.Alias 'start-failed'; return }
    if (-not (Test-Reach $path.Local $cfg.Server $cfg.Port)) { Set-Status $cfg 'waiting' $path.Alias 'no-answer'; return }
    try {
        Start-Tunnel $cfg $path
        $Run.Up = $true; $Run.UpKey = $key; $Run.UpPath = $path; $Run.UpAt = $now; $Run.LastProbe = $Never; $Run.Probe = $null
        Write-Log "on: socks5://$($cfg.Server):$($cfg.Port) via $($path.Alias) ($($path.Local))"
        Set-Status $cfg 'on' $path.Alias
    } catch {
        # Trying again every second would churn routes and adapters.
        Write-Log "could not start: $($_.Exception.Message)"
        Stop-Tunnel
        $Run.RetryAt = $now.AddSeconds($RetryHoldSec)
        Set-Status $cfg 'waiting' $path.Alias 'start-failed'
    }
}

# ---------------------------------------------------------------- run

$mutex = New-Object System.Threading.Mutex($false, $AgentMutex)
if (-not $mutex.WaitOne(0)) { Write-Host 'DirectBridge is already running.'; exit 0 }

New-Item -ItemType Directory -Force $DB.Dir | Out-Null
Remove-Item $DB.Stop -Force -ErrorAction SilentlyContinue
Write-Log 'agent started'
if (Test-Path $DB.State) { Write-Log 'cleaning up after an earlier run' }
Stop-Tunnel

$lastError = ''
try {
    # The stop file is left in place on the way out: the tray reads it as
    # "stopped on purpose" and does not start the agent again.
    while (-not (Test-Path $DB.Stop)) {
        # One failed pass must not end the agent, which alone can undo the tunnel.
        try { Invoke-Tick; $lastError = '' }
        catch {
            $msg = "$($_.Exception.Message) (line $($_.InvocationInfo.ScriptLineNumber))"
            if ($msg -ne $lastError) { Write-Log "error: $msg" }
            $lastError = $msg
        }
        Start-Sleep -Seconds 1
    }
} finally {
    if ($Run.Up -or (Test-Path $DB.State)) { Stop-Tunnel; Write-Log 'off (agent stopping)' }
    Set-Status (Read-Config) 'off' '' 'stopped'
    Write-Log 'agent stopped'
    $mutex.ReleaseMutex()
}
