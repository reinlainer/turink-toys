package com.turink.toys.update

import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.SystemClock
import android.util.Log
import com.turink.toys.Tools
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException

/** 앱 업데이트의 상태. 화면을 다시 만들어도(회전, 폴드) 이어지도록 프로세스에 하나만 둔다. */
object Updates {
    private const val TAG = "Updates"

    /** 화면을 접고 펴거나 설정에 다녀올 때마다 다시 묻지 않는 간격. 직접 누른 확인에는 적용하지 않는다. */
    private const val AUTO_GAP_MS = 60_000L

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var checkedAt: Long? = null

    private val _check = MutableStateFlow(UpdateCheck())
    val check: StateFlow<UpdateCheck> = _check.asStateFlow()

    /** 업데이트 창이 열려 있는지. */
    val sheetOpen = MutableStateFlow(false)

    /** 개발용 앱은 서명이 달라 출시용 APK로 업데이트할 수 없다. */
    fun supported(context: Context): Boolean = context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0

    /** 앱 화면이 앞에 나올 때 부른다. */
    fun checkOnOpen(context: Context) {
        val last = checkedAt
        if (last != null && SystemClock.elapsedRealtime() - last < AUTO_GAP_MS) return
        checkNow(context)
    }

    fun checkNow(context: Context) {
        if (!supported(context) || _check.value.checking) return
        val current = context.packageManager.getPackageInfo(context.packageName, 0).longVersionCode
        _check.value = _check.value.copy(checking = true)
        scope.launch {
            _check.value = try {
                val info = withContext(Dispatchers.IO) { UpdateSource.fetchInfo() }
                checkedAt = SystemClock.elapsedRealtime()
                val newer = info.isUpdateFor(current, Build.VERSION.SDK_INT)
                UpdateCheck(result = if (newer) UpdateCheck.Result.Available(info) else UpdateCheck.Result.Latest)
            } catch (e: IOException) {
                Log.w(TAG, "새 버전 확인 실패", e)
                _check.value.failed()
            } catch (e: IllegalArgumentException) {
                Log.w(TAG, "버전 정보가 잘못됨", e)
                _check.value.failed()
            }
        }
    }

    // ───────── 내려받기와 설치

    private var job: Job? = null

    private val _install = MutableStateFlow<InstallState>(InstallState.Idle)
    val install: StateFlow<InstallState> = _install.asStateFlow()

    /**
     * 받기, 확인, 설치를 이어서 한다. 권한이 없거나 실행 중인 도구가 있으면 그 상태에서 멈추고, 다시 부르면 이어 간다.
     * @param stopTools 실행 중인 도구가 멈춰도 된다고 사용자가 정했다.
     */
    fun proceed(context: Context, stopTools: Boolean = false) {
        val info = _check.value.available ?: return
        if (job?.isActive == true) return
        job = scope.launch {
            val apk = ApkFile(context, info)
            _install.value = try {
                if (!apk.downloaded) {
                    _install.value = InstallState.Downloading(0f)
                    withContext(Dispatchers.IO) {
                        apk.download { progress ->
                            ensureActive()
                            _install.value = InstallState.Downloading(progress)
                        }
                    }
                }
                withContext(Dispatchers.IO) { apk.verify() }
                when {
                    !context.packageManager.canRequestPackageInstalls() -> InstallState.NeedsPermission
                    !stopTools && Tools.all.any { it.status(context).first().active } -> InstallState.Ready
                    else -> {
                        _install.value = InstallState.Installing
                        UpdateNotice.expect(context, info.versionCode)
                        withContext(Dispatchers.IO) { ApkInstaller.install(context, apk.file) }
                        return@launch
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: UpdateException) {
                Log.w(TAG, "업데이트 실패", e)
                if (e.reason != InstallState.Reason.STORAGE) ApkFile.clear(context)
                InstallState.Failed(e.reason)
            } catch (e: IOException) {
                Log.w(TAG, "업데이트 실패", e)
                InstallState.Failed(InstallState.Reason.NETWORK)
            } catch (e: SecurityException) {
                Log.w(TAG, "설치가 허용되지 않음", e)
                InstallState.Failed(InstallState.Reason.BLOCKED)
            }
        }
    }

    fun cancelDownload() {
        if (_install.value !is InstallState.Downloading) return
        job?.cancel()
        _install.value = InstallState.Idle
    }

    /** 출처 허용 설정에서 돌아왔을 때 허용되어 있으면 이어 간다. */
    fun resumeAfterPermission(context: Context) {
        if (_install.value == InstallState.NeedsPermission && context.packageManager.canRequestPackageInstalls()) proceed(context)
    }

    fun onInstallResult(state: InstallState) {
        _install.value = state
        // 확인 창과 실패 이유는 업데이트 창이 보여 준다.
        sheetOpen.value = true
    }
}
