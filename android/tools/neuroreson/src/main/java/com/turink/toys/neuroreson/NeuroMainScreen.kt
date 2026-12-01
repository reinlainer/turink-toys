package com.turink.toys.neuroreson

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.turink.toys.core.Fold
import com.turink.toys.core.LocalShellColors
import com.turink.toys.core.Motion
import com.turink.toys.core.ShellIcons
import com.turink.toys.core.SmallIcon
import com.turink.toys.core.ToolHost
import com.turink.toys.core.fill
import com.turink.toys.core.strokeIcon
import com.turink.toys.neuroreson.player.NeuroPlayer
import com.turink.toys.neuroreson.player.PlayerSnapshot
import com.turink.toys.neuroreson.player.PlayerStatus
import com.turink.toys.neuroreson.player.Reason
import com.turink.toys.neuroreson.player.StartResult
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** 상태 이벤트가 이보다 오래됐으면 화면에 돌아와 읽은 과거 사건이므로 안내하지 않는다. */
private const val NOTICE_FRESH_MS = 3000L

/** 파형이 한 바퀴 흐르는 시간. 비트 주파수(3~40Hz)와 무관하게 아주 느려야 깜박임으로 보이지 않는다. */
private const val WAVE_DRIFT_MS = 14_000

/**
 * 메인: 프리셋 목록과 아래에 고정한 조작부(타이머·시계·재생).
 * 재생 상태는 서비스가 정하고 이 화면은 받은 스냅샷을 그린다. 세션 중 프리셋·타이머를 바꾸면 그 자리에서 반영한다.
 */
@Composable
fun NeuroMainScreen(host: ToolHost) {
    val context = LocalContext.current
    val store = remember { NeuroSettingsStore.of(context) }
    val settings by store.settings.collectAsStateWithLifecycle()
    val snapshot by NeuroPlayer.state.collectAsStateWithLifecycle()
    val active = snapshot.status != PlayerStatus.IDLE
    val activeNow by rememberUpdatedState(active)

    var selectedId by remember {
        mutableStateOf(presetById(snapshot.presetId)?.id ?: settings.defaultPresetId)
    }
    var timerMinutes by remember {
        mutableStateOf(if (active) timerMinutesOf(snapshot) else settings.defaultTimerMinutes)
    }
    var busy by remember { mutableStateOf(false) }
    var customOpen by remember { mutableStateOf(false) }
    val selected = checkNotNull(presetById(selectedId)) { "unknown preset $selectedId" }

    // 설정의 기본값은 세션이 없을 때만 화면 선택에 반영한다. 세션 중에는 재생 중인 값을 보여준다.
    LaunchedEffect(settings.defaultPresetId) { if (!activeNow) selectedId = settings.defaultPresetId }
    LaunchedEffect(settings.defaultTimerMinutes) { if (!activeNow) timerMinutes = settings.defaultTimerMinutes }

    // 알림·헤드셋 버튼 등 바깥에서 바뀌어도 화면이 실제 세션과 같게 한다.
    LaunchedEffect(snapshot.status, snapshot.presetId, snapshot.timerTotalMs) {
        if (snapshot.status == PlayerStatus.IDLE) return@LaunchedEffect
        presetById(snapshot.presetId)?.let { selectedId = it.id }
        timerMinutes = timerMinutesOf(snapshot)
    }

    // 매초 바뀌는 시각은 조작부에서만 읽어 화면 전체가 다시 그려지지 않게 한다.
    val now = rememberNow(snapshot)

    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val resources = LocalResources.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var noticedSeq by remember { mutableStateOf(0) }

    fun notice(res: Int) {
        val message = resources.getString(res)
        scope.launch {
            snackbar.currentSnackbarData?.dismiss()
            snackbar.showSnackbar(message)
        }
    }

    LaunchedEffect(snapshot.seq) {
        if (snapshot.seq <= noticedSeq) return@LaunchedEffect
        noticedSeq = snapshot.seq
        if (!lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return@LaunchedEffect
        if (System.currentTimeMillis() - snapshot.atWallMs > NOTICE_FRESH_MS) return@LaunchedEffect
        reasonMessage(snapshot.reason)?.let(::notice)
    }

    // 알림 권한은 재생을 시작할 때 묻는다. 거절해도 재생은 하고 알림만 생략된다.
    var pendingStart by remember { mutableStateOf<(() -> Unit)?>(null) }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        pendingStart?.invoke()
        pendingStart = null
    }
    fun withNotificationPermission(block: () -> Unit) {
        val needs = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        if (needs) {
            busy = true
            pendingStart = {
                busy = false
                block()
            }
            permission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            block()
        }
    }

    fun report(result: StartResult) = when (result) {
        StartResult.STARTED -> Unit
        StartResult.NO_HEADPHONES -> notice(R.string.nr_toast_headphones_required)
        StartResult.FAILED -> notice(R.string.nr_toast_playback_error)
    }

    fun onPrimary() {
        when (snapshot.status) {
            PlayerStatus.PLAYING -> NeuroPlayer.pause(context)
            PlayerStatus.PAUSED -> withNotificationPermission { report(NeuroPlayer.resume(context)) }
            PlayerStatus.IDLE -> withNotificationPermission {
                report(NeuroPlayer.play(context, selected, timerMinutes))
            }
        }
    }

    // 홈 카드, 바로가기에서 화면 처리가 필요해 넘어온 동작.
    val launchAction = host.launchAction
    LaunchedEffect(launchAction) {
        when (launchAction) {
            NeuroResonTool.ACTION_PLAY -> if (!activeNow) {
                val choice = store.current.startChoice()
                val preset = choice.preset
                selectedId = preset.id
                timerMinutes = choice.timerMinutes
                withNotificationPermission { report(NeuroPlayer.play(context, preset, choice.timerMinutes)) }
            }
            NeuroResonTool.ACTION_RESUME -> if (snapshot.status == PlayerStatus.PAUSED) {
                withNotificationPermission { report(NeuroPlayer.resume(context)) }
            }
            else -> return@LaunchedEffect
        }
        host.consumeLaunchAction()
    }

    val shell = LocalShellColors.current
    val density = LocalDensity.current
    var dockHeight by remember { mutableStateOf(0) }

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Text(
                stringResource(R.string.nr_section_preset),
                color = shell.ink3,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(start = 20.dp, top = 2.dp, bottom = 8.dp),
            )
            Box(Modifier.weight(1f)) {
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(PRESETS, key = { it.id }) { preset ->
                        PresetCard(
                            preset,
                            selected = preset.id == selectedId,
                            onClick = {
                                selectedId = preset.id
                                if (active && preset.id != snapshot.presetId) NeuroPlayer.setPreset(context, preset)
                            },
                        )
                    }
                    item(key = "disclaimer") { Disclaimer() }
                }
                Box(
                    Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(36.dp)
                        .background(Brush.verticalGradient(listOf(shell.page.copy(alpha = 0f), shell.page))),
                )
            }
            Dock(
                snapshot = snapshot,
                now = { now.value },
                selected = selected,
                timerMinutes = timerMinutes,
                busy = busy,
                onTimer = {
                    timerMinutes = it
                    if (active) NeuroPlayer.setTimer(context, it)
                },
                onCustom = { customOpen = true },
                onPrimary = ::onPrimary,
                onStop = { NeuroPlayer.stop(context) },
                modifier = Modifier.navigationBarsPadding().onSizeChanged { dockHeight = it.height },
            )
        }
        SnackbarHost(
            snackbar,
            Modifier.align(Alignment.BottomCenter).padding(bottom = with(density) { dockHeight.toDp() + 8.dp }),
        )
    }

    if (customOpen) {
        CustomTimerDialog(
            initial = timerMinutes?.takeIf { it !in TIMER_OPTIONS },
            onDismiss = { customOpen = false },
            onConfirm = {
                customOpen = false
                timerMinutes = it
                if (active) NeuroPlayer.setTimer(context, it)
            },
        )
    }
}

private fun reasonMessage(reason: Reason?): Int? = when (reason) {
    Reason.NOISY -> R.string.nr_toast_headphones_disconnected
    Reason.FOCUS, Reason.FOCUS_TRANSIENT -> R.string.nr_toast_focus_lost
    Reason.FOCUS_DENIED -> R.string.nr_toast_focus_denied
    Reason.TIMER -> R.string.nr_toast_session_ended
    Reason.ERROR -> R.string.nr_toast_playback_error
    Reason.HEADPHONES -> R.string.nr_toast_headphones_required
    else -> null
}

/** 재생 중일 때만 표시한 시계가 바뀌는 때마다 현재 시각을 낸다. 화면이 보일 때만 돈다. */
@Composable
private fun rememberNow(snapshot: PlayerSnapshot): State<Long> {
    val now = remember { mutableLongStateOf(System.currentTimeMillis()) }
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(snapshot, owner) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                now.longValue = System.currentTimeMillis()
                delay(msToNextTick(snapshot, now.longValue) ?: break)
            }
        }
    }
    return now
}

@Composable
private fun PresetCard(preset: Preset, selected: Boolean, onClick: () -> Unit) {
    val shell = LocalShellColors.current
    val accent = NeuroResonTool.accent.of(shell.dark)
    val bg by animateColorAsState(if (selected) accent.tint else shell.surface, Motion.standard(), label = "presetBg")
    val on by animateColorAsState(if (selected) accent.onTint else shell.ink3, Motion.standard(), label = "presetOn")
    val context = LocalContext.current
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(bg)
            .border(
                BorderStroke(1.5.dp, if (selected) accent.onTint.copy(alpha = 0.4f) else Color.Transparent),
                RoundedCornerShape(18.dp),
            )
            .selectable(selected, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        RadioDot(selected, accent.onTint, shell.ink3)
        Column(Modifier.weight(1f)) {
            Text(preset.title(context), color = shell.ink, fontSize = 14.5.sp, fontWeight = FontWeight.SemiBold)
            Text(preset.description(context), color = shell.ink2, fontSize = 12.sp)
        }
        Text(preset.bandText(), color = on, fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Monospace)
    }
}

@Composable
private fun Disclaimer() {
    val shell = LocalShellColors.current
    Row(Modifier.padding(horizontal = 6.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        SmallIcon(ShellIcons.Info, shell.ink3, 16.dp)
        Text(stringResource(R.string.nr_disclaimer), color = shell.ink3, fontSize = 12.sp, lineHeight = 17.sp)
    }
}

@Composable
private fun Dock(
    snapshot: PlayerSnapshot,
    now: () -> Long,
    selected: Preset,
    timerMinutes: Int?,
    busy: Boolean,
    onTimer: (Int?) -> Unit,
    onCustom: () -> Unit,
    onPrimary: () -> Unit,
    onStop: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val shell = LocalShellColors.current
    val night = NeuroResonTool.accent.of(shell.dark).gradient
    val active = snapshot.status != PlayerStatus.IDLE
    val playing = snapshot.status == PlayerStatus.PLAYING
    val context = LocalContext.current

    // 재생 중에는 밤하늘로 물들고, 대기 중에는 셸의 면이다. 넓은 면이라 천천히 바꾼다.
    val g0 by animateColorAsState(if (active) night[0] else shell.surface, Motion.surface(), label = "dock0")
    val g1 by animateColorAsState(if (active) night[1] else shell.surface, Motion.surface(), label = "dock1")
    val g2 by animateColorAsState(if (active) night[2] else shell.surface, Motion.surface(), label = "dock2")
    val fg by animateColorAsState(if (active) NeuroColors.Starlight else shell.ink, Motion.surface(), label = "dockFg")
    val chipOff by animateColorAsState(if (active) Color.White.copy(alpha = 0.08f) else shell.surface2, Motion.surface(), label = "chipOff")
    val chipOnBg by animateColorAsState(if (active) NeuroColors.Aqua else shell.ink, Motion.surface(), label = "chipOnBg")
    val chipOnFg by animateColorAsState(if (active) NeuroColors.OnAqua else shell.onInk, Motion.surface(), label = "chipOnFg")
    val track = fg.copy(alpha = 0.12f)

    val nowMs = now()
    val remaining = remainingAt(snapshot, nowMs)
    val clockText = when {
        !active -> if (timerMinutes == null) "∞" else formatClock(timerMinutes * 60_000L, roundUp = true)
        remaining != null -> formatClock(remaining, roundUp = true)
        else -> formatClock(elapsedAt(snapshot, nowMs), roundUp = false)
    }
    val timed = if (active) snapshot.timerTotalMs != null else timerMinutes != null
    val statusRes = when {
        !active -> R.string.nr_dock_idle
        snapshot.status == PlayerStatus.PAUSED -> R.string.nr_dock_paused
        timed -> R.string.nr_dock_remaining
        else -> R.string.nr_dock_elapsed
    }
    val progress by animateFloatAsState(
        if (active) 1f - (remainingFraction(snapshot, nowMs) ?: 1f) else 0f,
        tween(1000, easing = LinearEasing),
        label = "dockProgress",
    )

    Box(
        modifier.padding(start = 10.dp, end = 10.dp, top = 8.dp, bottom = 10.dp)
            .clip(RoundedCornerShape(30.dp))
            .background(Brush.linearGradient(listOf(g0, g1, g2), Offset.Zero, Offset(900f, 1400f))),
    ) {
        if (playing) WaveBackdrop(Modifier.matchParentSize())
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 14.dp)) {
            Text(stringResource(R.string.nr_section_timer), color = fg.copy(alpha = 0.62f), fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
            Gap(6)
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                TIMER_OPTIONS.forEach { m ->
                    val on = m == timerMinutes
                    TimerChip(
                        on, chipOnBg, chipOnFg, chipOff, fg,
                        description = timerLabel(context, m),
                        onClick = { onTimer(m) },
                    ) {
                        if (m == null) SmallIcon(INFINITY, if (on) chipOnFg else fg, 20.dp)
                        else Text(m.toString(), color = if (on) chipOnFg else fg, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                val custom = timerMinutes != null && timerMinutes !in TIMER_OPTIONS
                TimerChip(
                    custom, chipOnBg, chipOnFg, chipOff, fg,
                    description = stringResource(R.string.nr_custom_title),
                    onClick = onCustom,
                    modifier = Modifier.weight(1f),
                    wide = true,
                ) {
                    Text(
                        if (custom) timerMinutes.toString() else stringResource(R.string.nr_timer_custom),
                        color = if (custom) chipOnFg else fg, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
                    )
                }
            }

            Row(Modifier.padding(top = 14.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    clockText,
                    color = fg,
                    style = TextStyle(fontSize = 50.sp, fontWeight = FontWeight.Light, letterSpacing = (-1).sp, fontFeatureSettings = "tnum"),
                )
                Column(Modifier.padding(bottom = 5.dp)) {
                    Text(
                        stringResource(statusRes),
                        color = if (playing) NeuroColors.Aqua else fg.copy(alpha = 0.8f),
                        fontSize = 12.5.sp, fontWeight = FontWeight.Bold,
                    )
                    Text(
                        "${selected.title(context)} · ${selected.bandText()}",
                        color = fg.copy(alpha = 0.8f), fontSize = 12.5.sp, maxLines = 1,
                    )
                }
            }

            Fold(if (active) selected else null) { preset ->
                Text(
                    stringResource(R.string.nr_ear_hz).fill("left" to formatHz(preset.leftHz), "right" to formatHz(preset.rightHz)),
                    color = fg.copy(alpha = 0.62f),
                    fontSize = 11.5.sp, fontFamily = FontFamily.Monospace,
                    modifier = Modifier.padding(top = 10.dp),
                )
            }

            Box(Modifier.padding(top = 10.dp).fillMaxWidth().height(4.dp).clip(CircleShape).background(track)) {
                Box(
                    Modifier.fillMaxWidth(progress.coerceIn(0f, 1f)).height(4.dp).clip(CircleShape)
                        .background(if (active) NeuroColors.Aqua else shell.ink),
                )
            }

            Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                val primaryBg by animateColorAsState(if (active) NeuroColors.Aqua else shell.ink, Motion.surface(), label = "primaryBg")
                val primaryFg by animateColorAsState(if (active) NeuroColors.OnAqua else shell.onInk, Motion.surface(), label = "primaryFg")
                val label = stringResource(if (playing) R.string.nr_pause else R.string.nr_play)
                Row(
                    Modifier.weight(1f).height(50.dp).clip(CircleShape).background(primaryBg.copy(alpha = if (busy) 0.5f else 1f))
                        .clickable(enabled = !busy, role = Role.Button, onClick = onPrimary),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    SmallIcon(if (playing) ShellIcons.Pause else ShellIcons.Play, primaryFg)
                    Gap(8)
                    Text(label, color = primaryFg, fontSize = 15.5.sp, fontWeight = FontWeight.Bold)
                }
                val stopLabel = stringResource(R.string.nr_stop)
                Box(
                    Modifier.size(50.dp).clip(CircleShape).background(if (active) fg.copy(alpha = 0.1f) else fg.copy(alpha = 0.05f))
                        .clickable(enabled = active, role = Role.Button, onClick = onStop)
                        .semantics { contentDescription = stopLabel },
                    contentAlignment = Alignment.Center,
                ) {
                    SmallIcon(ShellIcons.Stop, if (active) fg else fg.copy(alpha = 0.4f))
                }
            }
        }
    }
}

@Composable
private fun Gap(dp: Int) = Spacer(Modifier.size(dp.dp))

private val INFINITY = strokeIcon("infinity", "M6.5 8.5c-2.5 0-4 1.6-4 3.5s1.5 3.5 4 3.5c4 0 7-7 11-7 2.5 0 4 1.6 4 3.5s-1.5 3.5-4 3.5c-4 0-7-7-11-7z", 2f)

@Composable
private fun TimerChip(
    selected: Boolean,
    onBg: Color,
    onFg: Color,
    offBg: Color,
    offFg: Color,
    description: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    wide: Boolean = false,
    content: @Composable () -> Unit,
) {
    Box(
        modifier.height(40.dp).then(if (wide) Modifier else Modifier.size(width = 40.dp, height = 40.dp))
            .clip(RoundedCornerShape(12.dp)).background(if (selected) onBg else offBg)
            .selectable(selected, role = Role.RadioButton, onClick = onClick)
            .semantics { contentDescription = description }
            .padding(horizontal = 6.dp),
        contentAlignment = Alignment.Center,
    ) { content() }
}

/**
 * 조작부 뒤로 아주 느리게 흐르는 파형. 한 바퀴에 [WAVE_DRIFT_MS]가 걸려 깜박임으로 보일 수 없다.
 * 모양이 한 폭마다 이어지도록 두 폭을 그리고 한 폭만큼 밀었다가 되돌린다.
 */
@Composable
private fun WaveBackdrop(modifier: Modifier = Modifier) {
    val drift by rememberInfiniteTransition(label = "wave")
        .animateFloat(0f, 1f, infiniteRepeatable(tween(WAVE_DRIFT_MS, easing = LinearEasing), RepeatMode.Restart), label = "waveDrift")
    Box(
        modifier.fillMaxSize().drawBehind {
            val w = size.width
            val h = 70.dp.toPx()
            val top = 52.dp.toPx()
            val path = wavePath(w, h)
            translate(left = -drift * w, top = top) {
                drawPath(path, NeuroColors.Aqua.copy(alpha = 0.22f), style = Stroke(2.dp.toPx(), cap = StrokeCap.Round))
            }
        },
    )
}

/** 폭 [w]를 한 주기로 하는 부드러운 파형을 두 폭 이어 붙인 경로. */
private fun wavePath(w: Float, h: Float): Path {
    val ys = floatArrayOf(0.5f, 0.14f, 0.86f, 0.29f, 0.69f, 0.4f, 0.74f, 0.5f)
    return Path().apply {
        moveTo(0f, h * ys[0])
        for (tile in 0 until 2) {
            val o = tile * w
            for (i in 1 until ys.size) {
                val x0 = o + w * (i - 1) / (ys.size - 1)
                val x1 = o + w * i / (ys.size - 1)
                val mid = (x0 + x1) / 2
                cubicTo(mid, h * ys[i - 1], mid, h * ys[i], x1, h * ys[i])
            }
        }
    }
}

@Composable
private fun CustomTimerDialog(initial: Int?, onDismiss: () -> Unit, onConfirm: (Int) -> Unit) {
    var text by remember { mutableStateOf(initial?.toString().orEmpty()) }
    val value = text.toIntOrNull()
    val valid = value != null && isValidTimerMinutes(value)
    // 열자마자 숫자를 입력할 수 있게 입력 칸에 바로 초점을 준다.
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.nr_custom_title)) },
        text = {
            OutlinedTextField(
                modifier = Modifier.imePadding().focusRequester(focus),
                value = text,
                onValueChange = { text = it.filter(Char::isDigit).take(4) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { if (valid) onConfirm(value) }),
                placeholder = { Text(stringResource(R.string.nr_custom_hint)) },
                suffix = { Text(stringResource(R.string.nr_timer_unit)) },
            )
        },
        confirmButton = { TextButton(onClick = { onConfirm(value!!) }, enabled = valid) { Text(stringResource(R.string.nr_confirm)) } },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.nr_cancel)) } },
    )
}
