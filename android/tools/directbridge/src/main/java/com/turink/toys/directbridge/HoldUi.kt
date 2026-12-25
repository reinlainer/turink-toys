package com.turink.toys.directbridge

import android.os.SystemClock
import android.text.format.DateFormat
import android.widget.Toast
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp
import com.turink.toys.core.Fold
import com.turink.toys.core.PillButton
import com.turink.toys.core.fill
import java.util.Date

/** 접속을 다시 받을 시각(예: 오후 2:35). 공유를 끌 때까지면 null. */
@Composable
internal fun holdEnd(hold: Hold): String? {
    val context = LocalContext.current
    return remember(hold.until) {
        hold.until?.let { DateFormat.getTimeFormat(context).format(Date(System.currentTimeMillis() + it - SystemClock.elapsedRealtime())) }
    }
}

/** 기기 하나의 접속: 「끊기」, 끊은 뒤에는 언제까지 받지 않는지와 「다시 허용」. */
@Composable
internal fun ConnectionSetting(device: ConnectedDevice, hold: Hold?, onDisconnected: () -> Unit) {
    val c = LocalBridgeColors.current
    val context = LocalContext.current
    var choosing by remember { mutableStateOf(false) }
    Column {
        Fold(hold) { held ->
            val end = holdEnd(held)
            ActionBanner(
                stringResource(R.string.db_hold_title),
                if (end != null) stringResource(R.string.db_hold_body).fill("time" to end) else stringResource(R.string.db_hold_body_stop),
                stringResource(R.string.db_hold_allow), c.noteBg, c.text, c.sub, c.onTint,
            ) { BridgeState.allow(device.key) }
        }
        // IP를 모르면 어느 연결이 이 기기의 것인지 알 수 없어 끊을 수 없다.
        Fold(Unit.takeIf { hold == null && device.ip != null }) {
            SettingRow(stringResource(R.string.db_hold_connection), stringResource(R.string.db_hold_connected), stringResource(R.string.db_hold_disconnect)) { choosing = true }
        }
    }
    if (choosing) {
        val done = stringResource(R.string.db_hold_done)
        DisconnectSheet(onDismiss = { choosing = false }) { time ->
            choosing = false
            BridgeService.disconnect(context, device.key, time)
            // 제한하지 않으면 목록에 달라지는 것이 없어 따로 알린다.
            if (time == HoldTime.NONE) Toast.makeText(context, done, Toast.LENGTH_SHORT).show()
            onDisconnected()
        }
    }
}

/** 접속을 끊기 전에, 얼마 동안 다시 접속하지 못하게 할지 고른다. */
@Composable
internal fun DisconnectSheet(onDismiss: () -> Unit, onDisconnect: (HoldTime) -> Unit) {
    val c = LocalBridgeColors.current
    var time by remember { mutableStateOf(HoldTime.MIN_5) }
    Sheet(onDismiss) {
        SheetTitle(stringResource(R.string.db_hold_sheet_title))
        FieldLabel(stringResource(R.string.db_hold_field))
        HoldTime.entries.sortedBy { it == HoldTime.NONE }.forEach {
            val detail = if (it == HoldTime.NONE) stringResource(R.string.db_hold_none_detail) else null
            Option(it.label(), detail, time == it) { time = it }
        }
        NoteBox(AnnotatedString(stringResource(R.string.db_hold_help)), c.noteBg, c.sub, Modifier.padding(top = 12.dp, bottom = 14.dp))
        PillButton(stringResource(R.string.db_hold_sheet_title), c.b2, Color.White) { onDisconnect(time) }
        CancelButton(onDismiss)
    }
}

@Composable
private fun HoldTime.label(): String = when (this) {
    HoldTime.NONE -> stringResource(R.string.db_hold_none)
    HoldTime.MIN_5, HoldTime.MIN_30 -> stringResource(R.string.db_hold_minutes).fill("n" to minutes!!)
    HoldTime.HOUR_1 -> stringResource(R.string.db_hold_hour)
    HoldTime.UNTIL_STOP -> stringResource(R.string.db_hold_until_stop)
}
