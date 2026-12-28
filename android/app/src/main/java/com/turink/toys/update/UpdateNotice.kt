package com.turink.toys.update

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.edit
import com.turink.toys.MainActivity
import com.turink.toys.R

/** 설치하면 앱이 꺼지므로, 끝났다는 것을 알림과 다음에 앱을 열 때의 안내로 알린다. */
object UpdateNotice {
    private const val FILE = "update"
    private const val INSTALLING = "installing"
    private const val CHANNEL = "app_update"
    private const val NOTIFICATION_ID = 9001

    private fun prefs(context: Context) = context.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    fun expect(context: Context, versionCode: Long) = prefs(context).edit(commit = true) { putLong(INSTALLING, versionCode) }

    /** 앱 안에서 시작한 업데이트가 끝났으면 새 버전 이름을 한 번만 돌려준다. */
    fun take(context: Context): String? {
        val version = finished(context) ?: return null
        prefs(context).edit { remove(INSTALLING) }
        context.getSystemService(NotificationManager::class.java).cancel(NOTIFICATION_ID)
        return version
    }

    private fun finished(context: Context): String? {
        val expected = prefs(context).getLong(INSTALLING, 0)
        val current = context.packageManager.getPackageInfo(context.packageName, 0)
        return current.versionName.takeIf { expected != 0L && current.longVersionCode >= expected }
    }

    fun notifyFinished(context: Context) {
        val version = finished(context) ?: return
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, context.getString(R.string.update_channel), NotificationManager.IMPORTANCE_DEFAULT),
        )
        val open = PendingIntent.getActivity(
            context, 0, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE,
        )
        manager.notify(
            NOTIFICATION_ID,
            NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_update_done)
                .setContentTitle(context.getString(R.string.update_done, version))
                .setContentText(context.getString(R.string.update_done_open))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build(),
        )
    }
}

/** 앱이 새 버전으로 바뀐 직후 시스템이 부른다. */
class PackageReplacedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        ApkFile.clear(context)
        UpdateNotice.notifyFinished(context)
    }
}
