package com.turink.toys.neuroreson

import com.turink.toys.neuroreson.player.PlayerSnapshot
import com.turink.toys.neuroreson.player.PlayerStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ClockTest {
    private fun snap(
        status: PlayerStatus = PlayerStatus.PLAYING,
        total: Long? = 60_000L,
        remaining: Long? = 60_000L,
        elapsed: Long = 0L,
        at: Long = 1_000_000L,
    ) = PlayerSnapshot(status, "binaural-theta-6", total, remaining, elapsed, at, null, 1)

    @Test
    fun formatClockRoundsRemainingUpAndElapsedDown() {
        assertEquals("0:00", formatClock(0, roundUp = true))
        assertEquals("0:01", formatClock(1, roundUp = true))
        assertEquals("0:00", formatClock(999, roundUp = false))
        assertEquals("0:01", formatClock(1000, roundUp = false))
        assertEquals("1:00", formatClock(59_001, roundUp = true))
        assertEquals("0:59", formatClock(59_999, roundUp = false))
        assertEquals("0:00", formatClock(-5, roundUp = true))
    }

    @Test
    fun formatClockSwitchesToHours() {
        assertEquals("59:59", formatClock(3_599_000, roundUp = false))
        assertEquals("1:00:00", formatClock(3_600_000, roundUp = false))
        assertEquals("24:00:00", formatClock(86_400_000, roundUp = true))
        assertEquals("1:01:05", formatClock(3_665_000, roundUp = false))
    }

    @Test
    fun remainingAndElapsedAdvanceOnlyWhilePlaying() {
        val playing = snap(remaining = 60_000, elapsed = 5_000)
        assertEquals(50_000L, remainingAt(playing, playing.atWallMs + 10_000))
        assertEquals(15_000L, elapsedAt(playing, playing.atWallMs + 10_000))
        assertEquals(0L, remainingAt(playing, playing.atWallMs + 99_000))

        val paused = snap(status = PlayerStatus.PAUSED, remaining = 60_000, elapsed = 5_000)
        assertEquals(60_000L, remainingAt(paused, paused.atWallMs + 10_000))
        assertEquals(5_000L, elapsedAt(paused, paused.atWallMs + 10_000))
    }

    @Test
    fun unlimitedHasNoRemaining() {
        val s = snap(total = null, remaining = null, elapsed = 2_000)
        assertNull(remainingAt(s, s.atWallMs + 1_000))
        assertNull(remainingFraction(s, s.atWallMs + 1_000))
        assertEquals(3_000L, elapsedAt(s, s.atWallMs + 1_000))
    }

    @Test
    fun fractionShrinksFromOneToZero() {
        val s = snap(total = 100_000, remaining = 100_000)
        assertEquals(1f, remainingFraction(s, s.atWallMs)!!, 1e-6f)
        assertEquals(0.25f, remainingFraction(s, s.atWallMs + 75_000)!!, 1e-6f)
        assertEquals(0f, remainingFraction(s, s.atWallMs + 500_000)!!, 1e-6f)
        assertEquals(0f, remainingFraction(snap(total = 0, remaining = 0), 0)!!, 0f)
    }

    @Test
    fun nextTickFollowsTheDisplayedSecond() {
        val timed = snap(remaining = 10_250)
        assertEquals(250L + 5, msToNextTick(timed, timed.atWallMs))
        val onBoundary = snap(remaining = 10_000)
        assertEquals(1_000L + 5, msToNextTick(onBoundary, onBoundary.atWallMs))
        val unlimited = snap(total = null, remaining = null, elapsed = 1_300)
        assertEquals(700L + 5, msToNextTick(unlimited, unlimited.atWallMs))
    }

    @Test
    fun noTickWhenStoppedClockOrFinished() {
        assertNull(msToNextTick(snap(status = PlayerStatus.PAUSED), 0))
        assertNull(msToNextTick(PlayerSnapshot.IDLE, 0))
        val s = snap(remaining = 500)
        assertNull(msToNextTick(s, s.atWallMs + 600))
    }

    @Test
    fun timerMinutesRoundTrip() {
        assertEquals(45, timerMinutesOf(snap(total = 45 * 60_000L)))
        assertNull(timerMinutesOf(snap(total = null)))
    }
}
