package com.turink.toys.neuroreson

import android.content.Context
import com.turink.toys.core.RunState
import com.turink.toys.core.ToolStatus
import com.turink.toys.core.fill
import com.turink.toys.neuroreson.player.PlayerSnapshot
import com.turink.toys.neuroreson.player.PlayerStatus

/** 상태 한 줄의 문구 틀. `{time}`과 `{detail}` 자리를 채운다. */
data class StatusLabels(
    val idle: String,
    val remaining: String,
    val playingUnlimited: String,
    val paused: String,
) {
    companion object {
        fun of(context: Context) = StatusLabels(
            idle = context.getString(R.string.nr_status_idle),
            remaining = context.getString(R.string.nr_status_remaining),
            playingUnlimited = context.getString(R.string.nr_status_playing_unlimited),
            paused = context.getString(R.string.nr_status_paused),
        )
    }
}

/** 재생 스냅샷을 셸이 그리는 상태로 바꾼다. 시계 값은 [nowWallMs] 시점으로 계산한다. */
fun toolStatus(s: PlayerSnapshot, nowWallMs: Long, labels: StatusLabels): ToolStatus {
    if (s.status == PlayerStatus.IDLE) return ToolStatus(RunState.IDLE, labels.idle)
    val remaining = remainingAt(s, nowWallMs)
    val progress = remainingFraction(s, nowWallMs)
    return if (s.status == PlayerStatus.PAUSED) {
        val detail = if (remaining != null) {
            labels.remaining.fill("time" to formatClock(remaining, roundUp = true))
        } else {
            formatClock(elapsedAt(s, nowWallMs), roundUp = false)
        }
        ToolStatus(RunState.PAUSED, labels.paused.fill("detail" to detail), progress)
    } else if (remaining != null) {
        ToolStatus(RunState.RUNNING, labels.remaining.fill("time" to formatClock(remaining, roundUp = true)), progress)
    } else {
        ToolStatus(
            RunState.RUNNING,
            labels.playingUnlimited.fill("time" to formatClock(elapsedAt(s, nowWallMs), roundUp = false)),
        )
    }
}
