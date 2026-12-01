package com.turink.toys.neuroreson

import com.turink.toys.neuroreson.player.timerMs
import com.turink.toys.neuroreson.player.timerMsOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** 서비스 인텐트로 오가는 타이머 값. 무제한은 음수로 보내고 받는 쪽에서 null로 되돌린다. */
class TimerExtraTest {
    @Test
    fun unlimitedTravelsAsNegative() {
        assertEquals(-1L, timerMs(null))
        assertNull(timerMsOrNull(timerMs(null)))
    }

    @Test
    fun minutesTravelAsMilliseconds() {
        assertEquals(45 * 60_000L, timerMs(45))
        assertEquals(45 * 60_000L, timerMsOrNull(timerMs(45)))
    }
}
