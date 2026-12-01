package com.turink.toys.neuroreson

import com.turink.toys.core.RunState
import com.turink.toys.neuroreson.player.PlayerSnapshot
import com.turink.toys.neuroreson.player.PlayerStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class NeuroStatusTest {
    private val labels = StatusLabels(
        idle = "대기",
        remaining = "{time} 남음",
        playingUnlimited = "재생 중 · {time}",
        paused = "일시정지 · {detail}",
    )

    private fun snap(status: PlayerStatus, total: Long?, remaining: Long?, elapsed: Long) =
        PlayerSnapshot(status, "binaural-theta-6", total, remaining, elapsed, 0L, null, 1)

    @Test
    fun idle() {
        val s = toolStatus(PlayerSnapshot.IDLE, 0, labels)
        assertEquals(RunState.IDLE, s.state)
        assertEquals("대기", s.line)
        assertNull(s.progress)
    }

    @Test
    fun playingTimedShowsRemainingAndProgress() {
        val s = toolStatus(snap(PlayerStatus.PLAYING, 1_800_000, 1_800_000, 0), 360_000, labels)
        assertEquals(RunState.RUNNING, s.state)
        assertEquals("24:00 남음", s.line)
        assertEquals(0.8f, s.progress!!, 1e-6f)
    }

    @Test
    fun playingUnlimitedShowsElapsedWithoutProgress() {
        val s = toolStatus(snap(PlayerStatus.PLAYING, null, null, 61_000), 0, labels)
        assertEquals(RunState.RUNNING, s.state)
        assertEquals("재생 중 · 1:01", s.line)
        assertNull(s.progress)
    }

    @Test
    fun pausedKeepsTheClockStill() {
        val timed = toolStatus(snap(PlayerStatus.PAUSED, 600_000, 300_000, 300_000), 99_000_000, labels)
        assertEquals(RunState.PAUSED, timed.state)
        assertEquals("일시정지 · 5:00 남음", timed.line)
        assertNotNull(timed.progress)
        val open = toolStatus(snap(PlayerStatus.PAUSED, null, null, 125_000), 99_000_000, labels)
        assertEquals("일시정지 · 2:05", open.line)
        assertNull(open.progress)
    }

    @Test
    fun activeStatesCountAsActive() {
        assertEquals(true, toolStatus(snap(PlayerStatus.PAUSED, null, null, 0), 0, labels).active)
        assertEquals(false, toolStatus(PlayerSnapshot.IDLE, 0, labels).active)
    }
}
