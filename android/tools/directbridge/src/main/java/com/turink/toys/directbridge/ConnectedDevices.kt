package com.turink.toys.directbridge

import android.content.Context
import androidx.core.content.edit
import com.turink.toys.core.fill
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

enum class DeviceKind { COMPUTER, TABLET, PHONE, OTHER }

/** 자동으로 찾은 기기 이름과 종류. */
data class FoundName(val name: String, val kind: DeviceKind)

/** Wi-Fi Direct 그룹에 붙은 기기 하나. 일반 Wi-Fi로 붙은 기기(Mac, iPad)는 이름이 비어 있다. */
data class GroupClient(
    val address: String?,
    val name: String?,
    val ip: String?,
    val kind: DeviceKind = DeviceKind.OTHER,
)

/**
 * 화면에 보여 줄 연결된 기기.
 * key는 사용자가 붙인 이름을 기억하는 기준이다. Wi-Fi 주소(MAC)를 알면 그것을, 모르면 IP 주소를 쓴다.
 * bytes가 null이면 이 기기의 IP를 몰라 사용량을 나눠 셀 수 없다는 뜻이다.
 */
data class ConnectedDevice(
    val key: String,
    val address: String?,
    val ip: String?,
    val autoName: String?,
    val kind: DeviceKind,
    val bytes: Long?,
) {
    /** 기기가 네트워크마다 만든 임의 주소(애플의 비공개 Wi-Fi 주소 등)인지. 바뀔 수 있어 이름이 풀릴 수 있다. */
    val privateAddress: Boolean
        get() = address?.substring(0, 2)?.toIntOrNull(16)?.let { it and 0x02 != 0 } == true

    /** 다음에 다시 연결해도 같은 기기로 알아볼 수 있는지. IP는 공유를 다시 켜면 바뀔 수 있다. */
    val stableKey: Boolean get() = key.startsWith(KEY_MAC)

    companion object {
        const val KEY_MAC = "mac:"
        const val KEY_IP = "ip:"
    }
}

object Devices {
    private val MAC = Regex("^[0-9a-f]{2}(:[0-9a-f]{2}){5}$")

    /** 앱에 주소를 감춘 경우(02:00:00:00:00:00)나 비어 있는 주소는 모르는 것으로 본다. */
    fun realAddress(address: String?): String? =
        address?.lowercase()?.takeIf { MAC.matches(it) && it != "02:00:00:00:00:00" && it != "00:00:00:00:00:00" }

    /** Wi-Fi Direct 기기 종류(WPS 주 분류, 예: 「10-0050F204-5」는 전화). */
    fun kindOfWps(primaryDeviceType: String?): DeviceKind = when (primaryDeviceType?.substringBefore('-')?.toIntOrNull()) {
        1 -> DeviceKind.COMPUTER
        10 -> DeviceKind.PHONE
        else -> DeviceKind.OTHER
    }

    /**
     * 화면에 보일 이름. 사용자가 붙인 이름, 자동으로 찾은 이름 순으로 쓰고, 둘 다 없으면 「새 기기」로 둔다.
     * 이름 없는 기기가 둘 이상이면 구분되도록 번호를 붙인다(newNumbered의 {n}).
     */
    fun displayNames(devices: List<ConnectedDevice>, aliases: Map<String, String>, newLabel: String, newNumbered: String): Map<String, String> {
        val unnamed = devices.filter { aliases[it.key] == null && it.autoName == null }
        return devices.associate { d ->
            d.key to (aliases[d.key] ?: d.autoName ?: if (unnamed.size > 1) newNumbered.fill("n" to unnamed.indexOf(d) + 1) else newLabel)
        }
    }

    /**
     * 그룹의 기기 목록에 IP별 이름과 사용량을 잇는다.
     * 그룹이 IP를 알려 주지 않는 기기(Android 14 이하)는 이름이나 사용량이 있는 IP가 하나뿐이고
     * IP를 모르는 기기도 하나뿐일 때만 둘을 같은 기기로 본다. 그 밖에는 잘못 이을 수 있어 잇지 않는다.
     */
    fun merge(
        clients: List<GroupClient>,
        found: Map<String, FoundName>,
        usage: Map<String, Long>,
        remembered: (String) -> FoundName?,
    ): List<ConnectedDevice> {
        val known = clients.mapNotNull { it.ip }.toSet()
        val orphanIps = (found.keys + usage.keys).filter { it !in known }.toSet()
        val withoutIp = clients.filter { it.ip == null }
        val guessed = if (withoutIp.size == 1 && orphanIps.size == 1) orphanIps.first() else null
        val used = HashSet<String>()
        return clients.mapIndexed { index, client ->
            val ip = client.ip ?: guessed
            val mac = realAddress(client.address)
            var key = mac?.let { ConnectedDevice.KEY_MAC + it } ?: ip?.let { ConnectedDevice.KEY_IP + it } ?: "client:$index"
            if (!used.add(key)) key = "$key#${used.size}".also { used.add(it) }
            val fresh = ip?.let { found[it] }
            val p2p = client.name?.takeIf { it.isNotBlank() }?.let { FoundName(it, client.kind) }
            val auto = fresh ?: p2p ?: remembered(key)
            ConnectedDevice(
                key = key,
                address = mac,
                ip = ip,
                autoName = auto?.name,
                kind = auto?.kind?.takeIf { it != DeviceKind.OTHER } ?: client.kind,
                bytes = ip?.let { usage[it] ?: 0L },
            )
        }
    }
}

/**
 * 사용자가 붙인 기기 이름과, 자동으로 찾은 이름의 기억.
 * 자동 이름을 기억해 두면 기기가 잠들어 질의에 답하지 않을 때도 이름을 보여 줄 수 있다.
 */
class DeviceNames private constructor(context: Context) {
    private val prefs = context.getSharedPreferences("devices", Context.MODE_PRIVATE)
    private val _aliases = MutableStateFlow(loadAliases())
    val aliases: StateFlow<Map<String, String>> = _aliases

    fun setAlias(key: String, name: String?) {
        val value = name?.trim()?.takeIf { it.isNotEmpty() }
        prefs.edit { if (value == null) remove(ALIAS + key) else putString(ALIAS + key, value) }
        _aliases.value = loadAliases()
    }

    fun remembered(key: String): FoundName? {
        if (!key.startsWith(ConnectedDevice.KEY_MAC)) return null
        val raw = prefs.getString(AUTO + key, null) ?: return null
        val kind = DeviceKind.entries.firstOrNull { it.name == raw.substringBefore('|') } ?: DeviceKind.OTHER
        return FoundName(raw.substringAfter('|'), kind)
    }

    fun remember(key: String, found: FoundName) {
        if (!key.startsWith(ConnectedDevice.KEY_MAC)) return
        val raw = "${found.kind.name}|${found.name}"
        if (prefs.getString(AUTO + key, null) != raw) prefs.edit { putString(AUTO + key, raw) }
    }

    private fun loadAliases(): Map<String, String> =
        prefs.all.mapNotNull { (k, v) -> if (k.startsWith(ALIAS) && v is String) k.removePrefix(ALIAS) to v else null }.toMap()

    companion object {
        private const val ALIAS = "alias/"
        private const val AUTO = "auto/"

        @Volatile private var instance: DeviceNames? = null

        fun get(context: Context): DeviceNames =
            instance ?: synchronized(this) { instance ?: DeviceNames(context.applicationContext).also { instance = it } }
    }
}
