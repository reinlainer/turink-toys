package com.turink.toys

import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import com.turink.toys.core.ThemeMode

/** 셸 자체의 설정(SharedPreferences "shell"). 값은 Compose 상태라 바꾸면 화면에 바로 반영된다. */
class ShellSettings(private val prefs: SharedPreferences) {

    var themeMode by mutableStateOf(ThemeMode.from(prefs.getString(THEME, null)))
        private set

    var runningFirst by mutableStateOf(prefs.getBoolean(RUNNING_FIRST, true))
        private set

    /** 사용자가 정한 도구 순서(도구 ID). 저장된 적 없는 도구는 [HomeLayout.ordered]가 뒤에 붙인다. */
    var order by mutableStateOf(prefs.getString(ORDER, "").orEmpty().split(SEP).filter { it.isNotBlank() })
        private set

    var hidden by mutableStateOf(prefs.getStringSet(HIDDEN, emptySet()).orEmpty().toSet())
        private set

    fun updateTheme(mode: ThemeMode) {
        themeMode = mode
        prefs.edit { putString(THEME, mode.key) }
    }

    fun updateRunningFirst(value: Boolean) {
        runningFirst = value
        prefs.edit { putBoolean(RUNNING_FIRST, value) }
    }

    fun updateOrder(ids: List<String>) {
        order = ids
        prefs.edit { putString(ORDER, ids.joinToString(SEP)) }
    }

    fun updateHidden(id: String, hide: Boolean) {
        hidden = if (hide) hidden + id else hidden - id
        prefs.edit { putStringSet(HIDDEN, hidden) }
    }

    companion object {
        const val FILE = "shell"
        private const val SEP = ","
        private const val THEME = "theme"
        private const val RUNNING_FIRST = "running_first"
        private const val ORDER = "order"
        private const val HIDDEN = "hidden"
    }
}
