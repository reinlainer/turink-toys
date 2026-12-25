package com.turink.toys.directbridge

import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** 오늘(폰의 현지 날짜) 지금까지의 사용량. */
data class UsageToday(
    val date: LocalDate,
    val devices: Map<String, Traffic> = emptyMap(),
    val hours: List<Traffic> = List(UsageSeries.HOURS) { Traffic() },
) {
    val total: Traffic get() = devices.values.fold(Traffic(), Traffic::plus)

    fun of(device: String): Traffic = devices[device] ?: Traffic()
}

/**
 * 사용량 장부. 새로 센 양은 메모리에 모았다가 [flush]에서 저장하고, 읽을 때는 저장한 것과 모은 것을 합쳐 준다.
 * 공유 서비스의 작업 스레드와 화면이 함께 쓰므로 한 번에 하나씩 다룬다. 저장소를 읽을 수 있으니 화면 스레드에서 부르지 않는다.
 */
class UsageLedger(
    private val store: UsageStore,
    private val clock: () -> Long = System::currentTimeMillis,
    private val zone: () -> ZoneId = ZoneId::systemDefault,
) {
    private class Day(val date: LocalDate, val zone: ZoneId) {
        val from = UsageTime.startOf(date, zone)
        val until = UsageTime.startOf(date.plusDays(1), zone)
        val devices = HashMap<String, Traffic>()
        val hours = MutableList(UsageSeries.HOURS) { Traffic() }

        fun add(row: UsageRow) {
            if (row.hour < from || row.hour >= until) return
            devices[row.device] = (devices[row.device] ?: Traffic()) + row.traffic
            val i = UsageTime.hourOfDay(row.hour, zone)
            hours[i] = hours[i] + row.traffic
        }
    }

    private val unsaved = HashMap<Pair<Long, String>, Traffic>()
    private var day: Day? = null
    private var devices: MutableMap<String, UsageDevice>? = null
    private val _today = MutableStateFlow<UsageToday?>(null)

    /** 오늘 사용량. 아직 저장소를 읽지 않았으면 null. */
    val today: StateFlow<UsageToday?> = _today

    /** 날짜가 바뀌었거나 처음이면 오늘 기록을 읽어 [today]를 맞춘다. */
    @Synchronized
    fun refresh() {
        val zone = zone()
        val date = UsageTime.dateOf(clock(), zone)
        if (day?.date == date && day?.zone == zone) return
        val next = Day(date, zone)
        rows(next.from, next.until).forEach(next::add)
        day = next
        publish()
    }

    /** 지금 시각의 사용량으로 더하고, 더한 시(時)를 돌려준다. [publish]를 불러야 화면에 나온다. */
    @Synchronized
    fun add(device: String, traffic: Traffic): Long {
        val hour = UsageTime.hourOf(clock(), zone())
        put(UsageRow(hour, device, traffic))
        return hour
    }

    /** 이미 센 양을 다른 기기의 몫으로 옮긴다. */
    @Synchronized
    fun move(hour: Long, from: String, to: String, traffic: Traffic) {
        put(UsageRow(hour, from, -traffic))
        put(UsageRow(hour, to, traffic))
    }

    @Synchronized
    fun publish() {
        val d = day ?: return
        val now = UsageToday(d.date, d.devices.filterValues { !it.isEmpty }, d.hours.toList())
        if (_today.value != now) _today.value = now
    }

    /** 모은 양을 저장한다. 저장하지 못하면 그대로 두어 다음에 다시 저장한다. */
    @Synchronized
    fun flush() {
        val rows = unsaved.mapNotNull { (k, t) -> if (t.isEmpty) null else UsageRow(k.first, k.second, t) }
        if (rows.isNotEmpty()) store.add(rows)
        unsaved.clear()
    }

    /** 보관 기간이 지난 기록을 지운다. */
    @Synchronized
    fun prune() {
        val zone = zone()
        store.prune(UsageTime.startOf(UsageTime.dateOf(clock(), zone).minusYears(KEEP_YEARS), zone))
        devices = null
    }

    /** [from] 이상 [until] 미만의 기록. 아직 저장하지 않은 양도 넣는다. */
    @Synchronized
    fun read(from: LocalDate, until: LocalDate, zone: ZoneId = zone()): List<UsageRow> =
        rows(UsageTime.startOf(from, zone), UsageTime.startOf(until, zone))

    /** 기록이 시작된 날. 기록이 없으면 null. */
    @Synchronized
    fun firstDate(): LocalDate? {
        val saved = store.firstHour()
        val fresh = unsaved.filterValues { !it.isEmpty }.keys.minOfOrNull { it.first }
        return listOfNotNull(saved, fresh).minOrNull()?.let { UsageTime.dateOf(it, zone()) }
    }

    @Synchronized
    fun devices(): Map<String, UsageDevice> = known().toMap()

    /** 기기의 이름과 종류를 기억한다. 이름을 모르게 된 때에는 전에 알던 이름을 남긴다. */
    @Synchronized
    fun remember(device: UsageDevice) {
        val old = known()[device.key]
        val merged = device.copy(
            name = device.name ?: old?.name,
            kind = if (device.kind == DeviceKind.OTHER && old != null) old.kind else device.kind,
        )
        if (merged == old) return
        store.saveDevice(merged)
        known()[device.key] = merged
    }

    private fun known(): MutableMap<String, UsageDevice> =
        devices ?: store.devices().associateByTo(HashMap()) { it.key }.also { devices = it }

    private fun put(row: UsageRow) {
        val key = row.hour to row.device
        unsaved[key] = (unsaved[key] ?: Traffic()) + row.traffic
        day?.add(row)
    }

    private fun rows(from: Long, until: Long): List<UsageRow> {
        val sum = HashMap<Pair<Long, String>, Traffic>()
        store.read(from, until).forEach { sum[it.hour to it.device] = it.traffic }
        unsaved.forEach { (k, t) -> if (k.first in from until until) sum[k] = (sum[k] ?: Traffic()) + t }
        return sum.mapNotNull { (k, t) -> if (t.isEmpty) null else UsageRow(k.first, k.second, t) }
    }

    companion object {
        /** 어느 기기의 것인지 구분하지 못한 양을 적는 이름. 기기의 key와 겹치지 않는다. */
        const val UNKNOWN = "unknown"
        const val KEEP_YEARS = 1L
    }
}
