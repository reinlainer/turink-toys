package com.turink.toys.neuroreson

import com.turink.toys.neuroreson.player.SoundFlavor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class NeuroSettingsTest {
    @Test
    fun emptyStorageGivesDefaults() {
        val s = NeuroSettings.parse(emptyMap<String, Any>())
        assertEquals(SoundFlavor.BALANCED, s.soundFlavor)
        assertEquals("binaural-theta-6", s.defaultPresetId)
        assertEquals(45, s.defaultTimerMinutes)
        assertNull(s.recent)
    }

    @Test
    fun validValuesAreKept() {
        val s = NeuroSettings.parse(
            mapOf(
                NeuroSettings.KEY_FLAVOR to "rich",
                NeuroSettings.KEY_DEFAULT_PRESET to "binaural-gamma-40",
                NeuroSettings.KEY_DEFAULT_TIMER to 15,
            ),
        )
        assertEquals(SoundFlavor.RICH, s.soundFlavor)
        assertEquals("binaural-gamma-40", s.defaultPresetId)
        assertEquals(15, s.defaultTimerMinutes)
    }

    @Test
    fun unlimitedDefaultTimerIsStoredAsMinusOne() {
        val s = NeuroSettings.parse(mapOf(NeuroSettings.KEY_DEFAULT_TIMER to NeuroSettings.UNLIMITED))
        assertNull(s.defaultTimerMinutes)
    }

    @Test
    fun invalidValuesFallBackPerItem() {
        val s = NeuroSettings.parse(
            mapOf(
                NeuroSettings.KEY_FLAVOR to "loud",
                NeuroSettings.KEY_DEFAULT_PRESET to "binaural-unknown",
                NeuroSettings.KEY_DEFAULT_TIMER to 37,
            ),
        )
        assertEquals(SoundFlavor.BALANCED, s.soundFlavor)
        assertEquals(DEFAULT_PRESET_ID, s.defaultPresetId)
        assertEquals(DEFAULT_TIMER_MINUTES, s.defaultTimerMinutes)
    }

    @Test
    fun wrongTypesAreIgnored() {
        val s = NeuroSettings.parse(
            mapOf(
                NeuroSettings.KEY_FLAVOR to 3,
                NeuroSettings.KEY_DEFAULT_PRESET to 1,
                NeuroSettings.KEY_DEFAULT_TIMER to "45",
            ),
        )
        assertEquals(NeuroSettings(), s)
    }

    @Test
    fun recentNeedsBothPartsAndValidValues() {
        val ok = NeuroSettings.parse(
            mapOf(NeuroSettings.KEY_RECENT_PRESET to "binaural-alpha-10", NeuroSettings.KEY_RECENT_TIMER to 90),
        )
        assertEquals(RecentSession("binaural-alpha-10", 90), ok.recent)

        val unlimited = NeuroSettings.parse(
            mapOf(NeuroSettings.KEY_RECENT_PRESET to "binaural-alpha-10", NeuroSettings.KEY_RECENT_TIMER to NeuroSettings.UNLIMITED),
        )
        assertEquals(RecentSession("binaural-alpha-10", null), unlimited.recent)

        assertNull(NeuroSettings.parse(mapOf(NeuroSettings.KEY_RECENT_PRESET to "binaural-alpha-10")).recent)
        assertNull(NeuroSettings.parse(mapOf(NeuroSettings.KEY_RECENT_TIMER to 30)).recent)
        assertNull(
            NeuroSettings.parse(
                mapOf(NeuroSettings.KEY_RECENT_PRESET to "binaural-alpha-10", NeuroSettings.KEY_RECENT_TIMER to 5000),
            ).recent,
        )
        assertNull(
            NeuroSettings.parse(
                mapOf(NeuroSettings.KEY_RECENT_PRESET to "bogus", NeuroSettings.KEY_RECENT_TIMER to 30),
            ).recent,
        )
    }

    @Test
    fun startChoicePrefersRecentOverDefaults() {
        val defaults = NeuroSettings(defaultPresetId = "binaural-beta-18", defaultTimerMinutes = null)
        assertEquals(RecentSession("binaural-beta-18", null), defaults.startChoice())
        val withRecent = defaults.copy(recent = RecentSession("binaural-delta-3", 30))
        assertEquals(RecentSession("binaural-delta-3", 30), withRecent.startChoice())
    }

    @Test
    fun startChoiceResolvesItsPreset() {
        assertEquals(Band.DELTA, RecentSession("binaural-delta-3", 30).preset.band)
        assertThrows(IllegalStateException::class.java) { RecentSession("nope", null).preset }
    }
}
