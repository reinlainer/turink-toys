package com.turink.toys.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.turink.toys.R
import com.turink.toys.core.LocalShellColors
import com.turink.toys.core.ShellIcons
import com.turink.toys.core.Tool
import com.turink.toys.core.ToolHost

/** 도구 화면: 셸의 도구 막대(뒤로, 이름, ⋮) 아래 남는 자리 전부를 도구에 준다. */
@Composable
fun ToolScreen(tool: Tool, host: ToolHost) {
    Column(Modifier.fillMaxSize()) {
        PageBar(
            title = {
                ToolChip(tool, 28.dp)
                Spacer(Modifier.width(10.dp))
                BarTitle(stringResource(tool.name), Modifier.weight(1f))
            },
            onBack = host::back,
            actions = { ToolMenu(tool, host) },
        )
        Box(Modifier.weight(1f).fillMaxSize()) { tool.Screen(host) }
    }
}

/** ⋮ 메뉴: 도구가 내놓은 항목 뒤에 설정이 있으면 「설정」. 항목이 없으면 메뉴 단추도 두지 않는다. */
@Composable
private fun ToolMenu(tool: Tool, host: ToolHost) {
    val items = tool.menu()
    if (items.isEmpty() && !tool.hasSettings) return
    var open by remember { mutableStateOf(false) }
    Box {
        IconButton({ open = true }) {
            Icon(ShellIcons.More, stringResource(R.string.more), tint = LocalShellColors.current.ink2, modifier = Modifier.size(22.dp))
        }
        DropdownMenu(open, { open = false }) {
            items.forEach { item ->
                DropdownMenuItem(
                    text = { Text(stringResource(item.label)) },
                    onClick = { open = false; item.onClick(host) },
                )
            }
            if (tool.hasSettings) {
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.settings)) },
                    onClick = { open = false; host.openSettings() },
                )
            }
        }
    }
}

/** 설정 > 도구 > 이 도구. 본문은 도구가 채운다. */
@Composable
fun ToolSettingsScreen(tool: Tool, host: ToolHost) {
    Column(Modifier.fillMaxSize()) {
        PageBar(
            title = { BarTitle(stringResource(R.string.tool_settings_title, stringResource(tool.name))) },
            onBack = host::back,
        )
        Box(Modifier.weight(1f).fillMaxSize()) { tool.Settings(host) }
    }
}

/** 도구가 [ToolHost.openPage]로 요청한 하위 페이지. */
@Composable
fun ToolPageScreen(title: Int, onBack: () -> Unit, content: (@Composable () -> Unit)?) {
    Column(Modifier.fillMaxSize()) {
        PageBar(title = { BarTitle(stringResource(title)) }, onBack = onBack)
        Box(Modifier.weight(1f).fillMaxSize()) { content?.invoke() }
    }
}
