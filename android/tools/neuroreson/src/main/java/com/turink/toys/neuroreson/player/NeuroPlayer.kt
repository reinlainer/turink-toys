package com.turink.toys.neuroreson.player

import android.content.Context
import android.util.Log
import androidx.core.content.ContextCompat
import com.turink.toys.neuroreson.CARRIER_HZ
import com.turink.toys.neuroreson.NeuroSettingsStore
import com.turink.toys.neuroreson.Preset
import com.turink.toys.neuroreson.minutesToMs
import com.turink.toys.neuroreson.presetById
import com.turink.toys.neuroreson.timerMinutesOf
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class StartResult { STARTED, NO_HEADPHONES, FAILED }

/**
 * 재생 서비스([NeuroPlaybackService])를 부리는 입구. 명령을 서비스 인텐트로 옮기기만 하고
 * 재생 상태는 서비스가 [state]로 내놓는다. 명령 직후에 상태를 가정하지 않는다.
 * 이어폰이 없거나 오디오 포커스를 못 얻으면 서비스가 거부하는데, 그때 화면만 바뀌어 있으면
 * 알림·화면·소리가 서로 어긋난다.
 */
object NeuroPlayer {
    private val _state = MutableStateFlow(PlayerSnapshot.IDLE)
    val state: StateFlow<PlayerSnapshot> = _state.asStateFlow()

    private var seq = 0

    /** 서비스가 발행한다. 순번은 프로세스 단위로 센다(서비스는 세션마다 새로 뜨므로). */
    internal fun publish(build: (seq: Int) -> PlayerSnapshot): PlayerSnapshot {
        seq += 1
        return build(seq).also { _state.value = it }
    }

    fun play(context: Context, preset: Preset, timerMinutes: Int?): StartResult {
        val app = context.applicationContext
        if (!AudioOutputs.hasHeadphones(app)) return StartResult.NO_HEADPHONES
        val settings = NeuroSettingsStore.of(app)
        settings.setRecent(preset.id, timerMinutes)
        val intent = NeuroPlaybackService.intent(app, NeuroPlaybackService.ACTION_PLAY)
            .putTone(preset, settings.current.soundFlavor)
            .putExtra(NeuroPlaybackService.EXTRA_TIMER_MS, timerMs(timerMinutes))
        return try {
            ContextCompat.startForegroundService(app, intent)
            StartResult.STARTED
        } catch (e: IllegalStateException) {
            Log.w(NeuroPlaybackService.LOG_TAG, "start failed", e)
            StartResult.FAILED
        }
    }

    fun resume(context: Context): StartResult {
        val app = context.applicationContext
        if (!AudioOutputs.hasHeadphones(app)) return StartResult.NO_HEADPHONES
        send(app, NeuroPlaybackService.intent(app, NeuroPlaybackService.ACTION_RESUME))
        return StartResult.STARTED
    }

    fun pause(context: Context) {
        val app = context.applicationContext
        send(app, NeuroPlaybackService.intent(app, NeuroPlaybackService.ACTION_PAUSE))
    }

    fun stop(context: Context) {
        val app = context.applicationContext
        send(app, NeuroPlaybackService.intent(app, NeuroPlaybackService.ACTION_STOP))
    }

    /** 세션 중 프리셋 변경. */
    fun setPreset(context: Context, preset: Preset) {
        val app = context.applicationContext
        val settings = NeuroSettingsStore.of(app)
        settings.setRecent(preset.id, timerMinutesOf(state.value))
        send(
            app,
            NeuroPlaybackService.intent(app, NeuroPlaybackService.ACTION_UPDATE)
                .putTone(preset, settings.current.soundFlavor),
        )
    }

    /** 세션 중 타이머 변경. 지금부터 그 시간만큼 남는다. */
    fun setTimer(context: Context, timerMinutes: Int?) {
        val app = context.applicationContext
        state.value.presetId?.let { NeuroSettingsStore.of(app).setRecent(it, timerMinutes) }
        send(
            app,
            NeuroPlaybackService.intent(app, NeuroPlaybackService.ACTION_UPDATE)
                .putExtra(NeuroPlaybackService.EXTRA_TIMER_MS, timerMs(timerMinutes)),
        )
    }

    /** 세션 중 사운드 스타일 변경. 세션이 없으면 할 일이 없다. */
    fun setFlavor(context: Context, flavor: SoundFlavor) {
        val app = context.applicationContext
        val preset = presetById(state.value.presetId) ?: return
        send(
            app,
            NeuroPlaybackService.intent(app, NeuroPlaybackService.ACTION_UPDATE).putTone(preset, flavor),
        )
    }

    /** 세션이 없으면 서비스는 명령을 버리고 곧 내려간다. */
    private fun send(app: Context, intent: android.content.Intent) {
        try {
            app.startService(intent)
        } catch (e: IllegalStateException) {
            // 세션 없이 백그라운드에서 온 명령. 멈출 대상도 없으므로 버린다.
            Log.w(NeuroPlaybackService.LOG_TAG, "command dropped: ${intent.action}", e)
        }
    }

    private fun android.content.Intent.putTone(preset: Preset, flavor: SoundFlavor) = apply {
        putExtra(NeuroPlaybackService.EXTRA_PRESET_ID, preset.id)
        putExtra(NeuroPlaybackService.EXTRA_CARRIER_HZ, CARRIER_HZ)
        putExtra(NeuroPlaybackService.EXTRA_BEAT_HZ, preset.beatHz.toDouble())
        putExtra(NeuroPlaybackService.EXTRA_FLAVOR, flavor.key)
    }
}

/** 서비스 인텐트의 타이머 값. 무제한은 음수. */
internal fun timerMs(minutes: Int?): Long = minutesToMs(minutes) ?: -1L

internal fun timerMsOrNull(ms: Long): Long? = if (ms < 0) null else ms
