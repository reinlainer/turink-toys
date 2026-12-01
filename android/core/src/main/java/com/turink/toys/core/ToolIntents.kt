package com.turink.toys.core

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * 도구 화면을 여는 인텐트. 알림, 바로가기, 홈 카드가 같은 모양으로 셸을 부른다.
 * 도구와 동작을 데이터 주소(turinktoys://tool/<도구>/<동작>)에 담아, 대기 인텐트가 도구·동작마다 따로 잡히게 한다.
 */
object ToolIntents {
    const val ACTION_OPEN = "com.turink.toys.action.OPEN_TOOL"
    const val SCHEME = "turinktoys"
    const val HOST = "tool"

    fun uri(toolId: String, actionId: String? = null): Uri =
        Uri.Builder().scheme(SCHEME).authority(HOST).appendPath(toolId)
            .apply { if (actionId != null) appendPath(actionId) }.build()

    fun open(context: Context, toolId: String, actionId: String? = null): Intent =
        Intent(ACTION_OPEN, uri(toolId, actionId))
            .setPackage(context.packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

    fun openPending(context: Context, toolId: String, actionId: String? = null): PendingIntent =
        PendingIntent.getActivity(
            context, 0, open(context, toolId, actionId),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

    /** 인텐트에서 (도구, 동작)을 꺼낸다. 셸이 부른 인텐트가 아니면 null. */
    fun parse(intent: Intent?): Target? = parse(intent?.action, intent?.data)

    fun parse(action: String?, data: Uri?): Target? {
        if (action != ACTION_OPEN || data == null) return null
        if (data.scheme != SCHEME || data.authority != HOST) return null
        val segments = data.pathSegments
        val tool = segments.getOrNull(0)?.takeIf { it.isNotBlank() } ?: return null
        return Target(tool, segments.getOrNull(1)?.takeIf { it.isNotBlank() })
    }

    data class Target(val toolId: String, val actionId: String?)
}
