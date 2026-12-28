package com.turink.toys.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.core.content.IntentCompat
import java.io.File

/** 안드로이드 설치 기능에 APK를 넘기고 결과를 [Updates]에 알린다. */
object ApkInstaller {

    fun install(context: Context, apk: File) {
        val installer = context.packageManager.packageInstaller
        // 앞서 끝내지 못한 설치가 자리를 차지하지 않게 한다.
        installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(apk.length())
            setInstallReason(PackageManager.INSTALL_REASON_USER)
            // 조건이 맞으면 확인 창 없이 설치된다. 아니면 STATUS_PENDING_USER_ACTION이 온다.
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            session.openWrite("base.apk", 0, apk.length()).use { output ->
                apk.inputStream().use { it.copyTo(output) }
                session.fsync(output)
            }
            val mutable = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            val result = PendingIntent.getBroadcast(
                context, id, Intent(context, InstallResultReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or mutable,
            )
            session.commit(result.intentSender)
        }
    }
}

class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_SUCCESS) return
        Log.i("Updates", "설치 상태 $status ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
        val next = when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION ->
                IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
                    ?.let(InstallState::Confirming)
                    ?: InstallState.Failed(InstallState.Reason.OTHER)
            PackageInstaller.STATUS_FAILURE_ABORTED -> InstallState.Ready
            PackageInstaller.STATUS_FAILURE_BLOCKED -> InstallState.Failed(InstallState.Reason.BLOCKED)
            PackageInstaller.STATUS_FAILURE_STORAGE -> InstallState.Failed(InstallState.Reason.STORAGE)
            PackageInstaller.STATUS_FAILURE_CONFLICT -> InstallState.Failed(InstallState.Reason.SIGNATURE)
            PackageInstaller.STATUS_FAILURE_INVALID -> InstallState.Failed(InstallState.Reason.DAMAGED)
            else -> InstallState.Failed(InstallState.Reason.OTHER)
        }
        Updates.onInstallResult(next)
    }
}
