package com.turink.toys.directbridge

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update

enum class Phase { OFF, STARTING, RUNNING, ERROR }

enum class InternetSource { NONE, WIFI, CELLULAR, OTHER }

/** 화면에 보여 줄 오류 종류. 문구와 버튼은 화면에서 정한다. */
enum class BridgeError { WIFI_OFF, BUSY, UNSUPPORTED, FAILED, LOST, PORT, PERMISSION }

data class BridgeUiState(
    val phase: Phase = Phase.OFF,
    val ownerAddress: String = BridgeConfig.DEFAULT_OWNER_ADDRESS,
    val clients: Int = 0,
    val devices: List<ConnectedDevice> = emptyList(),
    val internet: InternetSource = InternetSource.NONE,
    val error: BridgeError? = null,
    /** 접속을 끊고 잠시 다시 받지 않는 기기(key별). */
    val holds: Map<String, Hold> = emptyMap(),
)

/** 서비스와 화면이 함께 보는 상태. */
object BridgeState {
    private val _state = MutableStateFlow(BridgeUiState())
    val state: StateFlow<BridgeUiState> = _state

    fun update(change: (BridgeUiState) -> BridgeUiState) = _state.update(change)

    /** 끊은 기기의 접속을 다시 받는다. */
    fun allow(device: String) = update { it.copy(holds = it.holds - device) }

    /** 시간이 지난 제한을 걷어 내고, 아직 접속을 받지 않을 기기를 돌려준다. */
    fun heldDevices(now: Long): Set<String> {
        if (state.value.holds.values.any { it.isOver(now) }) update { s -> s.copy(holds = s.holds.filterValues { !it.isOver(now) }) }
        return state.value.holds.keys
    }

    /** 공유를 켜기 전에 화면에서 발견한 문제(권한, Wi-Fi 꺼짐)를 알린다. */
    fun showError(error: BridgeError) = update { it.copy(phase = Phase.ERROR, error = error) }
}
