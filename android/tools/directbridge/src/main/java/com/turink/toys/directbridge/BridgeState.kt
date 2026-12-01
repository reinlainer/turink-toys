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
    val bytes: Long = 0,
    val internet: InternetSource = InternetSource.NONE,
    val error: BridgeError? = null,
)

/** 서비스와 화면이 함께 보는 상태. */
object BridgeState {
    private val _state = MutableStateFlow(BridgeUiState())
    val state: StateFlow<BridgeUiState> = _state

    fun update(change: (BridgeUiState) -> BridgeUiState) = _state.update(change)

    /** 공유를 켜기 전에 화면에서 발견한 문제(권한, Wi-Fi 꺼짐)를 알린다. */
    fun showError(error: BridgeError) = update { it.copy(phase = Phase.ERROR, error = error) }
}
