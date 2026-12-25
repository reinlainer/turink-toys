package com.turink.toys.directbridge

import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.turink.toys.core.Fold
import com.turink.toys.core.FoldColumn
import com.turink.toys.core.Motion
import com.turink.toys.core.SmallIcon
import com.turink.toys.core.fill

fun DeviceKind.icon(): ImageVector = when (this) {
    DeviceKind.COMPUTER -> BridgeIcons.Laptop
    DeviceKind.TABLET -> BridgeIcons.Tablet
    DeviceKind.PHONE -> BridgeIcons.Phone
    DeviceKind.OTHER -> BridgeIcons.Nearby
}

/** 공유 중에 연결된 기기와 접속을 끊은 기기를 오늘 사용량과 함께 한 줄씩 보여 준다. 줄을 누르면 이름, 한도, 접속을 다룬다. */
@Composable
fun DevicesCard(
    devices: List<ConnectedDevice>,
    connected: Int,
    holds: Map<String, Hold>,
    names: Map<String, String>,
    aliases: Map<String, String>,
    today: UsageToday?,
    rules: LimitRules,
    onLift: (ConnectedDevice) -> Unit,
    onOpen: (ConnectedDevice) -> Unit,
) {
    val c = LocalBridgeColors.current
    BridgeCard {
        Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.db_devices_title), color = c.sub, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            AnimatedContent(connected, transitionSpec = Motion.fadeThrough(), label = "deviceCount") {
                Text("$it", color = c.onTint, fontSize = 12.5.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(50)).background(c.tint).padding(horizontal = 9.dp, vertical = 2.dp))
            }
        }
        FoldColumn(devices, keyOf = { it.key }) { device, first ->
            Column {
                if (!first) RowDivider(start = 76.dp)
                DeviceRow(
                    device, names[device.key].orEmpty(), named = aliases[device.key] != null || device.autoName != null,
                    today, rules, holds[device.key], onLift = { onLift(device) },
                ) { onOpen(device) }
            }
        }
    }
}

/** 줄 오른쪽 끝에 두는 것. 접속을 끊었거나 한도로 막혔으면 푸는 단추, 이름이 없으면 이름 붙이기, 그 밖에는 연필. */
private enum class RowAction { ALLOW, LIFT, NAME, EDIT }

@Composable
private fun DeviceRow(
    device: ConnectedDevice,
    name: String,
    named: Boolean,
    today: UsageToday?,
    rules: LimitRules,
    hold: Hold?,
    onLift: () -> Unit,
    onClick: () -> Unit,
) {
    val c = LocalBridgeColors.current
    val used = today?.of(device.key) ?: Traffic()
    val limit = rules.limitOf(device.key)
    // 끊은 기기는 한도보다 접속을 먼저 풀어야 하므로 그 상태만 보여 준다.
    val blocked = hold == null && today != null && rules.isBlocked(device.key, today)
    val lifted = today != null && rules.isLifted(device.key, today.date)
    val usage = when {
        hold != null -> holdEnd(hold)?.let { stringResource(R.string.db_devices_held).fill("time" to it) } ?: stringResource(R.string.db_devices_held_stop)
        blocked && limit != null -> stringResource(R.string.db_devices_blocked).fill("limit" to SizeText.exact(limit))
        device.ip == null -> stringResource(R.string.db_devices_usage_unknown)
        // 한도에는 모바일 데이터만 세므로, 한도가 있으면 그 양만 보여 준다.
        limit != null && lifted -> stringResource(R.string.db_devices_lifted).fill("size" to SizeText.short(used.cellular))
        limit != null -> stringResource(R.string.db_devices_usage_limit).fill("size" to SizeText.short(used.cellular), "limit" to SizeText.exact(limit))
        else -> stringResource(R.string.db_devices_usage).fill("size" to SizeText.short(used.total))
    }
    Row(
        Modifier.fillMaxWidth().clickable(onClickLabel = stringResource(R.string.db_devices_edit), onClick = onClick)
            .padding(start = 20.dp, end = 14.dp, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(Modifier.size(42.dp).clip(RoundedCornerShape(13.dp)).background(if (blocked) c.errBg else if (hold != null) c.noteBg else c.tint), contentAlignment = Alignment.Center) {
            AnimatedContent(device.kind, transitionSpec = Motion.fadeThrough(), label = "deviceKind") {
                SmallIcon(it.icon(), if (blocked) c.errIcon else if (hold != null) c.sub else c.onTint, 22.dp)
            }
        }
        Column(Modifier.weight(1f)) {
            AnimatedContent(name, transitionSpec = Motion.fadeThrough(), label = "deviceName") {
                Text(it, color = c.text, fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Text(usage, color = if (blocked) c.errAction else c.sub, fontSize = 12.5.sp, lineHeight = 17.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Fold(limit.takeIf { hold == null && !lifted && (device.ip != null || blocked) }) { LimitBar(used.cellular, it, blocked, Modifier.padding(top = 6.dp)) }
        }
        val action = if (hold != null) RowAction.ALLOW else if (blocked) RowAction.LIFT else if (named) RowAction.EDIT else RowAction.NAME
        AnimatedContent(action, transitionSpec = Motion.fadeThrough(), label = "deviceAction") {
            when (it) {
                RowAction.EDIT -> Box(Modifier.padding(6.dp)) { SmallIcon(BridgeIcons.Pencil, c.sub, 18.dp) }
                RowAction.NAME -> ActionPill(stringResource(R.string.db_devices_name_action), c.tint, c.onTint)
                RowAction.ALLOW -> ActionPill(stringResource(R.string.db_hold_allow), c.tint, c.onTint, Modifier.clickable(role = Role.Button) { BridgeState.allow(device.key) })
                RowAction.LIFT -> ActionPill(stringResource(R.string.db_limit_lift), c.errBg, c.errAction, Modifier.clickable(role = Role.Button, onClick = onLift))
            }
        }
    }
}

@Composable
private fun ActionPill(text: String, bg: Color, fg: Color, click: Modifier = Modifier) {
    Text(text, color = fg, fontSize = 12.5.sp, fontWeight = FontWeight.Bold, maxLines = 1,
        modifier = Modifier.clip(RoundedCornerShape(50)).then(click).background(bg).padding(horizontal = 11.dp, vertical = 6.dp))
}
