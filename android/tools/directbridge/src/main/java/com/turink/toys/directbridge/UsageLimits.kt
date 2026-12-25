package com.turink.toys.directbridge

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import java.time.LocalDate
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** 기기 하나에 정한 하루 한도. */
sealed interface DeviceLimit {
    /** 기본 한도를 따른다. */
    data object Default : DeviceLimit
    data object None : DeviceLimit
    data class Bytes(val bytes: Long) : DeviceLimit
}

/**
 * 하루 한도의 규칙. 모바일 데이터로 나간 양만 한도에 센다.
 * @param default 한도를 따로 정하지 않은 기기의 한도. null이면 한도 없음.
 * @param lifted 「오늘만 해제」를 누른 날. 그날이 지나면 저절로 효력이 없다.
 */
data class LimitRules(
    val default: Long? = null,
    val devices: Map<String, DeviceLimit> = emptyMap(),
    val lifted: Map<String, LocalDate> = emptyMap(),
) {
    fun settingOf(device: String): DeviceLimit = devices[device] ?: DeviceLimit.Default

    fun limitOf(device: String): Long? = when (val s = settingOf(device)) {
        DeviceLimit.Default -> default
        DeviceLimit.None -> null
        is DeviceLimit.Bytes -> s.bytes
    }

    fun isLifted(device: String, today: LocalDate): Boolean = limitOf(device) != null && lifted[device] == today

    fun isReached(device: String, today: UsageToday): Boolean =
        limitOf(device)?.let { today.of(device).cellular >= it } == true

    fun isBlocked(device: String, today: UsageToday): Boolean =
        isReached(device, today) && !isLifted(device, today.date)
}

/** 하루 한도의 저장. 화면, 알림, 공유 서비스가 같은 값을 본다. */
class UsageLimits private constructor(context: Context) {
    private val prefs = context.getSharedPreferences("limits", Context.MODE_PRIVATE)
    private val _rules = MutableStateFlow(load())
    val rules: StateFlow<LimitRules> = _rules

    fun setDefault(bytes: Long?) = change { if (bytes == null) remove(DEFAULT) else putLong(DEFAULT, bytes) }

    /** 한도를 새로 정하면 바로 적용되도록 오늘의 해제도 거둔다. */
    fun setDevice(key: String, limit: DeviceLimit) = change {
        when (limit) {
            DeviceLimit.Default -> remove(LIMIT + key)
            DeviceLimit.None -> putLong(LIMIT + key, NO_LIMIT)
            is DeviceLimit.Bytes -> putLong(LIMIT + key, limit.bytes)
        }
        remove(LIFTED + key)
    }

    fun lift(key: String, today: LocalDate) = change { putString(LIFTED + key, today.toString()) }

    fun unlift(key: String) = change { remove(LIFTED + key) }

    @Synchronized
    private fun change(edit: SharedPreferences.Editor.() -> Unit) {
        prefs.edit(action = edit)
        _rules.value = load()
    }

    private fun load(): LimitRules {
        val all = prefs.all
        return LimitRules(
            default = all[DEFAULT] as Long?,
            devices = all.filterKeys { it.startsWith(LIMIT) }.entries.associate { (k, v) ->
                k.removePrefix(LIMIT) to if (v == NO_LIMIT) DeviceLimit.None else DeviceLimit.Bytes(v as Long)
            },
            lifted = all.filterKeys { it.startsWith(LIFTED) }.entries.associate { (k, v) ->
                k.removePrefix(LIFTED) to LocalDate.parse(v as String)
            },
        )
    }

    companion object {
        private const val DEFAULT = "default"
        private const val LIMIT = "limit/"
        private const val LIFTED = "lifted/"
        private const val NO_LIMIT = -1L

        @Volatile private var instance: UsageLimits? = null

        fun get(context: Context): UsageLimits =
            instance ?: synchronized(this) { instance ?: UsageLimits(context.applicationContext).also { instance = it } }
    }
}
