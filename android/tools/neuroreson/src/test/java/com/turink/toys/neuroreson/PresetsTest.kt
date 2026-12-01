package com.turink.toys.neuroreson

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PresetsTest {
    @Test
    fun presetTableMatchesProduct() {
        assertEquals(
            listOf(
                Triple("binaural-delta-3", Band.DELTA, 3),
                Triple("binaural-theta-6", Band.THETA, 6),
                Triple("binaural-alpha-8", Band.ALPHA, 8),
                Triple("binaural-alpha-10", Band.ALPHA, 10),
                Triple("binaural-beta-18", Band.BETA, 18),
                Triple("binaural-gamma-40", Band.GAMMA, 40),
            ),
            PRESETS.map { Triple(it.id, it.band, it.beatHz) },
        )
    }

    @Test
    fun carrierIs400AndEarsDifferByBeat() {
        assertEquals(400.0, CARRIER_HZ, 0.0)
        PRESETS.forEach {
            assertEquals(400.0, it.leftHz, 0.0)
            assertEquals(400.0 + it.beatHz, it.rightHz, 0.0)
        }
    }

    @Test
    fun idsAreUniqueAndDefaultExists() {
        assertEquals(PRESETS.size, PRESETS.map { it.id }.toSet().size)
        assertNotNull(presetById(DEFAULT_PRESET_ID))
        assertNull(presetById("nope"))
        assertNull(presetById(null))
    }

    @Test
    fun bandLabelShowsBeat() {
        assertEquals("Alpha 10Hz", presetById("binaural-alpha-10")!!.bandText())
    }

    @Test
    fun timerBounds() {
        assertFalse(isValidTimerMinutes(0))
        assertTrue(isValidTimerMinutes(1))
        assertTrue(isValidTimerMinutes(1440))
        assertFalse(isValidTimerMinutes(1441))
        assertEquals(listOf(null, 15, 30, 45, 60), TIMER_OPTIONS)
        assertNull(minutesToMs(null))
        assertEquals(90 * 60_000L, minutesToMs(90))
    }

    @Test
    fun hzFormatting() {
        assertEquals("406", formatHz(406.0))
        assertEquals("400", formatHz(CARRIER_HZ))
        assertEquals("406.5", formatHz(406.5))
    }
}
