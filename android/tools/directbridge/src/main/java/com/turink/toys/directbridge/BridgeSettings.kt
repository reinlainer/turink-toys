package com.turink.toys.directbridge

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.turink.toys.core.ToolHost

/** 설정 > 도구 > DirectBridge. Wi-Fi 이름과 비밀번호, 기본 한도, 붙여 둔 기기 이름을 다룬다. */
@Composable
fun BridgeSettingsScreen(@Suppress("UNUSED_PARAMETER") host: ToolHost) {
    BridgeTheme {
        val c = LocalBridgeColors.current
        val context = LocalContext.current
        val wifi = rememberWifiSettings()
        var showEdit by remember { mutableStateOf(false) }
        val deviceNames = remember { DeviceNames.get(context) }
        val aliases by deviceNames.aliases.collectAsStateWithLifecycle()
        val limits = remember { UsageLimits.get(context) }
        val rules by limits.rules.collectAsStateWithLifecycle()
        var editingLimit by remember { mutableStateOf(false) }

        BridgePage {
            BridgeCard {
                SectionHeader(stringResource(R.string.db_edit_title), stringResource(R.string.db_info_edit)) { showEdit = true }
                SettingRow(stringResource(R.string.db_info_ssid), wifi.ssid)
                RowDivider()
                // 비밀번호는 화면에 드러내지 않는다. 확인과 변경은 편집 시트에서 한다.
                SettingRow(stringResource(R.string.db_edit_password), "•".repeat(wifi.password.length.coerceAtMost(12)))
            }
            BridgeCard {
                SectionHeader(stringResource(R.string.db_limit_title), stringResource(R.string.db_limit_change)) { editingLimit = true }
                SettingRow(stringResource(R.string.db_limit_settings_default), limitText(rules.default))
                Text(
                    stringResource(R.string.db_limit_settings_help), color = c.sub, fontSize = 12.5.sp, lineHeight = 18.sp,
                    modifier = Modifier.padding(start = 20.dp, end = 20.dp, bottom = 10.dp),
                )
            }
            BridgeCard {
                SectionHeader(stringResource(R.string.db_settings_devices_title))
                if (aliases.isEmpty()) {
                    Text(
                        stringResource(R.string.db_settings_devices_empty), color = c.sub, fontSize = 13.5.sp, lineHeight = 20.sp,
                        modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 4.dp, bottom = 14.dp),
                    )
                }
                aliases.entries.sortedBy { it.value }.forEachIndexed { i, (key, name) ->
                    if (i > 0) RowDivider()
                    Row(
                        Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(name, color = c.text, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(key.substringAfter(':'), color = c.sub, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Text(
                            stringResource(R.string.db_settings_alias_remove), color = c.onTint, fontSize = 13.5.sp, fontWeight = FontWeight.Bold,
                            modifier = Modifier.clip(RoundedCornerShape(10.dp)).clickable { deviceNames.setAlias(key, null) }
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                        )
                    }
                }
            }
        }
        if (showEdit) WifiEditSheet(wifi) { showEdit = false }
        if (editingLimit) {
            LimitSheet(
                stringResource(R.string.db_limit_settings_default), rules.default?.let { DeviceLimit.Bytes(it) } ?: DeviceLimit.None,
                default = null, allowDefault = false, onDismiss = { editingLimit = false },
            ) {
                limits.setDefault((it as? DeviceLimit.Bytes)?.bytes)
                editingLimit = false
            }
        }
    }
}

@Composable
private fun SettingRow(label: String, value: String) {
    val c = LocalBridgeColors.current
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp)) {
        Text(label, color = c.sub, fontSize = 12.5.sp)
        Text(value, color = c.text, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
