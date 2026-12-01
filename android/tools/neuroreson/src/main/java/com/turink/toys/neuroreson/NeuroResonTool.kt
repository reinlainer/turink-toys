package com.turink.toys.neuroreson

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import com.turink.toys.core.AccentColors
import com.turink.toys.core.ActionResult
import com.turink.toys.core.QuickStart
import com.turink.toys.core.RunState
import com.turink.toys.core.ShellIcons
import com.turink.toys.core.Tool
import com.turink.toys.core.ToolAccent
import com.turink.toys.core.ToolAction
import com.turink.toys.core.ToolHost
import com.turink.toys.core.ToolStatus
import com.turink.toys.core.fill
import com.turink.toys.neuroreson.player.NeuroPlayer
import com.turink.toys.neuroreson.player.StartResult
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow

object NeuroResonTool : Tool {
    const val ACTION_PLAY = "play"
    const val ACTION_PAUSE = "pause"
    const val ACTION_RESUME = "resume"
    const val ACTION_STOP = "stop"

    override val id = "neuroreson"
    override val name = R.string.nr_tool_name
    override val icon = R.drawable.ic_tool_neuroreson
    override val accent = ToolAccent(
        light = AccentColors(
            gradient = listOf(Color(0xFF24324D), Color(0xFF172033), Color(0xFF0D1422)),
            solid = Color(0xFF172033), onSolid = Color.White,
            tint = Color(0xFFE1F2EE), onTint = Color(0xFF2C7B6E),
        ),
        dark = AccentColors(
            gradient = listOf(Color(0xFF1F2B42), Color(0xFF141C2C), Color(0xFF0A101B)),
            solid = Color(0xFF1F2B42), onSolid = Color.White,
            tint = Color(0xFF173532), onTint = Color(0xFF8FE0D2),
        ),
    )

    /** 재생 상태를 따라간다. 재생 중에는 표시한 시계가 바뀌는 때마다 한 번씩 새로 낸다. */
    @OptIn(ExperimentalCoroutinesApi::class)
    override fun status(context: Context): Flow<ToolStatus> {
        val labels = StatusLabels.of(context.applicationContext)
        return NeuroPlayer.state.flatMapLatest { snapshot ->
            flow {
                while (true) {
                    val now = System.currentTimeMillis()
                    emit(toolStatus(snapshot, now, labels))
                    delay(msToNextTick(snapshot, now) ?: break)
                }
            }
        }.distinctUntilChanged()
    }

    override fun actions(status: ToolStatus): List<ToolAction> {
        val stop = ToolAction(ACTION_STOP, R.string.nr_stop, ShellIcons.Stop, ToolAction.Emphasis.SECONDARY)
        return when (status.state) {
            RunState.RUNNING -> listOf(ToolAction(ACTION_PAUSE, R.string.nr_pause, ShellIcons.Pause), stop)
            RunState.PAUSED -> listOf(ToolAction(ACTION_RESUME, R.string.nr_play, ShellIcons.Play), stop)
            RunState.IDLE, RunState.STARTING, RunState.ERROR ->
                listOf(ToolAction(ACTION_PLAY, R.string.nr_play, ShellIcons.Play))
        }
    }

    override fun perform(context: Context, actionId: String): ActionResult = when (actionId) {
        ACTION_PLAY -> {
            val choice = NeuroSettingsStore.of(context).current.startChoice()
            startResult(context, NeuroPlayer.play(context, choice.preset, choice.timerMinutes))
        }
        ACTION_RESUME -> startResult(context, NeuroPlayer.resume(context))
        ACTION_PAUSE -> {
            NeuroPlayer.pause(context)
            ActionResult.Done
        }
        ACTION_STOP -> {
            NeuroPlayer.stop(context)
            ActionResult.Done
        }
        else -> throw IllegalArgumentException("unknown action: $actionId")
    }

    private fun startResult(context: Context, result: StartResult): ActionResult = when (result) {
        StartResult.STARTED -> ActionResult.Done
        StartResult.NO_HEADPHONES -> ActionResult.Message(context.getString(R.string.nr_toast_headphones_required))
        StartResult.FAILED -> ActionResult.Message(context.getString(R.string.nr_toast_playback_error))
    }

    override fun quickStarts(context: Context): List<QuickStart> {
        val choice = NeuroSettingsStore.of(context).current.startChoice()
        return listOf(
            QuickStart(
                id = "recent",
                label = choice.preset.title(context),
                detail = timerLabel(context, choice.timerMinutes),
                actionId = ACTION_PLAY,
            ),
        )
    }

    @Composable
    override fun Screen(host: ToolHost) = NeuroMainScreen(host)

    override val hasSettings = true

    @Composable
    override fun Settings(host: ToolHost) = NeuroSettingsScreen(host)

}

/** 타이머 값의 표시 이름(`45분`, `무제한`). */
fun timerLabel(context: Context, minutes: Int?): String =
    if (minutes == null) context.getString(R.string.nr_timer_unlimited)
    else context.getString(R.string.nr_timer_minutes).fill("minutes" to minutes)
