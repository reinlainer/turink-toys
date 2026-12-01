package com.turink.toys.neuroreson.player

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build

/** 상태 전환 사유. 화면은 이 값으로 안내 문구를 고른다. */
enum class Reason {
    USER, TIMER, NOISY, FOCUS, FOCUS_TRANSIENT, FOCUS_GAIN, FOCUS_DENIED, HEADPHONES, DISMISS, TASK_REMOVED, ERROR,
}

enum class PlayerStatus { IDLE, PLAYING, PAUSED }

/**
 * 서비스가 내놓는 재생 상태. 시간 값은 [atWallMs] 시점 기준이며, 재생 중이면 읽는 쪽이 그 뒤 흐른 시간을 더해 쓴다.
 * [seq]는 발행할 때마다 늘어 같은 사유의 안내가 두 번 뜨지 않게 한다.
 */
data class PlayerSnapshot(
    val status: PlayerStatus,
    val presetId: String?,
    val timerTotalMs: Long?,
    val remainingMs: Long?,
    val elapsedMs: Long,
    val atWallMs: Long,
    val reason: Reason?,
    val seq: Int,
) {
    companion object {
        val IDLE = PlayerSnapshot(PlayerStatus.IDLE, null, null, null, 0L, 0L, null, 0)
    }
}

object AudioOutputs {
    private val HEADPHONE_TYPES: Set<Int> = buildSet {
        add(AudioDeviceInfo.TYPE_WIRED_HEADSET)
        add(AudioDeviceInfo.TYPE_WIRED_HEADPHONES)
        add(AudioDeviceInfo.TYPE_BLUETOOTH_A2DP)
        add(AudioDeviceInfo.TYPE_USB_HEADSET)
        add(AudioDeviceInfo.TYPE_HEARING_AID)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(AudioDeviceInfo.TYPE_BLE_HEADSET)
    }

    /** 바이노럴 비트는 좌우 소리가 섞이지 않아야 들리므로 이어폰류 출력이 있을 때만 재생한다. */
    fun hasHeadphones(context: Context): Boolean {
        val am = context.getSystemService(AudioManager::class.java)
        return am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { it.type in HEADPHONE_TYPES }
    }
}
