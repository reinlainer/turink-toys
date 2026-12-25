package com.turink.toys.directbridge

import java.time.LocalDateTime
import java.time.ZoneId

/** 메모리에 두는 보관소. 장부를 새로 만들어도 남으므로 앱을 다시 켠 상황을 만들 수 있다. */
class FakeUsageStore : UsageStore {
    val rows = HashMap<Pair<Long, String>, Traffic>()
    private val known = HashMap<String, UsageDevice>()
    var failing = false

    override fun read(from: Long, until: Long) =
        rows.filterKeys { it.first in from until until }.map { (k, t) -> UsageRow(k.first, k.second, t) }

    override fun add(rows: List<UsageRow>) {
        if (failing) throw IllegalStateException("저장 공간 부족")
        rows.forEach { this.rows[it.hour to it.device] = (this.rows[it.hour to it.device] ?: Traffic()) + it.traffic }
    }

    override fun devices() = known.values.toList()

    override fun saveDevice(device: UsageDevice) {
        known[device.key] = device
    }

    override fun firstHour() = rows.keys.minOfOrNull { it.first }

    override fun prune(before: Long) {
        rows.keys.removeAll { it.first < before }
        known.keys.retainAll(rows.keys.map { it.second }.toSet())
    }
}

/** 시험에서 옮기는 시계. */
class TestClock(start: String, var zone: ZoneId = ZoneId.of("Asia/Seoul")) {
    @Volatile var now = at(start)

    fun at(text: String): Long = LocalDateTime.parse(text).atZone(zone).toInstant().toEpochMilli()

    fun set(text: String) {
        now = at(text)
    }

    fun ledger(store: UsageStore) = UsageLedger(store, { now }, { zone }).also { it.refresh() }
}

fun device(key: String, ip: String?, name: String? = null) = ConnectedDevice(key, null, ip, name, DeviceKind.OTHER)

fun testPages() = ProxyPages(ProxyPage("DirectBridge", "body")) {
    when (it) {
        Refusal.LIMIT -> ProxyPage("오늘 한도", "<내일> 다시")
        Refusal.HOLD -> ProxyPage("접속 끊음", "잠시 뒤 다시")
    }
}
