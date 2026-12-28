package com.turink.toys

import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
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

    /** 홈에서 안내를 닫은 새 버전(versionCode). */
    var dismissedUpdate by mutableLongStateOf(prefs.getLong(DISMISSED_UPDATE, 0))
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

    fun updateHidden(ids: Set<String>) {
        hidden = ids
        prefs.edit { putStringSet(HIDDEN, hidden) }
    }

    fun updateDismissedUpdate(versionCode: Long) {
        dismissedUpdate = versionCode
        prefs.edit { putLong(DISMISSED_UPDATE, versionCode) }
    }

    companion object {
        const val FILE = "shell"
        private const val SEP = ","
        private const val THEME = "theme"
        private const val RUNNING_FIRST = "running_first"
        private const val ORDER = "order"
        private const val HIDDEN = "hidden"
        private const val DISMISSED_UPDATE = "dismissed_update"
    }
}
