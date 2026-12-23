# Fetches the two released programs DirectBridge runs and the typeface its
# windows use, checks each download against its SHA-256 and puts the files next
# to this script. Run once before "directbridge install" from a source checkout.
#
# tun2socks and Wintun publish their SHA-256. Pretendard does not; its hash was
# taken from the v1.3.9 release on GitHub on 2026-11-23 and is pinned here.

$ErrorActionPreference = 'Stop'
$Downloads = @(
    @{ Url = 'https://github.com/xjasonlyu/tun2socks/releases/download/v2.7.0/tun2socks-windows-amd64.zip'
       Sha256 = 'c5d46e9452f6c9cc7c15ab9158d6d6a0169ceecd6bca019ce476b49337d2be43'
       From = 'tun2socks-windows-amd64.exe'; To = 'tun2socks.exe' },
    @{ Url = 'https://www.wintun.net/builds/wintun-0.14.1.zip'
       Sha256 = '07c256185d6ee3652e09fa55c0b673e2624b565e02c4b9091c79ca7d2f24ef51'
       From = 'wintun\bin\amd64\wintun.dll'; To = 'wintun.dll' },
    @{ Url = 'https://github.com/orioncactus/pretendard/releases/download/v1.3.9/PretendardStd-1.3.9.zip'
       Sha256 = 'bde2ecb6aa27fb1d36b729b47b1cad5a890dca8e8a06aebe0727b4c27624ad42'
       Many = @(
           @('public\static\alternative\PretendardStd-Regular.ttf', 'fonts\PretendardStd-Regular.ttf'),
           @('public\static\alternative\PretendardStd-Medium.ttf', 'fonts\PretendardStd-Medium.ttf'),
           @('public\static\alternative\PretendardStd-SemiBold.ttf', 'fonts\PretendardStd-SemiBold.ttf'),
           @('public\static\alternative\PretendardStd-Bold.ttf', 'fonts\PretendardStd-Bold.ttf'),
           @('LICENSE.txt', 'fonts\OFL.txt'))
       To = 'fonts\PretendardStd-Regular.ttf' }
)

$work = Join-Path $env:TEMP ('directbridge-prepare-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $work | Out-Null
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    foreach ($d in $Downloads) {
        if (Test-Path (Join-Path $PSScriptRoot $d.To)) { Write-Host "$($d.To): already here"; continue }
        $zip = Join-Path $work 'download.zip'
        Invoke-WebRequest -UseBasicParsing -Uri $d.Url -OutFile $zip
        $hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
        if ($hash -ne $d.Sha256) { throw "$($d.Url) does not match its published SHA-256 ($hash)" }
        $out = Join-Path $work 'x'
        Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue
        Expand-Archive $zip $out
        # Assigned in each branch: an if-expression would unroll the single pair into two strings.
        if ($d.Many) { $pairs = $d.Many } else { $pairs = @(, @($d.From, $d.To)) }
        foreach ($pair in $pairs) {
            $target = Join-Path $PSScriptRoot $pair[1]
            New-Item -ItemType Directory -Force (Split-Path $target) | Out-Null
            Copy-Item (Join-Path $out $pair[0]) $target -Force
        }
        Remove-Item $zip
        Write-Host "$($d.To): downloaded and verified"
    }
} finally {
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
