# Checks the decisions that do not touch the machine. Run: powershell -File tests.ps1

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
. (Join-Path $PSScriptRoot 'routes.ps1')

$failed = 0
function Check([string]$what, [bool]$ok) {
    if ($ok) { Write-Host "ok   $what" } else { Write-Host "FAIL $what"; $script:failed++ }
}

# ---------------------------------------------------------------- addresses and settings

Check 'IPv4 accepted' ((Get-IPv4 '192.168.49.1') -eq '192.168.49.1')
Check 'spaces trimmed' ((Get-IPv4 ' 10.0.0.2 ') -eq '10.0.0.2')
Check 'injection rejected' ($null -eq (Get-IPv4 '1.2.3.4; calc'))
Check 'out of range rejected' ($null -eq (Get-IPv4 '1.2.3.256'))
Check 'loopback rejected' ($null -eq (Get-IPv4 '127.0.0.1'))
Check 'multicast rejected' ($null -eq (Get-IPv4 '224.0.0.1'))
Check 'host name rejected' ($null -eq (Get-IPv4 'phone.local'))

$c = ConvertTo-Config ('{"enabled":true,"server":"x","port":70000,"exclude":["203.0.113.10","bad","203.0.113.10","192.168.49.1"]}' | ConvertFrom-Json)
Check 'bad server reads as default' ($c.Server -eq $DefaultServer)
Check 'bad port reads as default' ($c.Port -eq $DefaultPort)
Check 'enabled kept' ($c.Enabled -eq $true)
Check 'exclude cleaned (bad, repeated, the proxy itself)' (($c.Exclude -join ',') -eq '203.0.113.10')
Check 'missing file reads as off' (-not (ConvertTo-Config $null).Enabled)
Check 'string "true" is not on' (-not (ConvertTo-Config ('{"enabled":"true"}' | ConvertFrom-Json)).Enabled)

$many = ConvertTo-Config ([pscustomobject]@{ exclude = (1..40 | ForEach-Object { "10.0.0.$_" }) })
Check "exclusion list capped at $MaxExclude" ($many.Exclude.Count -eq $MaxExclude)

$round = ConvertTo-Config ((ConvertTo-ConfigJson $c) | ConvertFrom-Json)
Check 'settings survive a write and read' ($round.Server -eq $c.Server -and $round.Port -eq $c.Port -and (($round.Exclude -join ',') -eq '203.0.113.10'))
$one = (ConvertTo-ConfigJson ([pscustomobject]@{ Enabled = $true; Server = '1.2.3.4'; Port = 1; Exclude = @('5.6.7.8') })) | ConvertFrom-Json
Check 'a single exclusion is still written as a list' ($one.exclude -is [array])

# ---------------------------------------------------------------- files

$tmpFile = Join-Path $env:TEMP ('directbridge-test-' + [guid]::NewGuid().ToString('N') + '.json')
try {
    Write-FileAtomic $tmpFile 'first'
    Write-FileAtomic $tmpFile 'second'
    Check 'a file is written and then replaced' ((Get-Content $tmpFile -Raw) -eq 'second' -and -not (Test-Path "$tmpFile.tmp"))
} catch { Check "a file is written and then replaced ($($_.Exception.Message))" $false }
finally { Remove-Item $tmpFile, "$tmpFile.tmp" -ErrorAction SilentlyContinue }

# ---------------------------------------------------------------- prefixes

$phone = ConvertTo-UInt32 '192.168.49.1'
Check 'address to number' ((ConvertTo-UInt32 '255.255.255.254') -eq 4294967294)
Check 'in /24' (Test-InPrefix $phone (ConvertTo-UInt32 '192.168.49.0') 24)
Check 'not in other /24' (-not (Test-InPrefix $phone (ConvertTo-UInt32 '192.168.0.0') 24))
Check 'in /3' (Test-InPrefix (ConvertTo-UInt32 '203.0.113.10') (ConvertTo-UInt32 '192.0.0.0') 3)
Check 'top address in the last /3' (Test-InPrefix (ConvertTo-UInt32 '255.255.255.254') (ConvertTo-UInt32 '224.0.0.0') 3)
Check '/0 holds everything' (Test-InPrefix $phone 0 0)

$covered = foreach ($a in '1.1.1.1', '8.8.8.8', '142.250.196.110', '203.0.113.10', '255.255.255.254') {
    @($TunnelPrefixes | Where-Object { $p = $_.Split('/'); Test-InPrefix (ConvertTo-UInt32 $a) (ConvertTo-UInt32 $p[0]) ([int]$p[1]) }).Count
}
Check 'eight /3 routes cover each address exactly once' ($TunnelPrefixes.Count -eq 8 -and -not ($covered | Where-Object { $_ -ne 1 }))

# ---------------------------------------------------------------- route decisions

function New-TestRoute($prefix, $hop, $idx, $metric) {
    $parts = $prefix.Split('/')
    [pscustomobject]@{ Prefix = $prefix; Network = ConvertTo-UInt32 $parts[0]; Bits = [int]$parts[1]; NextHop = $hop; Index = $idx; Metric = $metric }
}
# A PC with a cable to the office (18), Wi-Fi on the phone (4) and a full-tunnel VPN (9).
$office = @(
    (New-TestRoute '0.0.0.0/0' '192.168.0.1' 18 200),
    (New-TestRoute '0.0.0.0/0' '192.168.49.1' 4 30),
    (New-TestRoute '0.0.0.0/1' '10.200.0.1' 9 5),
    (New-TestRoute '192.168.0.0/24' '0.0.0.0' 18 356),
    (New-TestRoute '192.168.49.0/24' '0.0.0.0' 4 261),
    (New-TestRoute '192.168.49.119/32' '0.0.0.0' 4 261)
)
function New-TestAddress($ip, $len, $idx, $alias) { [pscustomobject]@{ IPAddress = $ip; PrefixLength = $len; InterfaceIndex = $idx; InterfaceAlias = $alias } }
$addresses = @(
    (New-TestAddress '192.168.0.48' 24 18 'Ethernet'),
    (New-TestAddress '192.168.49.119' 24 4 'Wi-Fi'),
    (New-TestAddress '198.18.0.1' 24 30 'DirectBridge'),
    (New-TestAddress '10.200.28.1' 16 9 'VPN'),
    (New-TestAddress '127.0.0.1' 8 1 'Loopback')
)
$a = Select-PhoneAddress $addresses '192.168.49.1' 'DirectBridge'
Check 'phone found from the Wi-Fi address and its subnet' ($a.InterfaceIndex -eq 4 -and $a.IPAddress -eq '192.168.49.119')
Check 'no phone once Wi-Fi has left its network' ($null -eq (Select-PhoneAddress ($addresses | Where-Object InterfaceIndex -ne 4) '192.168.49.1' 'DirectBridge'))
$wide = @((New-TestAddress '128.10.0.5' 1 9 'VPN'), (New-TestAddress '192.0.0.1' 3 30 'Other'))
Check 'a VPN or tunnel with a very wide prefix is not the phone network' ($null -eq (Select-PhoneAddress $wide '192.168.49.1' 'DirectBridge'))
$tunOnly = @((New-TestAddress '192.168.49.5' 24 30 'DirectBridge'))
Check 'the tunnel adapter is never the phone network' ($null -eq (Select-PhoneAddress $tunOnly '192.168.49.1' 'DirectBridge'))
Check "the phone's own gateway is found" ((@(Select-PhoneGateways $office '192.168.49.1')).Count -eq 1)

$tunTable = @($TunnelPrefixes | ForEach-Object { New-TestRoute $_ '0.0.0.0' 30 1 })
Check 'all tunnel routes present' (Test-TunnelRoutes ($office + $tunTable) 30)
Check 'a missing tunnel route is noticed' (-not (Test-TunnelRoutes ($office + $tunTable[1..7]) 30))
Check 'routes on another interface do not count' (-not (Test-TunnelRoutes ($office + $tunTable) 31))

Check 'no-internet hold grows: 30 s, 60 s, 2 min' ((Get-ProblemHoldSeconds 1) -eq 30 -and (Get-ProblemHoldSeconds 2) -eq 60 -and (Get-ProblemHoldSeconds 3) -eq 120)
Check 'no-internet hold stops at 5 min' ((Get-ProblemHoldSeconds 10) -eq 300)
$o = Get-OtherWayOut $office 4 '192.168.49.1'
Check 'other way out is the cable' ($o.Index -eq 18 -and $o.NextHop -eq '192.168.0.1')
Check 'no other way out with only the phone' ($null -eq (Get-OtherWayOut @($office[1], $office[4]) 4 '192.168.49.1'))

if ($failed) { Write-Host "$failed failed"; exit 1 } else { Write-Host 'all passed' }
