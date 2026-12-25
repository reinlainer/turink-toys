package com.turink.toys.directbridge

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import com.turink.toys.core.ToolNotifications
import com.turink.toys.core.fill
import java.time.LocalDate

/** 하루 한도를 넘어 막은 기기마다 알림을 하나씩 띄운다. 풀리거나 공유를 끝내면 내린다. */
class LimitNotifications(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)
    /** 알림을 띄운 기기와 그때의 한도. 막힌 채 한도를 바꾸면 알림의 값도 고친다. */
    private val shown = HashMap<String, Long>()

    /**
     * @param blocked 지금 연결된 기기 가운데 막힌 기기
     */
    fun update(blocked: Set<String>, today: UsageToday, rules: LimitRules, nameOf: (String) -> String) {
        // 떠난 기기도 아직 막힌 상태면 알림을 둔다. 다시 연결하려고 끊었다 붙는 동안 거듭 울리지 않게 한다.
        shown.keys.filter { it !in blocked && !rules.isBlocked(it, today) }.forEach(::cancel)
        blocked.forEach { key ->
            val limit = rules.limitOf(key) ?: return@forEach
            if (shown.put(key, limit) != limit) post(key, nameOf(key), limit, today.date)
        }
    }

    /** 모두 내린다. 앱이 강제로 끝나 [shown]에 없는 알림도 찾아 내린다. */
    fun clear() {
        manager.activeNotifications.filter { it.notification.channelId == CHANNEL_ID }.forEach { manager.cancel(it.tag, it.id) }
        shown.clear()
    }

    private fun cancel(key: String) {
        shown -= key
        cancel(context, key)
    }

    private fun post(key: String, name: String, limit: Long, today: LocalDate) {
        ToolNotifications.ensureChannel(
            context, DirectBridgeTool, CHANNEL_ID, R.string.db_limit_noti_channel, NotificationManager.IMPORTANCE_DEFAULT,
        )
        val lift = PendingIntent.getService(
            context, 3,
            Intent(context, BridgeService::class.java).setAction(BridgeService.ACTION_LIFT).setIdentifier(key)
                .putExtra(BridgeService.EXTRA_DEVICE, key).putExtra(BridgeService.EXTRA_DATE, today.toString()),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val text = context.getString(R.string.db_limit_noti_body).fill("limit" to SizeText.exact(limit))
        manager.notify(
            key, ID,
            ToolNotifications.builder(context, DirectBridgeTool, CHANNEL_ID)
                .setContentTitle(context.getString(R.string.db_limit_noti_title).fill("name" to name))
                .setContentText(text)
                .setStyle(NotificationCompat.BigTextStyle().bigText(text))
                .addAction(0, context.getString(R.string.db_limit_lift), lift)
                .build(),
        )
    }

    companion object {
        private const val CHANNEL_ID = "directbridge.limit"
        private const val ID = 2

        fun cancel(context: Context, key: String) =
            context.getSystemService(NotificationManager::class.java).cancel(key, ID)
    }
}
