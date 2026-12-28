package com.turink.toys.update

import android.content.Intent

/** 업데이트를 누른 뒤의 진행 상태. */
sealed interface InstallState {
    data object Idle : InstallState

    /** @param progress 0~1 */
    data class Downloading(val progress: Float) : InstallState

    /** 이 앱에 「이 출처 허용」이 꺼져 있다. */
    data object NeedsPermission : InstallState

    /** 받아 두었고 사용자의 결정을 기다린다(실행 중인 도구가 있거나, 설치를 취소했다). */
    data object Ready : InstallState

    data object Installing : InstallState

    /** 안드로이드가 설치 확인을 요구한다. [prompt]를 화면에서 띄운다. */
    data class Confirming(val prompt: Intent) : InstallState

    data class Failed(val reason: Reason) : InstallState

    enum class Reason { NETWORK, STORAGE, DAMAGED, BLOCKED, SIGNATURE, OTHER }
}

class UpdateException(val reason: InstallState.Reason, message: String) : Exception(message)
