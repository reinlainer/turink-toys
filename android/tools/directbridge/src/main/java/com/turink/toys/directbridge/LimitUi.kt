package com.turink.toys.directbridge

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.turink.toys.core.Fold
import com.turink.toys.core.Motion
import com.turink.toys.core.PillButton
import com.turink.toys.core.fill

@Composable
internal fun limitText(bytes: Long?): String = bytes?.let(SizeText::exact) ?: stringResource(R.string.db_limit_none)

/** 한도 가운데 쓴 만큼을 채우는 가는 막대. */
@Composable
internal fun LimitBar(used: Long, limit: Long, blocked: Boolean, modifier: Modifier = Modifier) {
    val c = LocalBridgeColors.current
    val share by animateFloatAsState((used.toFloat() / limit).coerceIn(0f, 1f), Motion.standard(), label = "limitShare")
    Box(modifier.fillMaxWidth().height(4.dp).clip(CircleShape).background(if (blocked) c.errBg else c.tint)) {
        if (share > 0f) Box(Modifier.fillMaxWidth(share).fillMaxHeight().clip(CircleShape).background(if (blocked) c.errIcon else c.usageCellular))
    }
}

/** 기기 하나의 하루 한도: 지금 값과 「변경」, 막혔거나 오늘만 해제한 때의 안내와 단추. */
@Composable
internal fun LimitSetting(device: String, modifier: Modifier = Modifier) {
    val c = LocalBridgeColors.current
    val context = LocalContext.current
    val limits = remember { UsageLimits.get(context) }
    val rules by limits.rules.collectAsStateWithLifecycle()
    val todayState by rememberUsageToday()
    val today = todayState ?: return
    var editing by remember { mutableStateOf(false) }
    Column(modifier) {
        val state = when {
            rules.isBlocked(device, today) -> true
            rules.isLifted(device, today.date) -> false
            else -> null
        }
        Fold(state) { blocked ->
            if (blocked) {
                ActionBanner(
                    stringResource(R.string.db_limit_blocked_title), stringResource(R.string.db_limit_blocked_body),
                    stringResource(R.string.db_limit_lift), c.errBg, c.errTitle, c.errBody, c.errAction,
                ) { limits.lift(device, today.date) }
            } else {
                ActionBanner(
                    stringResource(R.string.db_limit_lifted_title), stringResource(R.string.db_limit_lifted_body),
                    stringResource(R.string.db_limit_unlift), c.tint, c.text, c.sub, c.onTint,
                ) { limits.unlift(device) }
            }
        }
        val limit = rules.limitOf(device)
        val value = if (rules.settingOf(device) == DeviceLimit.Default && limit != null) {
            stringResource(R.string.db_limit_default_value).fill("limit" to SizeText.exact(limit))
        } else {
            limitText(limit)
        }
        SettingRow(stringResource(R.string.db_limit_title), value, stringResource(R.string.db_limit_change)) { editing = true }
    }
    if (editing) {
        LimitSheet(
            stringResource(R.string.db_limit_title), rules.settingOf(device), rules.default, allowDefault = true, onDismiss = { editing = false },
        ) {
            limits.setDevice(device, it)
            editing = false
        }
    }
}

/**
 * 하루 한도 정하기. 기기 창, 사용량 페이지, 설정의 기본 한도가 함께 쓴다.
 * @param allowDefault 기본 한도 자체를 정할 때는 「기본 한도 사용」을 보이지 않는다.
 */
@Composable
internal fun LimitSheet(
    title: String,
    setting: DeviceLimit,
    default: Long?,
    allowDefault: Boolean,
    onDismiss: () -> Unit,
    onSave: (DeviceLimit) -> Unit,
) {
    val c = LocalBridgeColors.current
    var choice by remember { mutableStateOf(setting) }
    var amount by remember { mutableStateOf((setting as? DeviceLimit.Bytes)?.let { SizeText.toGb(it.bytes) } ?: "1") }
    val custom = choice is DeviceLimit.Bytes
    val bytes = SizeText.parseGb(amount)
    val result = if (custom) bytes?.let { DeviceLimit.Bytes(it) } else choice
    Sheet(onDismiss) {
        SheetTitle(title)
        if (allowDefault) {
            Option(
                stringResource(R.string.db_limit_default),
                stringResource(R.string.db_limit_default_now).fill("limit" to limitText(default)),
                choice == DeviceLimit.Default,
            ) { choice = DeviceLimit.Default }
        }
        Option(stringResource(R.string.db_limit_none), null, choice == DeviceLimit.None) { choice = DeviceLimit.None }
        Option(stringResource(R.string.db_limit_custom), null, custom) { choice = DeviceLimit.Bytes(bytes ?: SizeText.GB) }
        Fold(Unit.takeIf { custom }) {
            Column(Modifier.padding(top = 6.dp)) {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PRESETS.forEach { preset -> ChoiceChip(SizeText.exact(preset), bytes == preset) { amount = SizeText.toGb(preset) } }
                }
                Spacer(Modifier.height(14.dp))
                FieldLabel(stringResource(R.string.db_limit_field))
                OutlinedTextField(
                    value = amount,
                    onValueChange = { amount = it.replace("\n", "").take(8) },
                    suffix = { Text("GB") },
                    singleLine = true,
                    isError = bytes == null,
                    supportingText = if (bytes == null) ({ Text(stringResource(R.string.db_limit_field_error)) }) else null,
                    shape = RoundedCornerShape(14.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = c.b2, cursorColor = c.b2, focusedTextColor = c.text, unfocusedTextColor = c.text,
                        focusedSuffixColor = c.sub, unfocusedSuffixColor = c.sub,
                    ),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        NoteBox(AnnotatedString(stringResource(R.string.db_limit_help)), c.noteBg, c.sub, Modifier.padding(top = 12.dp, bottom = 14.dp))
        val ok = result != null && result != setting
        PillButton(stringResource(R.string.db_device_save), if (ok) c.b2 else c.disabled, if (ok) Color.White else c.onDisabled, enabled = ok) {
            result?.let(onSave)
        }
        CancelButton(onDismiss)
    }
}

private val PRESETS = listOf(500 * SizeText.MB, SizeText.GB, 2 * SizeText.GB, 5 * SizeText.GB, 10 * SizeText.GB)
