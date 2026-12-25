package com.turink.toys.directbridge

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HoldsTest {
    private val a = device("mac:aa", "192.168.49.10", "MacBook")
    private val b = device("mac:bb", "192.168.49.11", "iPad")

    @After
    fun tearDown() = BridgeState.update { BridgeUiState() }

    private fun hold(device: ConnectedDevice, time: HoldTime, now: Long) =
        time.hold(device, now)?.let { h -> BridgeState.update { it.copy(holds = it.holds + (device.key to h)) } }

    @Test
    fun aHoldEndsByItselfWhenItsTimeIsOver() {
        hold(a, HoldTime.MIN_5, now = 1_000)
        assertEquals(setOf(a.key), BridgeState.heldDevices(1_000 + 5 * 60_000 - 1))
        assertEquals(emptySet<String>(), BridgeState.heldDevices(1_000 + 5 * 60_000))
        assertEquals(emptyMap<String, Hold>(), BridgeState.state.value.holds)
    }

    @Test
    fun aHoldUntilSharingStopsDoesNotEndByTime() {
        hold(a, HoldTime.UNTIL_STOP, now = 0)
        assertEquals(setOf(a.key), BridgeState.heldDevices(Long.MAX_VALUE))
        BridgeState.allow(a.key)
        assertEquals(emptySet<String>(), BridgeState.heldDevices(0))
    }

    @Test
    fun disconnectingWithoutARestrictionLeavesNoHold() = assertNull(HoldTime.NONE.hold(a, 0))

    @Test
    fun aHeldDeviceThatLeftStaysInTheList() {
        BridgeState.update { it.copy(devices = listOf(a, b)) }
        hold(a, HoldTime.MIN_30, now = 0)
        assertEquals(listOf(a, b), BridgeState.state.value.listedDevices())
        BridgeState.update { it.copy(devices = listOf(b)) }
        assertEquals(listOf(b, a), BridgeState.state.value.listedDevices())
    }
}
