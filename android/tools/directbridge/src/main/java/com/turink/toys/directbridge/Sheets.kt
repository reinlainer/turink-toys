package com.turink.toys.directbridge

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.turink.toys.core.PillButton
import com.turink.toys.core.SmallIcon
import com.turink.toys.core.fill

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun Sheet(onDismiss: () -> Unit, content: @Composable () -> Unit) {
    val c = LocalBridgeColors.current
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = c.card,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
    ) {
        // 시트가 키보드·내비게이션 바 영역을 이미 비워 준다(기본 windowInsets = safeDrawing).
        // 여기서 한 번 더 비우면 공간이 이중으로 빠져 버튼이 찌그러지므로 스크롤만 둔다.
        Column(Modifier.verticalScroll(rememberScrollState()).padding(start = 22.dp, end = 22.dp, bottom = 16.dp)) { content() }
    }
}

@Composable
internal fun SheetTitle(text: String) {
    Text(text, color = LocalBridgeColors.current.text, fontSize = 20.sp, fontWeight = FontWeight.Bold,
        modifier = Modifier.padding(bottom = 18.dp))
}

@Composable
internal fun CancelButton(onClick: () -> Unit) {
    TextButton(onClick = onClick, modifier = Modifier.fillMaxWidth().padding(top = 6.dp)) {
        Text(stringResource(R.string.db_perm_cancel), color = LocalBridgeColors.current.sub, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun PermissionSheet(onContinue: () -> Unit, onDismiss: () -> Unit) {
    val c = LocalBridgeColors.current
    Sheet(onDismiss) {
        SheetTitle(stringResource(R.string.db_perm_title))
        PermRow(BridgeIcons.Nearby, stringResource(R.string.db_perm_nearby_name), stringResource(R.string.db_perm_nearby_body))
        PermRow(BridgeIcons.Bell, stringResource(R.string.db_perm_notify_name), stringResource(R.string.db_perm_notify_body))
        Spacer(Modifier.height(4.dp))
        PillButton(stringResource(R.string.db_perm_continue), c.b2, Color.White, onClick = onContinue)
        CancelButton(onDismiss)
    }
}

@Composable
private fun PermRow(icon: ImageVector, name: String, body: String) {
    val c = LocalBridgeColors.current
    Row(Modifier.padding(bottom = 16.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Box(Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(c.tint), contentAlignment = Alignment.Center) {
            SmallIcon(icon, c.onTint, 22.dp)
        }
        Column {
            Text(name, color = c.text, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            Text(body, color = c.sub, fontSize = 13.5.sp, lineHeight = 20.sp)
        }
    }
}

/**
 * Wi-Fi 이름과 비밀번호 편집. 이름 앞의 「DIRECT-」는 시스템 규칙이라 고정해서 보여 준다.
 * 비밀번호는 창을 열 때마다 가린 상태로 시작하고, 눈 모양 버튼으로만 드러낸다.
 */
@Composable
fun EditSheet(name: String, password: String, onDismiss: () -> Unit, onSave: (String, String) -> Unit) {
    val c = LocalBridgeColors.current
    var suffix by remember { mutableStateOf(name.removePrefix(BridgeConfig.PREFIX)) }
    var pw by remember { mutableStateOf(password) }
    var showPw by remember { mutableStateOf(false) }
    var generated by remember { mutableStateOf(false) }
    val ssidProblem = BridgeConfig.checkSuffix(suffix)
    val pwProblem = BridgeConfig.checkPassword(pw)
    val newName = BridgeConfig.PREFIX + suffix
    val changed = newName != name || pw != password
    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = c.b2, cursorColor = c.b2, focusedTextColor = c.text, unfocusedTextColor = c.text,
        focusedPrefixColor = c.sub, unfocusedPrefixColor = c.sub,
    )
    Sheet(onDismiss) {
        SheetTitle(stringResource(R.string.db_edit_title))

        FieldLabel(stringResource(R.string.db_edit_ssid))
        OutlinedTextField(
            value = suffix,
            onValueChange = { suffix = it.replace("\n", "") },
            prefix = { Text(BridgeConfig.PREFIX) },
            singleLine = true,
            isError = ssidProblem != null,
            shape = RoundedCornerShape(14.dp),
            colors = fieldColors,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false),
            supportingText = {
                val msg = when (ssidProblem) {
                    SsidProblem.BAD_START -> stringResource(R.string.db_edit_ssid_error)
                    SsidProblem.TOO_LONG -> stringResource(R.string.db_edit_ssid_toolong)
                    null -> stringResource(R.string.db_edit_ssid_help)
                }
                Text(richText(msg), lineHeight = 17.sp)
            },
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(8.dp))

        FieldLabel(stringResource(R.string.db_edit_password))
        OutlinedTextField(
            value = pw,
            onValueChange = {
                if (it.length <= BridgeConfig.MAX_PASSWORD) {
                    pw = it.replace("\n", "")
                    generated = false
                }
            },
            singleLine = true,
            isError = pwProblem != null,
            shape = RoundedCornerShape(14.dp),
            colors = fieldColors,
            visualTransformation = if (showPw) VisualTransformation.None else PasswordVisualTransformation(),
            // 비밀번호용 키보드는 입력을 학습하거나 추천 단어로 띄우지 않는다.
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
            trailingIcon = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = { showPw = !showPw }) {
                        Icon(
                            if (showPw) BridgeIcons.EyeOff else BridgeIcons.Eye,
                            contentDescription = stringResource(if (showPw) R.string.db_edit_password_hide else R.string.db_edit_password_show),
                            tint = c.sub, modifier = Modifier.size(22.dp),
                        )
                    }
                    TextButton(onClick = { pw = BridgeConfig.newPassphrase(); generated = true }) {
                        Text(stringResource(R.string.db_edit_generate), color = c.onTint, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    }
                }
            },
            supportingText = {
                Text(when {
                    pwProblem == PasswordProblem.TOO_SHORT -> stringResource(R.string.db_edit_password_error).fill("n" to pw.length)
                    pwProblem == PasswordProblem.NOT_ASCII -> stringResource(R.string.db_edit_password_ascii)
                    generated && !showPw -> stringResource(R.string.db_edit_password_generated)
                    else -> stringResource(R.string.db_edit_password_help)
                }, lineHeight = 17.sp)
            },
            modifier = Modifier.fillMaxWidth(),
        )

        NoteBox(richText(stringResource(R.string.db_edit_warn)), c.errBg, c.errBody, Modifier.padding(top = 8.dp, bottom = 14.dp))
        val ok = ssidProblem == null && pwProblem == null && changed
        PillButton(stringResource(R.string.db_edit_save), if (ok) c.b2 else c.disabled, if (ok) Color.White else c.onDisabled, enabled = ok) {
            onSave(newName, pw)
        }
        CancelButton(onDismiss)
    }
}

@Composable
internal fun FieldLabel(text: String) {
    Text(text, color = LocalBridgeColors.current.sub, fontSize = 13.sp, fontWeight = FontWeight.Bold,
        modifier = Modifier.padding(bottom = 6.dp))
}

/**
 * 기기 한 대의 정보, 하루 한도, 접속 끊기, 이름 붙이기. 자동으로 찾은 이름과 주소를 함께 보여 주어 자동 이름이 됐는지 바로 알 수 있다.
 * 이름을 비우고 저장하면 자동 이름으로 돌아간다.
 */
@Composable
fun DeviceSheet(device: ConnectedDevice, title: String, alias: String?, today: Traffic, hold: Hold?, onDismiss: () -> Unit, onSave: (String?) -> Unit) {
    val c = LocalBridgeColors.current
    var name by remember { mutableStateOf(alias.orEmpty()) }
    val changed = name.trim() != alias.orEmpty()
    val unknown = stringResource(R.string.db_device_unknown)
    Sheet(onDismiss) {
        Row(Modifier.padding(bottom = 16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(Modifier.size(44.dp).clip(RoundedCornerShape(13.dp)).background(c.tint), contentAlignment = Alignment.Center) {
                SmallIcon(device.kind.icon(), c.onTint, 24.dp)
            }
            Text(title, color = c.text, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        }
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(c.noteBg).padding(horizontal = 14.dp, vertical = 6.dp)) {
            DetailRow(stringResource(R.string.db_device_auto), device.autoName ?: stringResource(R.string.db_device_auto_none))
            DetailRow(stringResource(R.string.db_device_ip), device.ip ?: unknown)
            DetailRow(
                stringResource(R.string.db_device_address),
                device.address?.let { if (device.privateAddress) stringResource(R.string.db_device_address_private).fill("address" to it) else it } ?: unknown,
            )
            if (device.ip == null) {
                DetailRow(stringResource(R.string.db_device_usage), stringResource(R.string.db_device_usage_none))
            } else {
                DetailRow(stringResource(R.string.db_device_usage), SizeText.short(today.total))
                // 한도에는 모바일 데이터만 세므로, 두 종류를 함께 썼으면 나눠 보여 준다.
                if (today.other > 0) {
                    DetailRow(stringResource(R.string.db_usage_cellular), SizeText.short(today.cellular))
                    DetailRow(stringResource(R.string.db_usage_other), SizeText.short(today.other))
                }
            }
        }
        LimitSetting(device.key, Modifier.padding(top = 10.dp))
        ConnectionSetting(device, hold, onDisconnected = onDismiss)
        if (device.ip == null) NoteBox(AnnotatedString(stringResource(R.string.db_limit_uncountable)), c.noteBg, c.sub)
        Spacer(Modifier.height(12.dp))
        FieldLabel(stringResource(R.string.db_device_name))
        OutlinedTextField(
            value = name,
            onValueChange = { name = it.replace("\n", "") },
            singleLine = true,
            placeholder = { Text(device.autoName ?: stringResource(R.string.db_device_name_placeholder)) },
            shape = RoundedCornerShape(14.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = c.b2, cursorColor = c.b2, focusedTextColor = c.text, unfocusedTextColor = c.text,
                focusedPlaceholderColor = c.sub, unfocusedPlaceholderColor = c.sub,
            ),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
            supportingText = { Text(stringResource(R.string.db_device_name_help)) },
            modifier = Modifier.fillMaxWidth(),
        )
        val note = when {
            !device.stableKey -> R.string.db_device_unstable_note
            device.privateAddress -> R.string.db_device_private_note
            else -> null
        }
        if (note != null) NoteBox(richText(stringResource(note)), c.noteBg, c.sub, Modifier.padding(top = 8.dp))
        Spacer(Modifier.height(14.dp))
        PillButton(stringResource(R.string.db_device_save), if (changed) c.b2 else c.disabled, if (changed) Color.White else c.onDisabled, enabled = changed) {
            onSave(name.trim().ifEmpty { null })
        }
        CancelButton(onDismiss)
    }
}

@Composable
private fun DetailRow(label: String, value: String) {
    val c = LocalBridgeColors.current
    Row(Modifier.fillMaxWidth().padding(vertical = 7.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(label, color = c.sub, fontSize = 13.sp)
        Text(value, color = c.text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
    }
}
