package com.turink.toys.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.turink.toys.HomeLayout
import com.turink.toys.R
import com.turink.toys.Route
import com.turink.toys.Tools
import com.turink.toys.core.LocalShellColors
import com.turink.toys.core.Motion
import com.turink.toys.core.ShellIcons
import com.turink.toys.core.ThemeMode

@Composable
fun SettingsScreen() {
    val env = LocalShell.current
    val settings = env.settings
    val actions = env.actions
    val visible = Tools.visible(settings)
    Column(Modifier.fillMaxSize()) {
        PageBar(title = { BarTitle(stringResource(R.string.settings)) }, onBack = { env.nav.back() })
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            GroupTitle(stringResource(R.string.settings_group_display))
            SettingsGroup {
                SettingRow(stringResource(R.string.settings_theme), lead = { LeadIcon(AppIcons.Moon) })
                Segmented(
                    options = listOf(
                        ThemeMode.SYSTEM to stringResource(R.string.theme_system),
                        ThemeMode.LIGHT to stringResource(R.string.theme_light),
                        ThemeMode.DARK to stringResource(R.string.theme_dark),
                    ),
                    selected = settings.themeMode,
                    onSelect = settings::updateTheme,
                )
                if (actions.canPickLanguage) {
                    RowDivider()
                    val current = LocalConfiguration.current.locales[0]
                    SettingRow(
                        stringResource(R.string.settings_language),
                        lead = { LeadIcon(AppIcons.Globe) },
                        value = current.getDisplayLanguage(current).replaceFirstChar { it.titlecase(current) },
                        chevron = true,
                        onClick = actions::openLanguageSettings,
                    )
                }
            }

            GroupTitle(stringResource(R.string.settings_group_home))
            SettingsGroup {
                SettingRow(
                    stringResource(R.string.settings_running_first),
                    subtitle = stringResource(R.string.settings_running_first_desc),
                    onClick = { settings.updateRunningFirst(!settings.runningFirst) },
                    trailing = { ShellSwitch(settings.runningFirst, settings::updateRunningFirst) },
                )
                RowDivider()
                SettingRow(
                    stringResource(R.string.settings_home_tools),
                    value = stringResource(R.string.home_tools_count, visible.size, Tools.all.size),
                    chevron = true,
                    onClick = { env.nav.push(Route.HomeOrder) },
                )
            }

            val withSettings = visible.filter { it.hasSettings }
            if (withSettings.isNotEmpty()) {
                GroupTitle(stringResource(R.string.settings_group_tools))
                SettingsGroup {
                    withSettings.forEachIndexed { index, tool ->
                        if (index > 0) RowDivider()
                        SettingRow(
                            stringResource(tool.name),
                            lead = { ToolChip(tool, 32.dp) },
                            chevron = true,
                            onClick = { env.nav.push(Route.ToolSettings(tool.id)) },
                        )
                    }
                }
            }

            GroupTitle(stringResource(R.string.settings_group_notifications))
            SettingsGroup {
                SettingRow(
                    stringResource(R.string.settings_notifications),
                    subtitle = stringResource(R.string.settings_notifications_desc),
                    lead = { LeadIcon(AppIcons.Bell) },
                    chevron = true,
                    onClick = actions::openNotificationSettings,
                )
            }

            GroupTitle(stringResource(R.string.settings_group_about))
            SettingsGroup {
                UpdateRow()
                RowDivider()
                SettingRow(
                    stringResource(R.string.settings_about),
                    value = actions.versionName,
                    chevron = true,
                    onClick = { env.nav.push(Route.About) },
                )
            }
            Spacer(Modifier.height(24.dp).windowInsetsPadding(WindowInsets.navigationBars))
        }
    }
}

/** 설정 > 홈 > 홈에 보일 도구. 보일 도구와 순서를 고른다. */
@Composable
fun HomeOrderScreen() {
    val env = LocalShell.current
    val settings = env.settings
    val c = LocalShellColors.current
    val ordered = HomeLayout.ordered(Tools.ids, settings.order)
    val visible = HomeLayout.visible(Tools.ids, settings.order, settings.hidden)
    Column(Modifier.fillMaxSize()) {
        PageBar(title = { BarTitle(stringResource(R.string.settings_home_tools)) }, onBack = { env.nav.back() })
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            Text(
                stringResource(R.string.home_tools_note), color = c.ink2, fontSize = 13.sp,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 6.dp),
            )
            SettingsGroup(Modifier.padding(top = 8.dp)) {
                ordered.forEachIndexed { index, id ->
                    val tool = Tools.byId(id) ?: return@forEachIndexed
                    if (index > 0) RowDivider()
                    val shown = id in visible
                    val last = shown && visible.size == 1
                    Row(
                        Modifier.fillMaxWidth().padding(start = 14.dp, end = 12.dp, top = 6.dp, bottom = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        ToolChip(tool, 34.dp)
                        Column(Modifier.weight(1f).padding(start = 8.dp)) {
                            Text(stringResource(tool.name), color = c.ink, fontSize = 14.5.sp, fontWeight = FontWeight.Medium)
                            AnimatedVisibility(last, enter = Motion.foldEnter, exit = Motion.foldExit) {
                                Text(stringResource(R.string.home_tools_last), color = c.ink3, fontSize = 12.sp)
                            }
                        }
                        IconButton({ settings.updateOrder(HomeLayout.move(ordered, id, -1)) }, enabled = index > 0) {
                            Icon(ShellIcons.Up, stringResource(R.string.order_move_up), tint = if (index > 0) c.ink2 else c.ink3.copy(alpha = 0.4f), modifier = Modifier.size(20.dp))
                        }
                        IconButton({ settings.updateOrder(HomeLayout.move(ordered, id, 1)) }, enabled = index < ordered.lastIndex) {
                            Icon(ShellIcons.ChevronDown, stringResource(R.string.order_move_down), tint = if (index < ordered.lastIndex) c.ink2 else c.ink3.copy(alpha = 0.4f), modifier = Modifier.size(20.dp))
                        }
                        ShellSwitch(
                            shown,
                            { show -> settings.updateHidden(HomeLayout.hiddenAfter(Tools.ids, settings.order, settings.hidden, id, show)) },
                            enabled = !last,
                        )
                    }
                }
            }
            Spacer(Modifier.height(24.dp).windowInsetsPadding(WindowInsets.navigationBars))
        }
    }
}
