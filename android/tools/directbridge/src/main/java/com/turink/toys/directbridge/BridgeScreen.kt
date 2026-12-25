package com.turink.toys.directbridge

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.turink.toys.core.Fold
import com.turink.toys.core.ToolHost

/** 공유 화면 본문. 위쪽 막대는 셸이 그린다. */
@Composable
fun BridgeScreen(host: ToolHost) {
    BridgeTheme {
        val context = LocalContext.current
        val state by BridgeState.state.collectAsStateWithLifecycle()
        val wifi = rememberWifiSettings()
        var showPermission by remember { mutableStateOf(false) }
        var showEdit by remember { mutableStateOf(false) }
        val deviceNames = remember { DeviceNames.get(context) }
        val aliases by deviceNames.aliases.collectAsStateWithLifecycle()
        var editingDevice by remember { mutableStateOf<String?>(null) }
        val today by rememberUsageToday()
        val limits = remember { UsageLimits.get(context) }
        val rules by limits.rules.collectAsStateWithLifecycle()
        val newLabel = stringResource(R.string.db_devices_new)
        val newNumbered = stringResource(R.string.db_devices_new_n)

        val permissionLauncher = rememberLauncherForActivityResult(
            ActivityResultContracts.RequestMultiplePermissions(),
        ) {
            when {
                !canShare(context) -> BridgeState.showError(BridgeError.PERMISSION)
                !wifiEnabled(context) -> BridgeState.showError(BridgeError.WIFI_OFF)
                else -> BridgeService.start(context)
            }
        }

        fun tryStart() = when {
            // 알림 권한을 거절했어도 매번 권한 안내를 띄우지 않도록, 공유에 꼭 필요한 권한만 본다.
            !canShare(context) -> showPermission = true
            !wifiEnabled(context) -> BridgeState.showError(BridgeError.WIFI_OFF)
            else -> BridgeService.start(context)
        }

        fun onErrorAction(error: BridgeError) {
            when (error) {
                BridgeError.WIFI_OFF -> context.startActivity(Intent(Settings.Panel.ACTION_WIFI))
                BridgeError.PERMISSION -> context.startActivity(
                    Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)),
                )
                else -> tryStart()
            }
        }

        // 홈 카드, 알림, 바로가기에서 「공유 시작」으로 들어오면 권한 안내와 오류 안내까지 이 화면에서 마저 처리한다.
        LaunchedEffect(host.launchAction) {
            if (host.launchAction == DirectBridgeTool.ACTION_START) {
                host.consumeLaunchAction()
                tryStart()
            }
        }

        val listed = state.listedDevices()
        BridgePage {
            HeroCard(state, today, onStart = { tryStart() }, onStop = { BridgeService.stop(context) }, onErrorAction = ::onErrorAction)
            Fold(listed.takeIf { state.phase == Phase.RUNNING && it.isNotEmpty() }) { devices ->
                DevicesCard(
                    devices, state.devices.size, state.holds, Devices.displayNames(devices, aliases, newLabel, newNumbered), aliases, today, rules,
                    onLift = { d -> today?.let { limits.lift(d.key, it.date) } },
                ) { editingDevice = it.key }
            }
            today?.let { UsageCard(it) { host.openPage(R.string.db_usage_title) { UsagePage() } } }
            InfoCard(wifi.ssid, state.ownerAddress, wifi.port) { showEdit = true }
            GuideCard(open = state.phase == Phase.RUNNING && state.clients == 0, wifi.ssid, state.ownerAddress, wifi.port)
            NotesCard()
            Spacer(Modifier.height(16.dp))
        }

        if (showPermission) {
            PermissionSheet(
                onContinue = { showPermission = false; permissionLauncher.launch(requiredPermissions()) },
                onDismiss = { showPermission = false },
            )
        }
        listed.firstOrNull { it.key == editingDevice }?.let { device ->
            val title = Devices.displayNames(listed, aliases, newLabel, newNumbered).getValue(device.key)
            DeviceSheet(
                device, title, aliases[device.key], today?.of(device.key) ?: Traffic(), state.holds[device.key], onDismiss = { editingDevice = null },
            ) { name ->
                deviceNames.setAlias(device.key, name)
                editingDevice = null
            }
        }
        if (showEdit) WifiEditSheet(wifi) { showEdit = false }
    }
}
