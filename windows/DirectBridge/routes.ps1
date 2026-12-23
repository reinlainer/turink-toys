# Decisions that do not touch the machine, so they can be tested on their own
# (tests.ps1).
#
# A route table is a list of objects with Prefix ('a.b.c.d/n'), Network
# (uint32), Bits, NextHop, Index and Metric (route metric plus interface
# metric), as Get-RouteTable in agent.ps1 builds it. An address list is what
# Get-NetIPAddress returns: IPAddress, PrefixLength, InterfaceIndex, InterfaceAlias.

# Eight /3 routes cover IPv4. They are more specific than a full-tunnel VPN's
# /1 routes and than /2 routes that pin the internet to one adapter, so the
# tunnel wins over both while it is on; /24 and /32 routes (office ranges, a
# VPN's host routes, the phone's own subnet) stay more specific than the tunnel.
$TunnelPrefixes = 0..7 | ForEach-Object { '{0}.0.0.0/3' -f ($_ * 32) }

# This PC's address on the network the proxy sits on (the phone's Wi-Fi Direct
# network): an address whose own subnet holds the proxy. Judged by the
# interface's address and prefix length, not by routes, so the tunnel's /3
# routes or a VPN's on-link /1 routes are never mistaken for the phone's
# network. Very wide prefixes (shorter than /8) are not a local network.
function Select-PhoneAddress($addresses, [string]$server, [string]$exceptAlias) {
    $target = ConvertTo-UInt32 $server
    $addresses |
        Where-Object { $_.InterfaceAlias -ne $exceptAlias -and $_.PrefixLength -ge 8 -and $_.PrefixLength -le 30 -and $_.IPAddress -ne $server -and
            (Test-InPrefix $target (ConvertTo-UInt32 $_.IPAddress) ([int]$_.PrefixLength)) } |
        Sort-Object @{ Expression = { [int]$_.PrefixLength }; Descending = $true } | Select-Object -First 1
}

# The phone hands out itself as the gateway, but it only serves its proxy.
function Select-PhoneGateways($table, [string]$server) {
    $table | Where-Object { $_.Prefix -eq '0.0.0.0/0' -and $_.NextHop -eq $server }
}

# The best default route that leaves neither through the phone's interface nor
# to the phone: with a cable, the office network. Excluded hosts go this way.
function Get-OtherWayOut($table, [int]$phoneIndex, [string]$server) {
    $table | Where-Object { $_.Prefix -eq '0.0.0.0/0' -and $_.NextHop -ne '0.0.0.0' -and $_.NextHop -ne $server -and $_.Index -ne $phoneIndex } |
        Sort-Object Metric | Select-Object -First 1
}

# Whether all of the tunnel's routes are on the tunnel's interface.
function Test-TunnelRoutes($table, [int]$tunIndex) {
    $have = @($table | Where-Object { $_.Index -eq $tunIndex -and $TunnelPrefixes -contains $_.Prefix }).Count
    $have -eq $TunnelPrefixes.Count
}

# How long to stay on the normal route after the proxy answered but no internet
# came through, growing with each failure in a row (30 s, 1, 2, 4, then 5 min),
# so a phone without mobile data does not take the PC offline half the time.
function Get-ProblemHoldSeconds([int]$failuresInARow) {
    [math]::Min(300, 30 * [math]::Pow(2, [math]::Max(0, $failuresInARow - 1)))
}
