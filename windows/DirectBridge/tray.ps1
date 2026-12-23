# DirectBridge tray icon, status panel and settings window.
#
# Runs in the signed-in person's session without administrator rights, started
# by the "DirectBridge Tray" scheduled task at sign-in. It only reads the
# agent's status file and writes the settings file; the agent does the rest.
#
# The windows are WPF (built into Windows, so no unsigned program is needed,
# which Smart App Control would block) laid out in ui\*.xaml in the Windows 11
# style, set in the bundled Pretendard Std typeface and following the system's
# light or dark mode. Text shown to people is in the XAML files and
# strings.ko.json (UTF-8), so this file stays ASCII.

param(
    [switch]$Open,          # show the settings window (from the Start menu); a running tray is asked to do it
    [string]$Preview,       # a folder: draws the panel and the settings window there as PNG and ends
    [string]$SaveIcon       # a file: writes the app icon (.ico) and ends
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Xaml, System.Windows.Forms, System.Drawing

$Txt = Get-Content (Join-Path $PSScriptRoot 'strings.ko.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$UiDir = Join-Path $PSScriptRoot 'ui'
$FontDir = Join-Path $PSScriptRoot 'fonts'

$StateHex = @{ on = '#2FA36B'; waiting = '#E8A33D'; problem = '#E5484D'; off = '#8E8E99'; stopped = '#8E8E99' }
$Palette = @{
    light = @{ Bg = '#F6F6F8'; Card = '#FFFFFF'; CardBorder = '#EAEAEF'; Ink = '#17171C'; Muted = '#6B6B76'; Subtle = '#9A9AA5'
               Accent = '#6E56CF'; AccentHover = '#5D47BD'; AccentSoft = '#EFEBFF'; AccentText = '#FFFFFF'
               Field = '#FFFFFF'; FieldBorder = '#DADAE1'; Hover = '#F1F1F5'; Danger = '#D13438'; Divider = '#EEEEF2' }
    dark  = @{ Bg = '#1C1C20'; Card = '#26262B'; CardBorder = '#303037'; Ink = '#F2F2F5'; Muted = '#A6A6B0'; Subtle = '#77777F'
               Accent = '#A594FF'; AccentHover = '#B8AAFF'; AccentSoft = '#2E2848'; AccentText = '#16102E'
               Field = '#202025'; FieldBorder = '#3B3B43'; Hover = '#2F2F35'; Danger = '#FF8A8F'; Divider = '#303037' }
}

# ---------------------------------------------------------------- icon

# A violet tile with a phone and a laptop joined by radio waves (the app icon's
# composition), and a dot for the state. Grey tile when switched off.
function New-StateBitmap([string]$state, [int]$size, [switch]$NoDot) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.Clear([System.Drawing.Color]::Transparent)
    $s = $size / 32.0
    $tile = if ($state -in 'off', 'stopped') { [System.Drawing.Color]::FromArgb(120, 120, 132) } else { [System.Drawing.ColorTranslator]::FromHtml('#6E56CF') }
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $r = 9 * $s; $w = 30 * $s; $o = 1 * $s
    $path.AddArc($o, $o, $r, $r, 180, 90); $path.AddArc($o + $w - $r, $o, $r, $r, 270, 90)
    $path.AddArc($o + $w - $r, $o + $w - $r, $r, $r, 0, 90); $path.AddArc($o, $o + $w - $r, $r, $r, 90, 90)
    $path.CloseFigure()
    $g.FillPath((New-Object System.Drawing.SolidBrush($tile)), $path)
    $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
    $g.FillRectangle($white, 6 * $s, 15 * $s, 5 * $s, 9 * $s)          # phone
    $g.FillRectangle($white, 19 * $s, 17 * $s, 8 * $s, 5 * $s)         # laptop screen
    $g.FillRectangle($white, 18 * $s, 22 * $s, 10 * $s, 1.6 * $s)      # laptop base
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, [single](2.2 * $s))
    $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
    $g.DrawArc($pen, 9 * $s, 7 * $s, 14 * $s, 12 * $s, 200, 140)
    $g.DrawArc($pen, 12.5 * $s, 10.5 * $s, 7 * $s, 6 * $s, 200, 140)
    if (-not $NoDot) {
        $d = 11 * $s
        $g.FillEllipse($white, $size - $d - 0.5 * $s, $size - $d - 0.5 * $s, $d, $d)
        $g.FillEllipse((New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($StateHex[$state]))), $size - $d + 1.5 * $s, $size - $d + 1.5 * $s, $d - 4 * $s, $d - 4 * $s)
    }
    $g.Dispose()
    $bmp
}

function ConvertTo-ImageSource($bmp) {
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $img = New-Object System.Windows.Media.Imaging.BitmapImage
    $img.BeginInit(); $img.StreamSource = $ms; $img.CacheOption = 'OnLoad'; $img.EndInit(); $img.Freeze()
    $img
}

if ($SaveIcon) {
    # An .ico holding PNG images (read by Windows Vista and later), so the
    # Start menu shortcut keeps the tile's soft edges.
    $sizes = 16, 32, 48, 256
    $pngs = foreach ($sz in $sizes) {
        $ms = New-Object System.IO.MemoryStream
        (New-StateBitmap 'on' $sz -NoDot).Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
        , $ms.ToArray()
    }
    $out = New-Object System.IO.MemoryStream
    $w = New-Object System.IO.BinaryWriter($out)
    $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    for ($i = 0; $i -lt $sizes.Count; $i++) {
        $dim = if ($sizes[$i] -ge 256) { 0 } else { $sizes[$i] }
        $w.Write([byte]$dim); $w.Write([byte]$dim); $w.Write([byte]0); $w.Write([byte]0)
        $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$pngs[$i].Length); $w.Write([uint32]$offset)
        $offset += $pngs[$i].Length
    }
    foreach ($png in $pngs) { $w.Write($png) }
    $w.Flush()
    [System.IO.File]::WriteAllBytes($SaveIcon, $out.ToArray())
    exit 0
}

# ---------------------------------------------------------------- theme and windows

function Test-DarkMode {
    try { (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -Name AppsUseLightTheme -ErrorAction Stop).AppsUseLightTheme -eq 0 } catch { $false }
}

# Resource dictionaries hold plain objects, so values go in unwrapped from
# PowerShell's wrapper.
function New-Brush([string]$hex, [double]$opacity = 1) {
    $b = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.ColorConverter]::ConvertFromString($hex))
    $b.Opacity = $opacity
    $b.Freeze()
    $b.PSObject.BaseObject
}

$App = New-Object System.Windows.Application
$App.ShutdownMode = 'OnExplicitShutdown'
$Res = New-Object System.Windows.ResourceDictionary
$fontUri = New-Object System.Uri(('file:///' + ($FontDir -replace '\\', '/') + '/'))
$Res['UiFont'] = (New-Object System.Windows.Media.FontFamily($fontUri, './#Pretendard Std, Segoe UI, Malgun Gothic')).PSObject.BaseObject
$Res['IconFont'] = (New-Object System.Windows.Media.FontFamily('Segoe Fluent Icons, Segoe MDL2 Assets')).PSObject.BaseObject
$App.Resources = $Res

function Set-Theme([string]$name) {
    foreach ($k in $Palette[$name].Keys) { $Res[$k] = New-Brush $Palette[$name][$k] }
    $script:ThemeName = $name
}
Set-Theme $(if (Test-DarkMode) { 'dark' } else { 'light' })
# The styles refer to the fonts above as they are read.
$Res.MergedDictionaries.Add([System.Windows.Markup.XamlReader]::Parse((Get-Content (Join-Path $UiDir 'theme.xaml') -Raw -Encoding UTF8)))

function Read-Window([string]$file) {
    $xaml = Get-Content (Join-Path $UiDir $file) -Raw -Encoding UTF8
    $w = [System.Windows.Markup.XamlReader]::Parse($xaml)
    $names = @{}
    [regex]::Matches($xaml, 'x:Name="(\w+)"') | ForEach-Object { $names[$_.Groups[1].Value] = $w.FindName($_.Groups[1].Value) }
    [pscustomobject]@{ Window = $w; N = $names }
}

$AppIconSource = ConvertTo-ImageSource (New-StateBitmap 'on' 64 -NoDot)

# ---------------------------------------------------------------- state

function Format-Since([int64]$unix) {
    $t = ([datetime]'1970-01-01').AddSeconds($unix).ToLocalTime()
    $ampm = if ($t.Hour -lt 12) { $Txt.am } else { $Txt.pm }
    $h = $t.Hour % 12; if ($h -eq 0) { $h = 12 }
    $Txt.since -f ($Txt.time -f $ampm, $h, $t.Minute)
}

function Get-View {
    $s = Read-Status
    $cfg = Read-Config
    $state = [string]$s.state
    if (-not $Txt.state.$state) { $state = 'stopped' }
    $detail = ''
    if ($s.detail -and $Txt.detail.($s.detail)) { $detail = $Txt.detail.($s.detail) }
    elseif ($state -eq 'on') {
        $parts = @()
        if ($s.since) { $parts += Format-Since ([int64]$s.since) }
        if ($s.interface) { $parts += $s.interface }
        $detail = $parts -join " $([char]0x00B7) "
    }
    [pscustomobject]@{ State = $state; Title = $Txt.state.$state; Line = $Txt.stateLine.$state; Detail = $detail; Enabled = $cfg.Enabled; Config = $cfg }
}

function Set-StateVisual($n, $view) {
    $n.StateTile.Background = New-Brush $StateHex[$view.State] 0.16
    $n.StateDot.Fill = New-Brush $StateHex[$view.State]
    $n.StateTitle.Text = $view.Title
    $n.StateLine.Text = $view.Line
    $n.StateDetail.Text = $view.Detail
    $n.StateDetail.Visibility = if ($view.Detail) { 'Visible' } else { 'Collapsed' }
    # Windows judges each connection on its own and marks the phone's Wi-Fi
    # "No internet", although the internet runs through the tunnel.
    $n.StateHint.Text = $Txt.onHint
    $n.StateHint.Visibility = if ($view.State -eq 'on') { 'Visible' } else { 'Collapsed' }
    $script:Syncing = $true
    $n.UseSwitch.IsChecked = $view.Enabled
    $script:Syncing = $false
}

function Set-Enabled([bool]$on) {
    if ($script:Syncing) { return }
    $cfg = Read-Config; $cfg.Enabled = $on
    try { Write-Config $cfg } catch { }
    Update-All
}

# ---------------------------------------------------------------- the status panel

$Fly = Read-Window 'flyout.xaml'
$Fly.N.AppIcon.Source = $AppIconSource
$HiddenAt = [datetime]::MinValue
$Fly.Window.Add_Deactivated({ $Fly.Window.Hide(); $script:HiddenAt = Get-Date })
$Fly.N.SettingsButton.Add_Click({ $Fly.Window.Hide(); Show-Settings })
$Fly.N.UseSwitch.Add_Click({ Set-Enabled ([bool]$Fly.N.UseSwitch.IsChecked) })
$Fly.N.LogButton.Add_Click({ $Fly.Window.Hide(); Open-Log })
$Fly.N.RestartButton.Add_Click({ if (-not (Start-Agent)) { $Fly.N.StateLine.Text = $Txt.restartFailed } })

function Start-Agent {
    try { Start-ScheduledTask -TaskName $AgentTask -ErrorAction Stop; $true } catch { $false }
}

# The agent alone undoes the tunnel, so the tray starts it again when it has
# ended without being asked to. The stop file marks an update or removal in
# progress; one older than two minutes was left by an update that did not get
# the agent going again, and no longer counts.
# The task scheduler cannot do this: conhost hides the exit code from it.
$AgentGoneSince = $null
$AgentTriedAt = [datetime]::MinValue
function Test-StopRequested {
    $f = Get-Item $DB.Stop -ErrorAction SilentlyContinue
    $f -and ((Get-Date) - $f.LastWriteTime).TotalSeconds -lt 120
}
function Watch-Agent {
    if ((Test-AgentRunning) -or (Test-StopRequested) -or $script:UninstallProc) { $script:AgentGoneSince = $null; return }
    $now = Get-Date
    if (-not $script:AgentGoneSince) { $script:AgentGoneSince = $now; return }
    if (($now - $script:AgentGoneSince).TotalSeconds -ge 3 -and ($now - $script:AgentTriedAt).TotalSeconds -ge 30) {
        $script:AgentTriedAt = $now
        [void](Start-Agent)
    }
}
$Fly.N.QuitButton.Add_Click({ Exit-Tray })

function Open-Log { Start-Process notepad.exe -ArgumentList "`"$($DB.Log)`"" }

function Show-Flyout {
    # A click on the tray icon first takes focus from an open panel, which
    # hides it; that same click should not bring it straight back.
    if (((Get-Date) - $script:HiddenAt).TotalMilliseconds -lt 300) { return }
    Update-All
    $w = $Fly.Window
    $w.Left = -10000; $w.Top = -10000
    $w.Show(); $w.UpdateLayout()
    $area = [System.Windows.SystemParameters]::WorkArea
    $w.Left = $area.Right - $w.ActualWidth
    $w.Top = $area.Bottom - $w.ActualHeight
    $w.Activate() | Out-Null
}

# ---------------------------------------------------------------- the settings window

$Set = $null
function Show-Settings {
    if ($script:Set) { $Set.Window.Activate() | Out-Null; return }
    $script:Set = Read-Window 'settings.xaml'
    $n = $Set.N
    $Set.Window.Icon = $AppIconSource
    $n.TitleIcon.Source = $AppIconSource
    $Set.Window.MaxHeight = [System.Windows.SystemParameters]::WorkArea.Height - 24
    $script:Excludes = New-Object 'System.Collections.ObjectModel.ObservableCollection[string]'
    foreach ($h in (Read-Config).Exclude) { $Excludes.Add($h) }
    $n.ExcludeItems.ItemsSource = $Excludes
    $n.UninstallLine.Text = $Txt.uninstallLine

    $n.MinButton.Add_Click({ $Set.Window.WindowState = 'Minimized' })
    $n.XButton.Add_Click({ $Set.Window.Close() })
    $n.UseSwitch.Add_Click({ Set-Enabled ([bool]$Set.N.UseSwitch.IsChecked) })
    $n.ProxyChange.Add_Click({ Open-ProxyEdit })
    $n.ProxyCancel.Add_Click({ Close-ProxyEdit })
    $n.ProxySave.Add_Click({ Save-Proxy })
    $n.ResetButton.Add_Click({ $Set.N.ServerBox.Text = $DefaultServer; $Set.N.PortBox.Text = [string]$DefaultPort; Clear-Errors })
    $n.ServerBox.Add_PreviewKeyDown({ param($sender, $e) if ($e.Key -eq 'Return') { Save-Proxy; $e.Handled = $true } })
    $n.PortBox.Add_PreviewKeyDown({ param($sender, $e) if ($e.Key -eq 'Return') { Save-Proxy; $e.Handled = $true } })
    $n.ExcludeManage.Add_Click({
        $p = $Set.N.ExcludePanel
        $p.Visibility = if ($p.Visibility -eq 'Visible') { 'Collapsed' } else { 'Visible' }
        $Set.N.ExcludeManage.Content = if ($p.Visibility -eq 'Visible') { $Txt.done } else { $Txt.manage }
        if ($p.Visibility -eq 'Visible') { $Set.N.ExcludeBox.Focus() | Out-Null }
    })
    $n.ExcludeItems.AddHandler([System.Windows.Controls.Primitives.ButtonBase]::ClickEvent, [System.Windows.RoutedEventHandler] {
        param($sender, $e)
        $tag = $e.OriginalSource.Tag
        if ($tag) { [void]$Excludes.Remove([string]$tag); Save-Excludes }
    })
    $n.AddButton.Add_Click({ Add-Exclude })
    $n.ExcludeBox.Add_PreviewKeyDown({ param($sender, $e) if ($e.Key -eq 'Return') { Add-Exclude; $e.Handled = $true } })
    $n.LogButton.Add_Click({ Open-Log })
    $n.UninstallButton.Add_Click({ Invoke-Uninstall })
    $n.UninstallCancel.Add_Click({ Reset-Uninstall })
    $Set.Window.Add_Closed({ $script:Set = $null })
    Update-All

    # Centred in the work area once its height is known, so the bottom never hides behind the taskbar.
    $w = $Set.Window
    $w.Left = -10000; $w.Top = -10000
    $w.Show(); $w.UpdateLayout()
    $area = [System.Windows.SystemParameters]::WorkArea
    $w.Left = $area.Left + ($area.Width - $w.ActualWidth) / 2
    $w.Top = $area.Top + [math]::Max(0, ($area.Height - $w.ActualHeight) / 2)
    $w.Activate() | Out-Null
}

function Update-Summaries($cfg) {
    $n = $Set.N
    $n.ProxySummary.Text = if ($cfg.Server -eq $DefaultServer -and $cfg.Port -eq $DefaultPort) { $Txt.proxyDefault -f "$($cfg.Server):$($cfg.Port)" } else { "$($cfg.Server):$($cfg.Port)" }
    $list = @($cfg.Exclude)
    $n.ExcludeSummary.Text = switch ($list.Count) { 0 { $Txt.excludeNone } 1 { $list[0] } default { $Txt.excludeMore -f $list[0], ($list.Count - 1) } }
}

function Clear-Errors {
    foreach ($b in 'ServerBox', 'PortBox', 'ExcludeBox') { $Set.N[$b].Tag = $null }
    $Set.N.ProxyError.Visibility = 'Collapsed'; $Set.N.ExcludeError.Visibility = 'Collapsed'
}
function Show-FieldError($box, $label, [string]$text) { $box.Tag = 'error'; $label.Text = $text; $label.Visibility = 'Visible' }

function Open-ProxyEdit {
    $cfg = Read-Config
    $Set.N.ServerBox.Text = $cfg.Server; $Set.N.PortBox.Text = [string]$cfg.Port
    Clear-Errors
    $Set.N.ProxyEdit.Visibility = 'Visible'; $Set.N.ProxyChange.Visibility = 'Collapsed'
    $Set.N.ServerBox.Focus() | Out-Null
}
function Close-ProxyEdit { $Set.N.ProxyEdit.Visibility = 'Collapsed'; $Set.N.ProxyChange.Visibility = 'Visible'; Clear-Errors }

function Save-Proxy {
    Clear-Errors
    $ip = Get-IPv4 $Set.N.ServerBox.Text
    if (-not $ip) { Show-FieldError $Set.N.ServerBox $Set.N.ProxyError $Txt.badAddress; return }
    $port = 0
    if (-not [int]::TryParse($Set.N.PortBox.Text.Trim(), [ref]$port) -or $port -lt 1 -or $port -gt 65535) {
        Show-FieldError $Set.N.PortBox $Set.N.ProxyError $Txt.badPort; return
    }
    $cfg = Read-Config; $cfg.Server = $ip; $cfg.Port = $port
    try { Write-Config $cfg } catch { Show-FieldError $Set.N.ServerBox $Set.N.ProxyError $_.Exception.Message; return }
    Close-ProxyEdit
    Update-All
}

# Exclusions apply as soon as they are added or removed.
function Save-Excludes {
    $cfg = Read-Config; $cfg.Exclude = @($Excludes)
    try { Write-Config $cfg } catch { Show-FieldError $Set.N.ExcludeBox $Set.N.ExcludeError $_.Exception.Message }
    Update-All
}
function Add-Exclude {
    Clear-Errors
    $ip = Get-IPv4 $Set.N.ExcludeBox.Text
    if (-not $ip) { Show-FieldError $Set.N.ExcludeBox $Set.N.ExcludeError $Txt.badAddress; return }
    if ($Excludes.Contains($ip)) { Show-FieldError $Set.N.ExcludeBox $Set.N.ExcludeError $Txt.duplicate; return }
    $Excludes.Add($ip); $Set.N.ExcludeBox.Text = ''
    Save-Excludes
}

# Asks once in place, then runs the uninstaller (Windows asks for approval).
$UninstallArmed = $false
function Reset-Uninstall {
    $script:UninstallArmed = $false
    $Set.N.UninstallTitle.Text = $Txt.uninstallTitle; $Set.N.UninstallLine.Text = $Txt.uninstallLine
    $Set.N.UninstallCancel.Visibility = 'Collapsed'
}
function Invoke-Uninstall {
    if (-not $script:UninstallArmed) {
        $script:UninstallArmed = $true
        $Set.N.UninstallTitle.Text = $Txt.uninstallConfirm; $Set.N.UninstallLine.Text = $Txt.uninstallConfirmLine
        $Set.N.UninstallCancel.Visibility = 'Visible'
        return
    }
    $Set.N.UninstallButton.IsEnabled = $false; $Set.N.UninstallCancel.IsEnabled = $false
    $Set.N.UninstallLine.Text = $Txt.uninstalling
    $cmd = Join-Path $PSScriptRoot 'directbridge.cmd'
    $script:UninstallProc = Start-Process cmd.exe -ArgumentList @('/c', "`"$cmd`" uninstall") -WindowStyle Hidden -PassThru
}

# ---------------------------------------------------------------- refresh

$Notify = $null
$LastState = $null
function Update-All {
    $v = Get-View
    Set-StateVisual $Fly.N $v
    $Fly.N.SwitchLine.Text = if ($v.Enabled) { $Txt.switchOn } else { $Txt.switchOff }
    $Fly.N.RestartButton.Visibility = if ($v.State -eq 'stopped') { 'Visible' } else { 'Collapsed' }
    if ($script:Set) { Set-StateVisual $Set.N $v; Update-Summaries $v.Config }
    if ($script:Notify) {
        $Notify.Icon = Get-StateIcon $v.State
        $tip = "DirectBridge - $($v.Title)"
        $Notify.Text = $tip.Substring(0, [math]::Min(63, $tip.Length))
        # Tell the person only about changes they did not make themselves.
        if ($null -ne $script:LastState -and $v.State -ne $script:LastState) {
            $msg = $null
            if ($v.State -eq 'on') { $msg = $Txt.notify.on }
            elseif ($script:LastState -eq 'on' -and $v.State -eq 'waiting') { $msg = $Txt.notify.left }
            elseif ($v.State -eq 'problem') { $msg = $Txt.notify.problem }
            elseif ($v.State -eq 'stopped') { $msg = $Txt.notify.stopped }
            if ($msg) { $Notify.ShowBalloonTip(5000, 'DirectBridge', $msg, 'None') }
        }
        $script:LastState = $v.State
    }
}

# ---------------------------------------------------------------- preview

function Save-Png($element, [string]$file, [string]$bg) {
    $element.UpdateLayout()
    $scale = 1.5
    $wpx = [int]($element.ActualWidth * $scale); $hpx = [int]($element.ActualHeight * $scale)
    $dv = New-Object System.Windows.Media.DrawingVisual
    $dc = $dv.RenderOpen()
    if ($bg) { $dc.DrawRectangle((New-Brush $bg), $null, (New-Object System.Windows.Rect(0, 0, $element.ActualWidth, $element.ActualHeight))) }
    $dc.DrawRectangle((New-Object System.Windows.Media.VisualBrush($element)), $null, (New-Object System.Windows.Rect(0, 0, $element.ActualWidth, $element.ActualHeight)))
    $dc.Close()
    $rtb = New-Object System.Windows.Media.Imaging.RenderTargetBitmap $wpx, $hpx, (96 * $scale), (96 * $scale), ([System.Windows.Media.PixelFormats]::Pbgra32)
    $rtb.Render($dv)
    $enc = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
    $enc.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($rtb))
    $fs = [System.IO.File]::Create($file); $enc.Save($fs); $fs.Close()
}

if ($Preview) {
    New-Item -ItemType Directory -Force $Preview | Out-Null
    foreach ($theme in 'light', 'dark') {
        Set-Theme $theme
        Update-All
        $Fly.Window.Show()
        Save-Png $Fly.Window (Join-Path $Preview "flyout-$theme.png") $(if ($theme -eq 'dark') { '#101012' } else { '#D9DCE3' })
        $Fly.Window.Hide()
        Show-Settings
        $Set.N.ExcludePanel.Visibility = 'Visible'
        Open-ProxyEdit
        Save-Png $Set.Window.Content (Join-Path $Preview "settings-$theme.png") $Palette[$theme].Bg
        $Set.Window.Close(); $script:Set = $null
    }
    exit 0
}

# ---------------------------------------------------------------- tray

$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\DirectBridgeTray', [ref]$created)
$OpenEvent = New-Object System.Threading.EventWaitHandle($false, 'AutoReset', 'Local\DirectBridgeTrayOpen')
if (-not $created) {
    # Already in the tray: ask it to show its window.
    if ($Open) { [void]$OpenEvent.Set() }
    exit 0
}

$IconCache = @{}
function Get-StateIcon([string]$state) {
    if (-not $IconCache[$state]) {
        $size = [math]::Max([System.Windows.Forms.SystemInformation]::SmallIconSize.Width, 16)
        $IconCache[$state] = [System.Drawing.Icon]::FromHandle((New-StateBitmap $state $size).GetHicon())
    }
    $IconCache[$state]
}

$Notify = New-Object System.Windows.Forms.NotifyIcon
$Notify.Add_MouseUp({ param($sender, $e) Show-Flyout })
$Notify.Visible = $true

function Exit-Tray {
    $Timer.Stop()
    $Notify.Visible = $false
    $Notify.Dispose()
    $App.Shutdown()
}

$Timer = New-Object System.Windows.Threading.DispatcherTimer
$Timer.Interval = [TimeSpan]::FromSeconds(1)
# A DispatcherTimer only arms itself again after its handler returns normally,
# so each step catches its own failures: one bad moment must not end the
# status refresh, let alone the agent watch.
$Timer.Add_Tick({
    # Uninstalled: nothing left to show.
    if (-not (Test-Path $DB.Config)) { Exit-Tray; return }
    try { Watch-Agent } catch { }
    try {
        if ($script:UninstallProc -and $UninstallProc.HasExited) {
            if ($UninstallProc.ExitCode -ne 0 -and $script:Set) {
                $Set.N.UninstallLine.Text = $Txt.uninstallFailed; $Set.N.UninstallButton.IsEnabled = $true; $Set.N.UninstallCancel.IsEnabled = $true
            }
            $script:UninstallProc = $null
        }
    } catch { }
    try { if ($OpenEvent.WaitOne(0)) { Show-Settings } } catch { }
    try {
        $theme = if (Test-DarkMode) { 'dark' } else { 'light' }
        if ($theme -ne $ThemeName) { Set-Theme $theme }
    } catch { }
    try { Update-All } catch { }
})

# Handlers for clicks and keys: a failure there leaves the tray running.
$App.Add_DispatcherUnhandledException({ param($sender, $e) $e.Handled = $true })
Update-All
$Timer.Start()
if ($Open) { Show-Settings }
$App.Run()
$mutex.ReleaseMutex()
