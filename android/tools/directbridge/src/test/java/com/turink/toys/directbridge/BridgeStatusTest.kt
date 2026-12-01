package com.turink.toys.directbridge

import com.turink.toys.core.RunState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class BridgeStatusTest {
    private val labels = StatusLabels(
        off = "꺼짐",
        starting = "여는 중",
        running = "공유 중",
        runningWithDevices = "공유 중 · 기기 {n}대",
        errorTitle = { "오류:${it.name}" },
    )

    @Test
    fun offIsIdle() {
        val s = toolStatus(BridgeUiState(phase = Phase.OFF), labels)
        assertEquals(RunState.IDLE, s.state)
        assertEquals("꺼짐", s.line)
    }

    @Test
    fun startingIsStarting() {
        val s = toolStatus(BridgeUiState(phase = Phase.STARTING), labels)
        assertEquals(RunState.STARTING, s.state)
        assertEquals("여는 중", s.line)
    }

    @Test
    fun runningWithoutDevicesHasNoCount() {
        val s = toolStatus(BridgeUiState(phase = Phase.RUNNING, clients = 0), labels)
        assertEquals(RunState.RUNNING, s.state)
        assertEquals("공유 중", s.line)
    }

    @Test
    fun runningShowsDeviceCount() {
        val s = toolStatus(BridgeUiState(phase = Phase.RUNNING, clients = 2), labels)
        assertEquals("공유 중 · 기기 2대", s.line)
    }

    @Test
    fun errorShowsItsTitle() {
        val s = toolStatus(BridgeUiState(phase = Phase.ERROR, error = BridgeError.WIFI_OFF), labels)
        assertEquals(RunState.ERROR, s.state)
        assertEquals("오류:WIFI_OFF", s.line)
    }

    @Test
    fun errorPhaseWithoutErrorIsRejected() {
        assertThrows(IllegalStateException::class.java) { toolStatus(BridgeUiState(phase = Phase.ERROR), labels) }
    }
}
