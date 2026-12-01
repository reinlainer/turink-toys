package com.turink.toys.core

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationChannelGroup
import android.app.NotificationManager
import android.content.Context
import androidx.annotation.StringRes
import androidx.compose.ui.graphics.toArgb
import androidx.core.app.NotificationCompat

/**
 * 도구마다 따로 띄우는 알림의 공통 틀. 알림 머리는 앱 이름(Turink Toys)이고 부제에 도구 이름이 붙는다.
 * 채널은 도구 이름의 묶음에 넣어, 시스템 알림 설정에서도 도구별로 보이게 한다.
 */
object ToolNotifications {

    /** 채널을 만들거나 고친다. 같은 ID로 다시 불러도 된다. 만든 채널 ID를 돌려준다. */
    fun ensureChannel(
        context: Context,
        tool: Tool,
        channelId: String,
        @StringRes name: Int,
        importance: Int = NotificationManager.IMPORTANCE_LOW,
        configure: NotificationChannel.() -> Unit = {},
    ): String {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannelGroup(NotificationChannelGroup(tool.id, context.getString(tool.name)))
        nm.createNotificationChannel(
            NotificationChannel(channelId, context.getString(name), importance).apply {
                group = tool.id
                configure()
            },
        )
        return channelId
    }

    /** 작은 아이콘, 강조색, 부제(도구 이름), 누르면 도구 화면 열기를 채운 빌더. */
    fun builder(context: Context, tool: Tool, channelId: String): NotificationCompat.Builder =
        NotificationCompat.Builder(context, channelId)
            .setSmallIcon(tool.icon)
            .setColor(tool.accent.light.solid.toArgb())
            .setSubText(context.getString(tool.name))
            .setContentIntent(ToolIntents.openPending(context, tool.id))

    /**
     * [builder]와 같은 틀의 플랫폼 빌더. 미디어 알림(`Notification.MediaStyle`)처럼
     * 플랫폼 스타일이 필요할 때 쓴다.
     */
    fun platformBuilder(context: Context, tool: Tool, channelId: String): Notification.Builder =
        Notification.Builder(context, channelId)
            .setSmallIcon(tool.icon)
            .setColor(tool.accent.light.solid.toArgb())
            .setSubText(context.getString(tool.name))
            .setContentIntent(ToolIntents.openPending(context, tool.id))
}
