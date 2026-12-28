package com.turink.toys.ui

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.text.format.Formatter
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.turink.toys.R
import com.turink.toys.Tools
import com.turink.toys.core.Fold
import com.turink.toys.core.LocalShellColors
import com.turink.toys.core.Motion
import com.turink.toys.core.PillButton
import com.turink.toys.core.ShellIcons
import com.turink.toys.core.SmallIcon
import com.turink.toys.update.InstallState
import com.turink.toys.update.UpdateCheck
import com.turink.toys.update.UpdateInfo
import com.turink.toys.update.UpdateSource
import com.turink.toys.update.Updates

/** 홈 위쪽의 새 버전 안내. 닫으면 그 버전은 홈에 다시 띄우지 않는다(설정에는 계속 보인다). */
@Composable
fun UpdateBanner(modifier: Modifier = Modifier) {
    val settings = LocalShell.current.settings
    val check by Updates.check.collectAsStateWithLifecycle()
    Fold(check.available?.takeIf { it.versionCode != settings.dismissedUpdate }, modifier) { info ->
        val c = LocalShellColors.current
        Row(
            Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 10.dp)
                .clip(RoundedCornerShape(20.dp)).background(c.ink)
                .clickable { Updates.sheetOpen.value = true }
                .padding(start = 16.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SmallIcon(AppIcons.Download, c.onInk, 22.dp)
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.update_banner), color = c.onInk, fontSize = 14.5.sp, fontWeight = FontWeight.Bold)
                Text(stringResource(R.string.update_banner_hint, info.versionName), color = c.onInk.copy(alpha = 0.75f), fontSize = 12.sp)
            }
            IconButton({ settings.updateDismissedUpdate(info.versionCode) }) {
                Icon(AppIcons.Close, stringResource(R.string.update_banner_close), tint = c.onInk.copy(alpha = 0.75f), modifier = Modifier.size(18.dp))
            }
        }
    }
}

/** 설정 > 정보 > 최신 버전 확인. 새 버전을 찾았으면 업데이트 창을 열고, 아니면 다시 확인한다. */
@Composable
fun UpdateRow() {
    val context = LocalContext.current
    val actions = LocalShell.current.actions
    val check by Updates.check.collectAsStateWithLifecycle()
    if (!Updates.supported(context)) {
        SettingRow(
            stringResource(R.string.update_check),
            subtitle = stringResource(R.string.update_debug_app),
            lead = { LeadIcon(AppIcons.Download) },
        )
        return
    }
    SettingRow(
        stringResource(R.string.update_check),
        subtitle = actions.versionName?.let { stringResource(R.string.update_current, it) },
        lead = { LeadIcon(AppIcons.Download) },
        value = when (val result = check.result) {
            is UpdateCheck.Result.Available -> stringResource(R.string.update_new, result.info.versionName)
            else -> when {
                check.checking -> stringResource(R.string.update_checking)
                result == UpdateCheck.Result.Latest -> stringResource(R.string.update_latest)
                result == UpdateCheck.Result.Failed -> stringResource(R.string.update_check_failed)
                else -> null
            }
        },
        chevron = check.available != null,
        onClick = { if (check.available != null) Updates.sheetOpen.value = true else Updates.checkNow(context) },
    )
}

/** 업데이트 창. 셸의 뿌리에 두어 홈과 설정이 함께 쓴다. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UpdateSheet() {
    val open by Updates.sheetOpen.collectAsStateWithLifecycle()
    val check by Updates.check.collectAsStateWithLifecycle()
    val info = check.available ?: return
    if (!open) return
    ModalBottomSheet(
        onDismissRequest = { Updates.sheetOpen.value = false },
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = LocalShellColors.current.surface,
        shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
    ) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(start = 22.dp, end = 22.dp, bottom = 16.dp)) {
            UpdateSummary(info)
            UpdateProgress()
        }
    }
}

@Composable
private fun UpdateSummary(info: UpdateInfo) {
    val c = LocalShellColors.current
    val language = LocalConfiguration.current.locales[0].language
    val context = LocalContext.current
    val size = Formatter.formatShortFileSize(context, info.size)
    val cellular = remember(info) { onCellular(context) }
    Text(stringResource(R.string.update_title, info.versionName), color = c.ink, fontSize = 20.sp, fontWeight = FontWeight.Bold)
    Text(
        listOfNotNull(
            LocalShell.current.actions.versionName?.let { stringResource(R.string.update_current, it) },
            size,
            stringResource(R.string.update_cellular).takeIf { cellular },
        ).joinToString(" · "),
        color = c.ink3, fontSize = 13.sp, modifier = Modifier.padding(top = 2.dp),
    )
    Text(stringResource(R.string.update_notes), color = c.ink2, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 16.dp, bottom = 4.dp))
    info.notesFor(language).forEach {
        Row(Modifier.padding(vertical = 2.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("·", color = c.ink3, fontSize = 14.5.sp)
            Text(it, color = c.ink, fontSize = 14.5.sp, lineHeight = 21.sp)
        }
    }
}

/** 지금 인터넷이 모바일 데이터인지. */
private fun onCellular(context: Context): Boolean {
    val connectivity = context.getSystemService(ConnectivityManager::class.java)
    return connectivity.getNetworkCapabilities(connectivity.activeNetwork)?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true
}

/** 업데이트 창의 아래쪽: 지금 상태의 안내와 할 수 있는 일. */
@Composable
private fun UpdateProgress() {
    val context = LocalContext.current
    val actions = LocalShell.current.actions
    val state by Updates.install.collectAsStateWithLifecycle()
    val running = Tools.all.filter { rememberToolStatus(it)?.active == true }.map { stringResource(it.name) }
    val close = { Updates.sheetOpen.value = false }

    (state as? InstallState.Confirming)?.let { confirming ->
        LaunchedEffect(confirming) { actions.openInstallPrompt(confirming.prompt) }
    }

    Column(Modifier.padding(top = 16.dp).animateContentSize(Motion.standard()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        val busy = state is InstallState.Downloading || state == InstallState.Installing || state is InstallState.Confirming
        when (val now = state) {
            is InstallState.Failed -> Notice(failureText(now.reason), error = true)
            InstallState.NeedsPermission -> Notice(withBlockerHint(stringResource(R.string.update_permission)))
            else -> if (running.isNotEmpty()) Notice(stringResource(R.string.update_running, running.joinToString(", ")))
        }
        (state as? InstallState.Downloading)?.let { DownloadBar(it.progress) }
        val c = LocalShellColors.current
        PillButton(
            when (state) {
                InstallState.Idle -> stringResource(R.string.update_start)
                is InstallState.Downloading -> stringResource(R.string.update_downloading)
                InstallState.NeedsPermission -> stringResource(R.string.update_open_permission)
                InstallState.Ready -> stringResource(R.string.update_install_now)
                InstallState.Installing -> stringResource(R.string.update_installing)
                is InstallState.Confirming -> stringResource(R.string.update_continue)
                is InstallState.Failed -> stringResource(R.string.update_retry)
            },
            bg = c.ink, fg = c.onInk,
            enabled = !busy || state is InstallState.Confirming,
            busy = state is InstallState.Downloading || state == InstallState.Installing,
        ) {
            when (val now = state) {
                InstallState.Idle, is InstallState.Failed -> Updates.proceed(context.applicationContext)
                InstallState.NeedsPermission -> actions.openInstallPermission()
                InstallState.Ready -> Updates.proceed(context.applicationContext, stopTools = true)
                is InstallState.Confirming -> actions.openInstallPrompt(now.prompt)
                is InstallState.Downloading, InstallState.Installing -> Unit
            }
        }
        when (state) {
            is InstallState.Downloading -> QuietButton(stringResource(R.string.update_cancel)) { Updates.cancelDownload() }
            is InstallState.Failed -> QuietButton(stringResource(R.string.update_from_page)) { actions.openLink(UpdateSource.RELEASE_PAGE) }
            InstallState.Installing -> Unit
            else -> QuietButton(stringResource(R.string.update_later), close)
        }
    }
}

@Composable
private fun failureText(reason: InstallState.Reason): String = when (reason) {
    InstallState.Reason.NETWORK -> stringResource(R.string.update_failed_network)
    InstallState.Reason.STORAGE -> stringResource(R.string.update_failed_storage)
    InstallState.Reason.DAMAGED -> stringResource(R.string.update_failed_damaged)
    InstallState.Reason.BLOCKED -> withBlockerHint(stringResource(R.string.update_failed_blocked))
    InstallState.Reason.SIGNATURE -> stringResource(R.string.update_failed_signature)
    InstallState.Reason.OTHER -> withBlockerHint(stringResource(R.string.update_failed_other))
}

/** 갤럭시는 「보안 위험 자동 차단」이 켜져 있으면 스토어 밖 앱의 설치를 막는다. */
@Composable
private fun withBlockerHint(text: String): String =
    if (Build.MANUFACTURER.equals("samsung", ignoreCase = true)) "$text ${stringResource(R.string.update_blocker_hint)}" else text

@Composable
private fun Notice(text: String, error: Boolean = false) {
    val c = LocalShellColors.current
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))
            .background(if (error) c.error.copy(alpha = 0.12f) else c.surface2).padding(12.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        SmallIcon(ShellIcons.Info, if (error) c.error else c.ink2, 20.dp)
        Text(text, color = if (error) c.error else c.ink2, fontSize = 13.5.sp, lineHeight = 20.sp)
    }
}

@Composable
private fun DownloadBar(progress: Float) {
    val c = LocalShellColors.current
    val shown by animateFloatAsState(progress, Motion.standard(), label = "download")
    Box(Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(c.surface2)) {
        Box(Modifier.fillMaxWidth(shown).fillMaxHeight().clip(RoundedCornerShape(3.dp)).background(c.ink))
    }
}

@Composable
private fun QuietButton(text: String, onClick: () -> Unit) {
    TextButton(onClick, Modifier.fillMaxWidth()) {
        Text(text, color = LocalShellColors.current.ink2, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
    }
}
