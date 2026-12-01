package com.turink.toys.neuroreson

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import com.turink.toys.neuroreson.player.SoundFlavor
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** 가장 최근에 재생한 프리셋과 타이머. 바로 시작 항목과 바로가기의 재생이 쓴다. */
data class RecentSession(val presetId: String, val timerMinutes: Int?) {
    /** 저장하고 읽을 때 검사한 ID라 늘 있다. */
    val preset: Preset get() = checkNotNull(presetById(presetId)) { "unknown preset $presetId" }
}

data class NeuroSettings(
    val soundFlavor: SoundFlavor = SoundFlavor.BALANCED,
    val defaultPresetId: String = DEFAULT_PRESET_ID,
    /** null은 무제한. */
    val defaultTimerMinutes: Int? = DEFAULT_TIMER_MINUTES,
    val recent: RecentSession? = null,
) {
    /** 처음 재생할 프리셋과 타이머. 최근 기록이 있으면 그것을, 없으면 기본 설정을 쓴다. */
    fun startChoice(): RecentSession = recent ?: RecentSession(defaultPresetId, defaultTimerMinutes)

    companion object {
        /**
         * 저장된 값을 읽는다. 키가 없거나 값이 잘못되면 그 항목만 기본값으로 둔다.
         * 무제한 타이머는 [UNLIMITED]로 저장한다.
         */
        fun parse(values: Map<String, *>): NeuroSettings {
            val base = NeuroSettings()
            val defaultTimer = when (val v = values[KEY_DEFAULT_TIMER]) {
                null -> base.defaultTimerMinutes
                is Int -> when {
                    v == UNLIMITED -> null
                    v in TIMER_OPTIONS -> v
                    else -> base.defaultTimerMinutes
                }
                else -> base.defaultTimerMinutes
            }
            val recentPreset = (values[KEY_RECENT_PRESET] as? String)?.takeIf { presetById(it) != null }
            val recentTimer = (values[KEY_RECENT_TIMER] as? Int)?.let {
                when {
                    it == UNLIMITED -> Optional(null)
                    isValidTimerMinutes(it) -> Optional(it)
                    else -> null
                }
            }
            return NeuroSettings(
                soundFlavor = SoundFlavor.fromKey(values[KEY_FLAVOR] as? String) ?: base.soundFlavor,
                defaultPresetId = (values[KEY_DEFAULT_PRESET] as? String)?.takeIf { presetById(it) != null }
                    ?: base.defaultPresetId,
                defaultTimerMinutes = defaultTimer,
                recent = if (recentPreset != null && recentTimer != null) {
                    RecentSession(recentPreset, recentTimer.value)
                } else {
                    null
                },
            )
        }

        private class Optional(val value: Int?)

        const val UNLIMITED = -1
        const val KEY_FLAVOR = "soundFlavor"
        const val KEY_DEFAULT_PRESET = "defaultPresetId"
        const val KEY_DEFAULT_TIMER = "defaultTimerMinutes"
        const val KEY_RECENT_PRESET = "recentPresetId"
        const val KEY_RECENT_TIMER = "recentTimerMinutes"
    }
}

/** SharedPreferences("neuroreson")에 저장하는 도구 설정. 화면과 서비스 바깥(홈 카드, 바로가기)이 같은 값을 읽는다. */
class NeuroSettingsStore private constructor(private val prefs: SharedPreferences) {
    private val _settings = MutableStateFlow(NeuroSettings.parse(prefs.all))
    val settings: StateFlow<NeuroSettings> = _settings.asStateFlow()

    val current: NeuroSettings get() = _settings.value

    fun setSoundFlavor(flavor: SoundFlavor) = update {
        putString(NeuroSettings.KEY_FLAVOR, flavor.key)
    }

    fun setDefaultPreset(id: String) = update {
        require(presetById(id) != null) { "unknown preset: $id" }
        putString(NeuroSettings.KEY_DEFAULT_PRESET, id)
    }

    fun setDefaultTimer(minutes: Int?) = update {
        require(minutes in TIMER_OPTIONS) { "default timer not allowed: $minutes" }
        putInt(NeuroSettings.KEY_DEFAULT_TIMER, minutes ?: NeuroSettings.UNLIMITED)
    }

    fun setRecent(presetId: String, timerMinutes: Int?) {
        if (current.recent == RecentSession(presetId, timerMinutes)) return
        require(presetById(presetId) != null) { "unknown preset: $presetId" }
        require(timerMinutes == null || isValidTimerMinutes(timerMinutes)) { "invalid timer: $timerMinutes" }
        update {
            putString(NeuroSettings.KEY_RECENT_PRESET, presetId)
            putInt(NeuroSettings.KEY_RECENT_TIMER, timerMinutes ?: NeuroSettings.UNLIMITED)
        }
    }

    private fun update(edit: SharedPreferences.Editor.() -> Unit) {
        prefs.edit(action = edit)
        _settings.value = NeuroSettings.parse(prefs.all)
    }

    companion object {
        private const val PREFS = "neuroreson"

        @Volatile
        private var instance: NeuroSettingsStore? = null

        fun of(context: Context): NeuroSettingsStore = instance ?: synchronized(this) {
            instance ?: NeuroSettingsStore(
                context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE),
            ).also { instance = it }
        }
    }
}
