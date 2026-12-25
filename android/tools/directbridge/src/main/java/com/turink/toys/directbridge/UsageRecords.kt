package com.turink.toys.directbridge

import android.util.Log
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/** 저장하는 사용량 한 줄: 현지 시각의 시(時)가 시작하는 시점(밀리초), 기기, 그동안의 양. */
data class UsageRow(val hour: Long, val device: String, val traffic: Traffic)

/** 사용량을 남긴 기기. 떠난 뒤에도 그래프에 이름이 나오도록 마지막으로 안 이름과 종류를 둔다. */
data class UsageDevice(val key: String, val name: String?, val kind: DeviceKind)

/** 사용량의 보관소. 부르는 쪽([UsageLedger])이 한 번에 하나씩 부른다. */
interface UsageStore {
    /** [from] 이상 [until] 미만의 기록. */
    fun read(from: Long, until: Long): List<UsageRow>

    /** 같은 시각과 기기의 기록에 더한다. 모두 더하거나, 실패하면 하나도 더하지 않는다. */
    fun add(rows: List<UsageRow>)

    fun devices(): List<UsageDevice>

    fun saveDevice(device: UsageDevice)

    /** 가장 오래된 기록의 시각. 없으면 null. */
    fun firstHour(): Long?

    /** [before]보다 오래된 기록과, 기록이 남지 않은 기기를 지운다. */
    fun prune(before: Long)
}

/** 보관소를 쓰는 일. 저장 공간 부족 같은 오류로 앱이 꺼지거나 반복이 멈추지 않도록, 까닭만 남기고 null을 돌려준다. */
internal fun <T> usingStorage(work: () -> T): T? = try {
    work()
} catch (e: RuntimeException) {
    Log.e("DirectBridge", "사용량 기록을 읽거나 쓰지 못했어요", e)
    null
}

/** 날짜 경계의 계산. */
object UsageTime {
    fun hourOf(now: Long, zone: ZoneId): Long =
        Instant.ofEpochMilli(now).atZone(zone).truncatedTo(ChronoUnit.HOURS).toInstant().toEpochMilli()

    fun dateOf(time: Long, zone: ZoneId): LocalDate = Instant.ofEpochMilli(time).atZone(zone).toLocalDate()

    fun hourOfDay(time: Long, zone: ZoneId): Int = Instant.ofEpochMilli(time).atZone(zone).hour

    fun startOf(date: LocalDate, zone: ZoneId): Long = date.atStartOfDay(zone).toInstant().toEpochMilli()
}

/** 저장된 기록을 그래프와 목록에 쓸 모양으로 바꾼다. */
object UsageSeries {
    const val HOURS = 24

    /** [date] 하루를 0시부터 23시까지 24칸으로 나눈다. */
    fun hourly(rows: List<UsageRow>, date: LocalDate, zone: ZoneId, device: String? = null): List<Traffic> {
        val slots = MutableList(HOURS) { Traffic() }
        rows.filter { of(it, device) && UsageTime.dateOf(it.hour, zone) == date }
            .forEach { val i = UsageTime.hourOfDay(it.hour, zone); slots[i] += it.traffic }
        return slots
    }

    /** [last]까지 [days]일을 하루 한 칸으로 나눈다. */
    fun daily(rows: List<UsageRow>, last: LocalDate, days: Int, zone: ZoneId, device: String? = null): List<Traffic> {
        val slots = MutableList(days) { Traffic() }
        val first = last.minusDays(days - 1L)
        rows.filter { of(it, device) }.forEach {
            val i = ChronoUnit.DAYS.between(first, UsageTime.dateOf(it.hour, zone)).toInt()
            if (i in slots.indices) slots[i] += it.traffic
        }
        return slots
    }

    /** 기기별 합계. 많이 쓴 순서이고, 구분하지 못한 양은 맨 뒤에 둔다. */
    fun byDevice(rows: List<UsageRow>): List<Pair<String, Traffic>> =
        rows.groupBy { it.device }
            .map { (key, list) -> key to list.fold(Traffic()) { sum, row -> sum + row.traffic } }
            .filter { !it.second.isEmpty }
            .sortedWith(compareBy<Pair<String, Traffic>> { it.first == UsageLedger.UNKNOWN }.thenByDescending { it.second.total })

    private fun of(row: UsageRow, device: String?) = device == null || row.device == device
}
