package com.turink.toys.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolStatusTest {
    @Test
    fun onlyStartingRunningAndPausedAreActive() {
        assertEquals(
            setOf(RunState.STARTING, RunState.RUNNING, RunState.PAUSED),
            RunState.entries.filter { it.active }.toSet(),
        )
    }

    @Test
    fun statusFollowsItsState() {
        assertTrue(ToolStatus(RunState.PAUSED, "").active)
        assertFalse(ToolStatus(RunState.ERROR, "").active)
    }

    @Test
    fun fillReplacesEveryNamedSlot() {
        assertEquals("기기 2대 · 2", "기기 {n}대 · {n}".fill("n" to 2))
        assertEquals("a {b}", "{a} {b}".fill("a" to "a"))
    }
}
