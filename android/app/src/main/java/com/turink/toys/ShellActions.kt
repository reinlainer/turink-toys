package com.turink.toys

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.net.toUri
import com.turink.toys.core.Tool
import com.turink.toys.core.ToolIntents

/** 화면이 시스템에 부탁하는 일(설정 앱 열기, 링크 열기)과 도구 동작 실행. */
class ShellActions(private val activity: ComponentActivity, private val nav: ShellNav) {

    /** 홈 안에서 누른 동작을 실행하고 결과를 처리한다. */
    fun run(tool: Tool, actionId: String) {
        nav.onResult(tool.id, actionId, tool.perform(activity, actionId), external = false)
    }

    /** 바깥에서 온 요청. 도구 화면을 이어서 보여 준다. */
    fun runExternal(tool: Tool, actionId: String) {
        nav.onResult(tool.id, actionId, tool.perform(activity, actionId), external = true)
    }

    val versionName: String?
        get() = runCatching { activity.packageManager.getPackageInfo(activity.packageName, 0).versionName }.getOrNull()

    /** 앱별 언어 선택은 안드로이드 13부터 시스템이 맡는다. */
    val canPickLanguage: Boolean get() = Build.VERSION.SDK_INT >= 33

    fun openLanguageSettings() {
        if (!canPickLanguage) return
        start(Intent(Settings.ACTION_APP_LOCALE_SETTINGS, Uri.fromParts("package", activity.packageName, null)))
    }

    fun openNotificationSettings() {
        start(
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName),
        )
    }

    fun openInstallPermission() {
        start(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.fromParts("package", activity.packageName, null)))
    }

    /** 안드로이드의 설치 확인 창. */
    fun openInstallPrompt(prompt: Intent) {
        start(prompt)
    }

    fun openLink(url: String) {
        if (!start(Intent(Intent.ACTION_VIEW, url.toUri()))) nav.message(activity.getString(R.string.link_open_failed))
    }

    private fun start(intent: Intent): Boolean = try {
        activity.startActivity(intent)
        true
    } catch (_: ActivityNotFoundException) {
        false
    }
}

/** 앱 아이콘을 길게 누르면 나오는 바로가기를 도구 목록에서 다시 만든다. */
object Shortcuts {

    fun refresh(context: Context, tools: List<Tool>) {
        val max = ShortcutManagerCompat.getMaxShortcutCountPerActivity(context)
        val sources = tools.map { tool ->
            val name = context.getString(tool.name)
            ToolShortcutSource(tool.id, name, context.getString(R.string.shortcut_open, name), tool.quickStarts(context))
        }
        val shortcuts = ShortcutPlan.build(sources, max).map { spec ->
            val tool = tools.first { it.id == spec.toolId }
            ShortcutInfoCompat.Builder(context, spec.id)
                .setShortLabel(spec.shortLabel)
                .setLongLabel(spec.longLabel)
                .setIcon(ShortcutIcons.adaptive(context, tool))
                .setIntent(ToolIntents.open(context, spec.toolId, spec.actionId))
                .build()
        }
        try {
            ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts)
        } catch (_: IllegalStateException) {
            // 사용자가 잠겨 있는 동안 등이면 시스템이 거절한다. 다음에 앱이 시작될 때 다시 만든다.
        }
    }
}
