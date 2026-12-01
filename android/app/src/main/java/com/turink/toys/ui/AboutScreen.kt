package com.turink.toys.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.turink.toys.R
import com.turink.toys.Tools
import com.turink.toys.core.LocalShellColors
import com.turink.toys.core.Panel

@Composable
fun AboutScreen() {
    val env = LocalShell.current
    val c = LocalShellColors.current
    val url = stringResource(R.string.source_url)
    Column(Modifier.fillMaxSize()) {
        PageBar(title = { BarTitle(stringResource(R.string.about_title)) }, onBack = { env.nav.back() })
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            Panel(Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) {
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Icon(AppIcons.Toolbox, null, tint = c.ink, modifier = Modifier.size(36.dp))
                        Column {
                            Text(stringResource(R.string.app_name), color = c.ink, fontSize = 21.sp, fontWeight = FontWeight.Bold)
                            env.actions.versionName?.let {
                                Text(stringResource(R.string.about_version, it), color = c.ink3, fontSize = 13.sp)
                            }
                        }
                    }
                    Text(stringResource(R.string.about_description), color = c.ink2, fontSize = 14.sp, lineHeight = 21.sp)
                }
            }

            GroupTitle(stringResource(R.string.about_tools))
            SettingsGroup {
                Tools.all.forEachIndexed { index, tool ->
                    if (index > 0) RowDivider()
                    SettingRow(stringResource(tool.name), lead = { ToolChip(tool, 32.dp) })
                }
            }

            GroupTitle(stringResource(R.string.about_links))
            SettingsGroup {
                SettingRow(
                    stringResource(R.string.about_source),
                    subtitle = url,
                    lead = { LeadIcon(AppIcons.External) },
                    onClick = { env.actions.openLink(url) },
                )
                RowDivider()
                SettingRow(stringResource(R.string.about_license), value = stringResource(R.string.license_name))
            }
            Spacer(Modifier.height(24.dp).windowInsetsPadding(WindowInsets.navigationBars))
        }
    }
}
