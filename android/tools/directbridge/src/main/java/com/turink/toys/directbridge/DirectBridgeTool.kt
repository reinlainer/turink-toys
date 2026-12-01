package com.turink.toys.directbridge

import android.content.Context
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import com.turink.toys.core.AccentColors
import com.turink.toys.core.ActionResult
import com.turink.toys.core.QuickStart
import com.turink.toys.core.RunState
import com.turink.toys.core.Tool
import com.turink.toys.core.ToolAccent
import com.turink.toys.core.ToolAction
import com.turink.toys.core.ToolHost
import com.turink.toys.core.ToolStatus
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

/** 폰의 Wi-Fi Direct 핫스팟과 프록시로 Mac·iPad에 모바일 데이터를 나눠 주는 도구. */
object DirectBridgeTool : Tool {
    const val ACTION_START = "start"
    const val ACTION_STOP = "stop"

    override val id = "directbridge"
    override val name = R.string.db_tool_name
    override val icon = R.drawable.ic_tool_directbridge

    private val gradient = listOf(Color(0xFF8B6CFF), Color(0xFF5B3FE0), Color(0xFF3E26B8))
    override val accent = ToolAccent(
        light = AccentColors(gradient, Color(0xFF5B3FE0), Color.White, Color(0xFFEFEBFF), Color(0xFF4A30C8)),
        dark = AccentColors(gradient, Color(0xFF5B3FE0), Color.White, Color(0xFF2A2350), Color(0xFFC9BDFF)),
    )

    override fun status(context: Context): Flow<ToolStatus> {
        val labels = StatusLabels(
            off = context.getString(R.string.db_status_off),
            starting = context.getString(R.string.db_status_starting),
            running = context.getString(R.string.db_status_running),
            runningWithDevices = context.getString(R.string.db_status_running_devices),
            errorTitle = { context.getString(it.titleRes) },
        )
        // 사용량은 1초마다 바뀌지만 상태 줄에는 쓰지 않으므로 같은 상태는 다시 내보내지 않는다.
        return BridgeState.state.map { toolStatus(it, labels) }.distinctUntilChanged()
    }

    override fun actions(status: ToolStatus): List<ToolAction> = when (status.state) {
        RunState.IDLE, RunState.ERROR -> listOf(ToolAction(ACTION_START, R.string.db_action_start))
        RunState.STARTING, RunState.RUNNING, RunState.PAUSED -> listOf(ToolAction(ACTION_STOP, R.string.db_action_stop))
    }

    override fun perform(context: Context, actionId: String): ActionResult = when (actionId) {
        // 권한 안내와 오류 안내는 화면이 맡는다.
        ACTION_START ->
            if (canShare(context) && wifiEnabled(context)) {
                BridgeService.start(context)
                ActionResult.Done
            } else {
                ActionResult.OpenScreen
            }
        ACTION_STOP -> {
            BridgeService.stop(context)
            ActionResult.Done
        }
        else -> error("알 수 없는 동작: $actionId")
    }

    /** 공유 중에 알림을 닫았다면 앱을 열 때 되살린다. */
    override fun onShellStart(context: Context) {
        val phase = BridgeState.state.value.phase
        if (phase == Phase.RUNNING || phase == Phase.STARTING) BridgeService.showNotification(context)
    }

    override fun quickStarts(context: Context): List<QuickStart> = listOf(
        QuickStart(
            id = "start", label = context.getString(R.string.db_action_start),
            detail = context.getString(R.string.db_quick_start_detail), actionId = ACTION_START,
        ),
    )

    @Composable
    override fun Screen(host: ToolHost) = BridgeScreen(host)

    override val hasSettings = true

    @Composable
    override fun Settings(host: ToolHost) = BridgeSettingsScreen(host)
}

@get:StringRes
internal val BridgeError.titleRes: Int
    get() = when (this) {
        BridgeError.WIFI_OFF -> R.string.db_err_wifi_off_title
        BridgeError.BUSY -> R.string.db_err_busy_title
        BridgeError.UNSUPPORTED -> R.string.db_err_unsupported_title
        BridgeError.FAILED -> R.string.db_err_failed_title
        BridgeError.LOST -> R.string.db_err_lost_title
        BridgeError.PORT -> R.string.db_err_port_title
        BridgeError.PERMISSION -> R.string.db_err_permission_title
    }
