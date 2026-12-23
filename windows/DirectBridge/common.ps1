# Shared by the agent, the command line, the installer and the tray.

# DirectBridge serves its HTTP proxy and SOCKS5 together on this port of the
# Wi-Fi Direct network its phone opens, telling them apart by the first byte.
$DefaultServer = '192.168.49.1'
$DefaultPort = 8282
$MaxExclude = 32

$AgentTask = 'DirectBridge'
$TrayTask = 'DirectBridge Tray'
$AgentMutex = 'Global\DirectBridgeAgent'

$DataDir = Join-Path $env:ProgramData 'DirectBridge'
$DB = [pscustomobject]@{
    Dir    = $DataDir
    Config = Join-Path $DataDir 'config.json'
    Status = Join-Path $DataDir 'status.json'
    State  = Join-Path $DataDir 'state.json'
    Stop   = Join-Path $DataDir 'stop'      # present while the agent is meant to be stopped (update, removal)
    Log    = Join-Path $DataDir 'directbridge.log'
    TunLog = Join-Path $DataDir 'tun2socks.log'
}

# ---------------------------------------------------------------- addresses

function ConvertTo-UInt32([string]$ip) {
    $b = [System.Net.IPAddress]::Parse($ip).GetAddressBytes()
    ([uint32]$b[0] -shl 24) -bor ([uint32]$b[1] -shl 16) -bor ([uint32]$b[2] -shl 8) -bor [uint32]$b[3]
}

function Test-InPrefix([uint32]$addr, [uint32]$network, [int]$bits) {
    if ($bits -le 0) { return $true }
    $shift = 32 - $bits
    ($addr -shr $shift) -eq ($network -shr $shift)
}

# A usable unicast IPv4 address in dotted form, or $null. Host names are not
# accepted: values from the settings file reach routes and command lines.
function Get-IPv4([string]$s) {
    if ($s -notmatch '^\s*(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\s*$') { return $null }
    $parts = $Matches[1..4] | ForEach-Object { [int]$_ }
    if ($parts | Where-Object { $_ -gt 255 }) { return $null }
    if ($parts[0] -eq 0 -or $parts[0] -eq 127 -or $parts[0] -ge 224) { return $null }
    $parts -join '.'
}

# ---------------------------------------------------------------- settings

# The settings file belongs to the person, so every value is checked and
# anything that does not parse reads as its default (or is dropped, for the
# exclusion list) instead of reaching a route or a command line.
function ConvertTo-Config($raw) {
    $cfg = [pscustomobject]@{ Enabled = $false; Server = $DefaultServer; Port = $DefaultPort; Exclude = @() }
    if (-not $raw) { return $cfg }
    $cfg.Enabled = ($raw.enabled -is [bool]) -and $raw.enabled
    $s = Get-IPv4 ([string]$raw.server)
    if ($s) { $cfg.Server = $s }
    $port = 0
    if ([int]::TryParse([string]$raw.port, [ref]$port) -and $port -ge 1 -and $port -le 65535) { $cfg.Port = $port }
    $seen = @{}
    foreach ($h in @($raw.exclude)) {
        $ip = Get-IPv4 ([string]$h)
        if (-not $ip -or $seen[$ip] -or $ip -eq $cfg.Server) { continue }
        $seen[$ip] = $true
        $cfg.Exclude += $ip
        if ($cfg.Exclude.Count -ge $MaxExclude) { break }
    }
    $cfg
}

function Read-JsonFile([string]$path) {
    try { Get-Content $path -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json } catch { $null }
}

function Read-Config { ConvertTo-Config (Read-JsonFile $DB.Config) }

function Write-TextFile([string]$path, [string]$text) {
    [System.IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding $false))
}

# Readers never see half a file. A reader holding the file open for that moment
# makes the swap fail, so it is tried a few times.
function Write-FileAtomic([string]$path, [string]$text) {
    Write-TextFile "$path.tmp" $text
    foreach ($i in 1..5) {
        try {
            # [NullString]: PowerShell would pass $null to a string parameter as "", an invalid path.
            if (Test-Path $path) { [System.IO.File]::Replace("$path.tmp", $path, [NullString]::Value) } else { [System.IO.File]::Move("$path.tmp", $path) }
            return
        } catch { if ($i -eq 5) { throw } ; Start-Sleep -Milliseconds 40 }
    }
}

function ConvertTo-ConfigJson($cfg) {
    [ordered]@{ enabled = [bool]$cfg.Enabled; server = $cfg.Server; port = $cfg.Port; exclude = @($cfg.Exclude) } | ConvertTo-Json
}

# The folder belongs to administrators; only the file itself is the person's
# to write, so it is rewritten in place rather than replaced.
function Write-Config($cfg) {
    if (-not (Test-Path $DB.Config)) { throw 'DirectBridge is not installed.' }
    $clean = ConvertTo-Config ([pscustomobject]@{ enabled = $cfg.Enabled; server = $cfg.Server; port = $cfg.Port; exclude = @($cfg.Exclude) })
    Write-TextFile $DB.Config (ConvertTo-ConfigJson $clean)
}

# ---------------------------------------------------------------- status

function ConvertTo-Unix([datetime]$t) { [int64]($t.ToUniversalTime() - [datetime]'1970-01-01').TotalSeconds }

# States: off, waiting (switched on, the phone's network is not there or the
# proxy does not answer), on, problem (the proxy answered but no internet came
# through; back on the normal route for a while), stopped (not running).
# "Stopped" is decided by whether the agent runs, not by the file's age, which
# also grows while the PC sleeps.
function Read-Status {
    $s = Read-JsonFile $DB.Status
    $running = Test-AgentRunning
    if (-not $s) { return [pscustomobject]@{ state = $(if ($running) { 'waiting' } else { 'stopped' }); detail = '' } }
    if (-not $running) { $s.state = 'stopped'; $s.detail = '' }
    $s
}

# Whether an agent holds its single-instance mutex. From a process without
# administrator rights the mutex can be seen but not opened, which still
# answers the question.
function Test-AgentRunning {
    $m = $null
    try {
        if ([System.Threading.Mutex]::TryOpenExisting($AgentMutex, [ref]$m)) { $m.Dispose(); return $true }
        return $false
    } catch {
        # PowerShell wraps the .NET exception of a method call.
        $e = $_.Exception
        return ($e -is [System.UnauthorizedAccessException] -or $e.InnerException -is [System.UnauthorizedAccessException])
    }
}
