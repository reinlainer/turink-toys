package com.turink.toys.neuroreson

import com.turink.toys.neuroreson.player.PlayerSnapshot
import com.turink.toys.neuroreson.player.PlayerStatus
import java.util.Locale
import kotlin.math.roundToInt

/**
 * m:ss 표기(1시간 이상은 h:mm:ss).
 * 남은 시간은 올림([roundUp])해야 0:00이 끝나는 순간에만 나온다.
 */
fun formatClock(ms: Long, roundUp: Boolean): String {
    val clamped = ms.coerceAtLeast(0L)
    val total = if (roundUp) (clamped + 999L) / 1000L else clamped / 1000L
    val h = total / 3600L
    val m = (total % 3600L) / 60L
    val s = total % 60L
    return if (h > 0) String.format(Locale.US, "%d:%02d:%02d", h, m, s)
    else String.format(Locale.US, "%d:%02d", m, s)
}

/** 스냅샷을 [nowWallMs] 시점으로 옮긴 남은 시간. 무제한이면 null. */
fun remainingAt(s: PlayerSnapshot, nowWallMs: Long): Long? {
    val remaining = s.remainingMs ?: return null
    if (s.status != PlayerStatus.PLAYING) return remaining
    return (remaining - (nowWallMs - s.atWallMs)).coerceAtLeast(0L)
}

fun elapsedAt(s: PlayerSnapshot, nowWallMs: Long): Long {
    if (s.status != PlayerStatus.PLAYING) return s.elapsedMs
    return s.elapsedMs + (nowWallMs - s.atWallMs).coerceAtLeast(0L)
}

/** 남은 비율(1에서 0으로 줄어든다). 타이머가 없으면 null. */
fun remainingFraction(s: PlayerSnapshot, nowWallMs: Long): Float? {
    val total = s.timerTotalMs ?: return null
    val remaining = remainingAt(s, nowWallMs) ?: return null
    if (total <= 0L) return 0f
    return (remaining.toFloat() / total).coerceIn(0f, 1f)
}

/**
 * 표시한 시계가 다음 값으로 바뀌는 때까지의 밀리초. 남은 시간은 올림, 경과는 내림으로 센다.
 * 재생 중이 아니면 시계가 멈추므로 null.
 */
fun msToNextTick(s: PlayerSnapshot, nowWallMs: Long): Long? {
    if (s.status != PlayerStatus.PLAYING) return null
    val remaining = remainingAt(s, nowWallMs)
    val intoSecond = if (remaining != null) {
        if (remaining <= 0L) return null
        val r = remaining % 1000L
        if (r == 0L) 1000L else r
    } else {
        1000L - elapsedAt(s, nowWallMs) % 1000L
    }
    return intoSecond + TICK_MARGIN_MS
}

/** 세션의 타이머를 분 단위로. 무제한이면 null. */
fun timerMinutesOf(s: PlayerSnapshot): Int? = s.timerTotalMs?.let { (it / 60_000.0).roundToInt() }

private const val TICK_MARGIN_MS = 5L
