package com.turink.toys.directbridge

/**
 * 접속을 끊고 다시 접속하지 못하게 한 기기. 기기의 앱과 Wi-Fi는 끊기면 곧바로 다시 붙으므로 잠시 막아 둔다.
 * 계속 막는 일은 하루 한도의 몫이라, 저장하지 않고 공유를 끄면 함께 사라진다.
 * @param device Wi-Fi에서 떠난 뒤에도 목록에 남겨 다시 허용할 수 있게 한다.
 * @param until 다시 접속을 받을 때(폰을 켠 뒤로 흐른 밀리초). 사용자가 시계를 바꿔도 길이가 달라지지 않는다. null이면 공유를 끌 때까지.
 */
data class Hold(val device: ConnectedDevice, val until: Long?) {
    fun isOver(now: Long) = until != null && now >= until
}

/** 끊은 기기의 접속을 다시 받을 때까지의 시간. */
enum class HoldTime(val minutes: Long?) {
    NONE(0), MIN_5(5), MIN_30(30), HOUR_1(60), UNTIL_STOP(null);

    /** 다시 접속하지 못하게 할 [Hold]. 제한하지 않으면 null. */
    fun hold(device: ConnectedDevice, now: Long): Hold? =
        if (this == NONE) null else Hold(device, minutes?.let { now + it * 60_000 })
}

/** 연결된 기기 뒤에, 접속을 끊은 뒤 Wi-Fi에서도 떠난 기기를 잇는다. */
fun BridgeUiState.listedDevices(): List<ConnectedDevice> {
    val present = devices.mapTo(HashSet()) { it.key }
    return devices + holds.values.map { it.device }.filter { it.key !in present }
}
