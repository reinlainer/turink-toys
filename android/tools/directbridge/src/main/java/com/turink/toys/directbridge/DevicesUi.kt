package com.turink.toys.directbridge

import android.text.format.Formatter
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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

/** 공유 중에 연결된 기기를 한 줄씩 보여 준다. 줄을 누르면 이름을 붙이거나 바꾼다. */
@Composable
fun DevicesCard(devices: List<ConnectedDevice>, names: Map<String, String>, aliases: Map<String, String>, onOpen: (ConnectedDevice) -> Unit) {
    val c = LocalBridgeColors.current
    BridgeCard {
        Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.db_devices_title), color = c.sub, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            AnimatedContent(devices.size, transitionSpec = Motion.fadeThrough(), label = "deviceCount") {
                Text("$it", color = c.onTint, fontSize = 12.5.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(50)).background(c.tint).padding(horizontal = 9.dp, vertical = 2.dp))
            }
        }
        FoldColumn(devices, keyOf = { it.key }) { device, first ->
            Column {
                if (!first) RowDivider(start = 76.dp)
                DeviceRow(device, names[device.key].orEmpty(), named = aliases[device.key] != null || device.autoName != null) { onOpen(device) }
            }
        }
    }
}

@Composable
private fun DeviceRow(device: ConnectedDevice, name: String, named: Boolean, onClick: () -> Unit) {
    val c = LocalBridgeColors.current
    val context = LocalContext.current
    val usage = device.bytes?.let { stringResource(R.string.db_devices_usage).fill("size" to Formatter.formatShortFileSize(context, it)) }
        ?: stringResource(R.string.db_devices_usage_unknown)
    val describe = stringResource(R.string.db_devices_edit).fill("name" to name)
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).semantics { contentDescription = describe }
            .padding(start = 20.dp, end = 14.dp, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(Modifier.size(42.dp).clip(RoundedCornerShape(13.dp)).background(c.tint), contentAlignment = Alignment.Center) {
            AnimatedContent(device.kind, transitionSpec = Motion.fadeThrough(), label = "deviceKind") { SmallIcon(it.icon(), c.onTint, 22.dp) }
        }
        Column(Modifier.weight(1f)) {
            AnimatedContent(name, transitionSpec = Motion.fadeThrough(), label = "deviceName") {
                Text(it, color = c.text, fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Text(usage, color = c.sub, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        AnimatedContent(named, transitionSpec = Motion.fadeThrough(), label = "deviceAction") { hasName ->
            if (hasName) {
                Box(Modifier.padding(6.dp)) { SmallIcon(BridgeIcons.Pencil, c.sub, 18.dp) }
            } else {
                Text(stringResource(R.string.db_devices_name_action), color = c.onTint, fontSize = 12.5.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.clip(RoundedCornerShape(50)).background(c.tint).padding(horizontal = 11.dp, vertical = 6.dp))
            }
        }
    }
}
