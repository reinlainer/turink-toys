package com.turink.toys.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.turink.toys.HomeLayout
import com.turink.toys.R
import com.turink.toys.Route
import com.turink.toys.Tools
import com.turink.toys.core.AccentColors
import com.turink.toys.core.FoldColumn
import com.turink.toys.core.LocalShellColors
import com.turink.toys.core.Motion
import com.turink.toys.core.Panel
import com.turink.toys.core.QuickStart
import com.turink.toys.core.RunState
import com.turink.toys.core.ShellIcons
import com.turink.toys.core.SmallIcon
import com.turink.toys.core.Tool
import com.turink.toys.core.ToolAction
import com.turink.toys.core.ToolStatus

private data class RunningItem(val tool: Tool, val status: ToolStatus)

/** 도구 상태를 화면이 보일 때만 받는다. 첫 값이 오기 전에는 null. */
@Composable
internal fun rememberToolStatus(tool: Tool): ToolStatus? {
    val context = LocalContext.current
    val flow = remember(tool) { tool.status(context) }
    return flow.collectAsStateWithLifecycle<ToolStatus?>(null).value
}

@Composable
fun HomeScreen() {
    val env = LocalShell.current
    val settings = env.settings
    val context = LocalContext.current
    val dark = LocalShellColors.current.dark
    val tools = Tools.all

    val statuses = tools.associate { it.id to rememberToolStatus(it) }
    val running = tools.mapNotNull { tool -> statuses[tool.id]?.takeIf { it.active }?.let { RunningItem(tool, it) } }

    val ids = HomeLayout.arrange(
        toolIds = Tools.ids,
        saved = settings.order,
        hidden = settings.hidden,
        runningFirst = settings.runningFirst,
        running = running.map { it.tool.id }.toSet(),
    )
    val gridTools = ids.mapNotNull(Tools::byId)

    // 「바로 시작」은 도구의 최근 기록에서 오므로 앱이 앞에 올 때와 도구 상태가 바뀔 때 다시 읽는다.
    var tick by remember { mutableIntStateOf(0) }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { tick++ }
    val states = statuses.mapValues { it.value?.state }
    val quickStarts = remember(states, ids, tick) {
        gridTools.flatMap { tool -> tool.quickStarts(context).map { tool to it } }
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        HomeBar(onSettings = { env.nav.push(Route.Settings) })
        UpdateBanner()
        HomeHeading(running)
        Column(Modifier.padding(horizontal = 16.dp)) {
            FoldColumn(running, { it.tool.id }) { item, first ->
                RunningCard(item, dark, Modifier.padding(top = if (first) 0.dp else 10.dp))
            }
        }
        AnimatedVisibility(running.isNotEmpty(), enter = Motion.foldEnter, exit = Motion.foldExit) {
            SectionTitle(stringResource(R.string.section_tools))
        }
        ToolGrid(gridTools, statuses, dark)
        if (quickStarts.isNotEmpty()) {
            SectionTitle(stringResource(R.string.section_quick_start))
            QuickStartList(quickStarts, dark)
        }
        Spacer(Modifier.height(20.dp).windowInsetsPadding(WindowInsets.navigationBars))
    }
}

@Composable
private fun HomeBar(onSettings: () -> Unit) {
    val c = LocalShellColors.current
    Row(
        Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars).height(56.dp).padding(start = 16.dp, end = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        SmallIcon(AppIcons.Toolbox, c.ink, 28.dp)
        Text(stringResource(R.string.app_name), Modifier.weight(1f), color = c.ink, fontSize = 17.sp, fontWeight = FontWeight.Bold)
        IconButton(onSettings) {
            Icon(ShellIcons.Settings, stringResource(R.string.settings), tint = c.ink2, modifier = Modifier.size(22.dp))
        }
    }
}

@Composable
private fun HomeHeading(running: List<RunningItem>) {
    val c = LocalShellColors.current
    val dark = c.dark
    Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 14.dp)) {
        Text(stringResource(R.string.home_title), color = c.ink, fontSize = 28.sp, fontWeight = FontWeight.Bold)
        AnimatedContent(running.size, transitionSpec = Motion.fadeThrough(), label = "homeSubtitle") { count ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (count > 0) {
                    Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                        running.forEach {
                            Box(Modifier.size(7.dp).clip(CircleShape).background(it.tool.accent.of(dark).solid))
                        }
                    }
                }
                Text(
                    if (count == 0) stringResource(R.string.home_subtitle_idle) else pluralStringResource(R.plurals.home_subtitle_running, count, count),
                    color = c.ink2, fontSize = 13.5.sp,
                )
            }
        }
    }
}

@Composable
private fun SectionTitle(text: String) {
    Text(
        text, color = LocalShellColors.current.ink3, fontSize = 12.5.sp, fontWeight = FontWeight.Bold,
        modifier = Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 14.dp, bottom = 8.dp),
    )
}

// ───────── 실행 중 띠

@Composable
private fun RunningCard(item: RunningItem, dark: Boolean, modifier: Modifier = Modifier) {
    val env = LocalShell.current
    val tool = item.tool
    val accent = tool.accent.of(dark)
    val colors = accent.gradient.map { animateColorAsState(it, Motion.surface(), label = "stripGradient").value }
    val on by animateColorAsState(accent.onSolid, Motion.surface(), label = "stripOn")
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp))
            .background(Brush.linearGradient(colors))
            .clickable { env.nav.showTool(tool.id) }
            .padding(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(40.dp).clip(RoundedCornerShape(13.dp)).background(on.copy(alpha = 0.16f)), contentAlignment = Alignment.Center) {
                Icon(painterResource(tool.icon), null, tint = on, modifier = Modifier.size(22.dp))
            }
            Column(Modifier.weight(1f)) {
                Text(stringResource(tool.name), color = on, fontSize = 15.5.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(item.status.line, color = on.copy(alpha = 0.82f), fontSize = 12.5.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                tool.actions(item.status).forEach { action ->
                    StripButton(action, accent, on) { env.actions.run(tool, action.id) }
                }
            }
        }
        item.status.progress?.let { progress ->
            val shown by animateFloatAsState(progress.coerceIn(0f, 1f), Motion.standard(), label = "stripProgress")
            Box(Modifier.padding(top = 12.dp).fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)).background(on.copy(alpha = 0.18f))) {
                Box(Modifier.fillMaxWidth(shown).fillMaxHeight().clip(RoundedCornerShape(2.dp)).background(on))
            }
        }
    }
}

/** 띠 안의 버튼. 아이콘이 있는 동작은 동그란 아이콘 버튼, 없으면 글자 알약. 주 동작은 흰 바탕에 도구 색 글자. */
@Composable
private fun StripButton(action: ToolAction, accent: AccentColors, on: Color, onClick: () -> Unit) {
    val primary = action.emphasis == ToolAction.Emphasis.PRIMARY
    val bg = if (primary) on else on.copy(alpha = 0.2f)
    val fg = if (primary) accent.solid else on
    ActionButton(action, bg, fg, 38.dp, onClick)
}

@Composable
private fun ActionButton(action: ToolAction, bg: Color, fg: Color, size: Dp, onClick: () -> Unit) {
    val label = stringResource(action.label)
    val icon: ImageVector? = action.icon
    val shape = if (icon != null) CircleShape else RoundedCornerShape(50)
    Box(
        Modifier.height(size).then(if (icon != null) Modifier.width(size) else Modifier.heightIn(min = size))
            .clip(shape).background(bg).clickable(onClickLabel = label, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        if (icon != null) {
            Icon(icon, label, tint = fg, modifier = Modifier.size(18.dp))
        } else {
            Text(label, color = fg, fontSize = 13.5.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 15.dp))
        }
    }
}

// ───────── 도구 카드

@Composable
private fun ToolGrid(tools: List<Tool>, statuses: Map<String, ToolStatus?>, dark: Boolean) {
    Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        tools.chunked(2).forEach { row ->
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Max), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                row.forEach { tool ->
                    ToolCard(tool, statuses[tool.id], dark, Modifier.weight(1f).fillMaxHeight())
                }
                // 도구가 하나뿐이면 카드가 가로를 다 쓰고, 여럿일 때 남는 칸은 비워 카드 폭을 맞춘다.
                if (row.size == 1 && tools.size > 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun ToolCard(tool: Tool, status: ToolStatus?, dark: Boolean, modifier: Modifier = Modifier) {
    val env = LocalShell.current
    val c = LocalShellColors.current
    Column(
        modifier.heightIn(min = 172.dp).clip(RoundedCornerShape(24.dp)).background(c.surface)
            .clickable { env.nav.showTool(tool.id) }.padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        ToolChip(tool, 44.dp)
        Column {
            Text(stringResource(tool.name), color = c.ink, fontSize = 15.5.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (status != null) {
                Text(status.line, color = c.ink2, fontSize = 12.5.sp, lineHeight = 18.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
            }
        }
        Spacer(Modifier.weight(1f))
        if (status != null) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                // 대기 중에는 이름 아래 상태 줄이 같은 말을 하므로 배지를 두지 않는다.
                if (status.state != RunState.IDLE) StatusBadge(status.state, tool.accent.of(dark)) else Spacer(Modifier.size(1.dp))
                // 실행 중에는 위쪽 띠가 같은 동작을 맡는다.
                val action = if (status.active) null else tool.actions(status).firstOrNull()
                if (action != null) ActionButton(action, c.ink, c.onInk, 38.dp) { env.actions.run(tool, action.id) }
            }
        }
    }
}

@Composable
private fun StatusBadge(state: RunState, accent: AccentColors) {
    val c = LocalShellColors.current
    val active = state.active
    val bgTarget = when {
        state == RunState.ERROR -> c.error.copy(alpha = 0.14f)
        active -> accent.tint
        else -> c.surface2
    }
    val fgTarget = when {
        state == RunState.ERROR -> c.error
        active -> accent.onTint
        else -> c.ink2
    }
    val bg by animateColorAsState(bgTarget, Motion.surface(), label = "badgeBg")
    val fg by animateColorAsState(fgTarget, Motion.surface(), label = "badgeFg")
    Row(
        Modifier.clip(RoundedCornerShape(50)).background(bg).padding(horizontal = 9.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        if (active) Box(Modifier.size(6.dp).clip(CircleShape).background(fg))
        Text(stringResource(stateLabel(state)), color = fg, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}

private fun stateLabel(state: RunState): Int = when (state) {
    RunState.IDLE -> R.string.state_idle
    RunState.STARTING -> R.string.state_starting
    RunState.RUNNING -> R.string.state_running
    RunState.PAUSED -> R.string.state_paused
    RunState.ERROR -> R.string.state_error
}

// ───────── 바로 시작

@Composable
private fun QuickStartList(items: List<Pair<Tool, QuickStart>>, dark: Boolean) {
    val env = LocalShell.current
    val c = LocalShellColors.current
    Panel(Modifier.padding(horizontal = 16.dp)) {
        Column(Modifier.padding(vertical = 4.dp)) {
            items.forEachIndexed { index, (tool, quick) ->
                if (index > 0) RowDivider()
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 58.dp).clickable { env.actions.run(tool, quick.actionId) }.padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    ToolChip(tool, 34.dp)
                    Column(Modifier.weight(1f)) {
                        Text(quick.label, color = c.ink, fontSize = 14.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        val sub = listOfNotNull(stringResource(tool.name), quick.detail).joinToString(" · ")
                        Text(sub, color = c.ink3, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    SmallIcon(ShellIcons.Play, c.ink3, 18.dp)
                }
            }
        }
    }
}

