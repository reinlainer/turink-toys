package com.turink.toys.directbridge

import com.turink.toys.core.RunState
import com.turink.toys.core.ToolStatus
import com.turink.toys.core.fill

/** 상태 줄에 쓰는 문구. 현재 앱 언어로 만든 문자열을 받아, 상태 변환은 안드로이드 없이 확인할 수 있게 한다. */
class StatusLabels(
    val off: String,
    val starting: String,
    val running: String,
    /** {n} 자리에 연결된 기기 수가 들어간다. */
    val runningWithDevices: String,
    val errorTitle: (BridgeError) -> String,
)

fun toolStatus(state: BridgeUiState, labels: StatusLabels): ToolStatus = when (state.phase) {
    Phase.OFF -> ToolStatus(RunState.IDLE, labels.off)
    Phase.STARTING -> ToolStatus(RunState.STARTING, labels.starting)
    Phase.RUNNING -> ToolStatus(
        RunState.RUNNING,
        if (state.clients > 0) labels.runningWithDevices.fill("n" to state.clients) else labels.running,
    )
    Phase.ERROR -> ToolStatus(RunState.ERROR, labels.errorTitle(checkNotNull(state.error) { "오류 단계인데 오류 종류가 없어요" }))
}
