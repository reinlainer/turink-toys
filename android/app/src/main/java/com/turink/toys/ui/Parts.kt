package com.turink.toys.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.turink.toys.ShellActions
import com.turink.toys.ShellNav
import com.turink.toys.ShellSettings
import com.turink.toys.core.LocalShellColors
import com.turink.toys.core.Motion
import com.turink.toys.core.Panel
import com.turink.toys.core.ShellIcons
import com.turink.toys.core.SmallIcon
import com.turink.toys.core.Tool

/** 화면들이 함께 쓰는 셸의 상태와 동작. */
class ShellEnv(val nav: ShellNav, val settings: ShellSettings, val actions: ShellActions)

val LocalShell = staticCompositionLocalOf<ShellEnv> { error("ShellEnv가 제공되지 않았다") }

/** 도구 아이콘을 도구 색의 옅은 바탕 위에 올린 둥근 사각형. */
@Composable
fun ToolChip(tool: Tool, size: Dp, modifier: Modifier = Modifier) {
    val accent = tool.accent.of(LocalShellColors.current.dark)
    Box(
        modifier.size(size).clip(RoundedCornerShape(size * 0.3f)).background(accent.tint),
        contentAlignment = Alignment.Center,
    ) {
        Icon(painterResource(tool.icon), null, tint = accent.onTint, modifier = Modifier.size(size * 0.55f))
    }
}

/** 뒤로 가기가 있는 상단 막대. 상태 막대 높이만큼 아래로 내려 그린다. */
@Composable
fun PageBar(
    title: @Composable RowScope.() -> Unit,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    actions: @Composable RowScope.() -> Unit = {},
) {
    Row(
        modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars).height(56.dp).padding(start = 4.dp, end = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onBack) { SmallIcon(ShellIcons.Back, LocalShellColors.current.ink2, 22.dp) }
        Spacer(Modifier.width(4.dp))
        title()
        actions()
    }
}

@Composable
fun BarTitle(text: String, modifier: Modifier = Modifier) {
    Text(
        text, modifier, color = LocalShellColors.current.ink, fontSize = 17.sp, fontWeight = FontWeight.Bold,
        maxLines = 1, overflow = TextOverflow.Ellipsis,
    )
}

@Composable
fun GroupTitle(text: String) {
    Text(
        text, color = LocalShellColors.current.ink3, fontSize = 12.5.sp, fontWeight = FontWeight.Bold,
        modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 14.dp, bottom = 7.dp),
    )
}

/** 설정 줄을 묶는 둥근 면. */
@Composable
fun SettingsGroup(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Panel(modifier.padding(horizontal = 16.dp)) {
        Column(Modifier.padding(vertical = 4.dp), content = content)
    }
}

@Composable
fun RowDivider() {
    HorizontalDivider(Modifier.padding(horizontal = 16.dp), color = LocalShellColors.current.line)
}

/** 설정 한 줄. 눌러서 뭔가 하는 줄은 [onClick], 오른쪽에 값, 화살표 또는 스위치 같은 것은 [trailing]. */
@Composable
fun SettingRow(
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    lead: (@Composable () -> Unit)? = null,
    value: String? = null,
    chevron: Boolean = false,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val c = LocalShellColors.current
    Row(
        modifier.fillMaxWidth().heightIn(min = 54.dp)
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .padding(start = 16.dp, end = 14.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        lead?.invoke()
        Column(Modifier.weight(1f)) {
            Text(title, color = c.ink, fontSize = 14.5.sp, fontWeight = FontWeight.Medium)
            if (subtitle != null) Text(subtitle, color = c.ink3, fontSize = 12.sp)
        }
        if (value != null) Text(value, color = c.ink3, fontSize = 13.sp)
        trailing?.invoke()
        if (chevron) SmallIcon(ShellIcons.ChevronRight, c.ink3, 18.dp)
    }
}

/** 설정 줄 앞의 아이콘 칸(중립 회색). */
@Composable
fun LeadIcon(icon: ImageVector) {
    val c = LocalShellColors.current
    Box(Modifier.size(32.dp).clip(RoundedCornerShape(10.dp)).background(c.surface2), contentAlignment = Alignment.Center) {
        SmallIcon(icon, c.ink2, 18.dp)
    }
}

/** 잉크색 스위치. */
@Composable
fun ShellSwitch(checked: Boolean, onChange: (Boolean) -> Unit, enabled: Boolean = true) {
    val c = LocalShellColors.current
    Switch(
        checked, onChange, enabled = enabled,
        colors = SwitchDefaults.colors(
            checkedThumbColor = c.page, checkedTrackColor = c.ink, checkedBorderColor = c.ink,
            uncheckedThumbColor = c.ink3, uncheckedTrackColor = Color.Transparent,
            uncheckedBorderColor = c.ink3,
            disabledCheckedThumbColor = c.page, disabledCheckedTrackColor = c.ink3, disabledCheckedBorderColor = c.ink3,
        ),
    )
}

/** 여러 선택지 중 하나를 고르는 띠. */
@Composable
fun <T> Segmented(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit, modifier: Modifier = Modifier) {
    val c = LocalShellColors.current
    Row(
        modifier.fillMaxWidth().padding(start = 16.dp, end = 14.dp, top = 2.dp, bottom = 10.dp)
            .clip(RoundedCornerShape(12.dp)).background(c.surface2).padding(3.dp),
    ) {
        options.forEach { (value, label) ->
            val on = value == selected
            val bg by animateColorAsState(if (on) c.surface else Color.Transparent, Motion.standard(), label = "segBg")
            val fg by animateColorAsState(if (on) c.ink else c.ink2, Motion.standard(), label = "segFg")
            Box(
                Modifier.weight(1f).clip(RoundedCornerShape(9.dp)).background(bg)
                    .clickable(role = Role.RadioButton) { onSelect(value) }.padding(vertical = 8.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, color = fg, fontSize = 12.5.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Medium)
            }
        }
    }
}
