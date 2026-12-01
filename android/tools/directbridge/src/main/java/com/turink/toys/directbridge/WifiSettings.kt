package com.turink.toys.directbridge

import android.widget.Toast
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle

/** 지금 저장된 Wi-Fi 이름·비밀번호·포트. 다른 화면에서 바꾸면 따라 바뀐다. */
class WifiSettings(val ssid: String, val password: String, val port: Int)

@Composable
fun rememberWifiSettings(): WifiSettings {
    val context = LocalContext.current
    val config = remember { BridgeConfig(context) }
    val revision by BridgeConfig.revision.collectAsStateWithLifecycle()
    return remember(revision) { WifiSettings(config.networkName, config.passphrase, config.port) }
}

/** Wi-Fi 이름·비밀번호 편집 시트. 저장하면 공유 중이었을 때 새 설정으로 그룹을 다시 연다. */
@Composable
fun WifiEditSheet(wifi: WifiSettings, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val state by BridgeState.state.collectAsStateWithLifecycle()
    val saved = stringResource(R.string.db_edit_saved)
    EditSheet(wifi.ssid, wifi.password, onDismiss) { newName, newPassword ->
        onDismiss()
        BridgeConfig(context).update(newName, newPassword)
        if (state.phase == Phase.RUNNING || state.phase == Phase.STARTING) BridgeService.restart(context)
        Toast.makeText(context, saved, Toast.LENGTH_LONG).show()
    }
}
