package com.turink.toys.directbridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

/** 사용량의 저장, 다시 켠 뒤 이어 세기, 날짜 경계, 그래프로 나누기를 확인한다. */
class UsageLedgerTest {
    private val store = FakeUsageStore()
    private val clock = TestClock("2026-12-24T14:20:00")
    private val mac = "mac:a8:bb:cc:00:00:01"

    private fun UsageLedger.used(key: String = mac) = today.value!!.of(key)

    @Test
    fun continuesTodaysCountAfterRestart() {
        clock.ledger(store).apply {
            add(mac, Traffic(100, 20))
            flush()
        }
        clock.set("2026-12-24T18:00:00")
        val again = clock.ledger(store)
        assertEquals(Traffic(100, 20), again.used())
        again.add(mac, Traffic(5, 0))
        again.publish()
        assertEquals(Traffic(105, 20), again.used())
        assertEquals(Traffic(100, 20), again.today.value!!.hours[14])
        assertEquals(Traffic(5, 0), again.today.value!!.hours[18])
    }

    @Test
    fun startsFromZeroAfterMidnightAndKeepsYesterday() {
        clock.set("2026-12-24T23:59:59")
        val ledger = clock.ledger(store)
        ledger.add(mac, Traffic(100, 0))
        ledger.publish()
        clock.set("2026-12-25T00:00:00")
        ledger.refresh()
        assertEquals(LocalDate.of(2026, 12, 25), ledger.today.value!!.date)
        assertTrue(ledger.used().isEmpty)
        ledger.add(mac, Traffic(7, 0))
        ledger.publish()
        assertEquals(Traffic(7, 0), ledger.used())

        val rows = ledger.read(LocalDate.of(2026, 12, 24), LocalDate.of(2026, 12, 26))
        val zone = clock.zone
        assertEquals(listOf(Traffic(100, 0), Traffic(7, 0)), UsageSeries.daily(rows, LocalDate.of(2026, 12, 25), 2, zone))
        assertEquals(Traffic(100, 0), UsageSeries.hourly(rows, LocalDate.of(2026, 12, 24), zone)[23])
        assertEquals(Traffic(7, 0), UsageSeries.hourly(rows, LocalDate.of(2026, 12, 25), zone)[0])
    }

    @Test
    fun midnightFollowsThePhonesZone() {
        // 시 경계가 UTC와 30분 어긋난 곳에서도 현지 시각으로 나눈다.
        clock.zone = ZoneId.of("Asia/Kolkata")
        clock.set("2026-12-24T23:45:00")
        val ledger = clock.ledger(store)
        assertEquals(clock.at("2026-12-24T23:00:00"), ledger.add(mac, Traffic(1, 0)))
        clock.set("2026-12-25T00:10:00")
        ledger.refresh()
        assertTrue(ledger.used().isEmpty)
        assertEquals(clock.at("2026-12-25T00:00:00"), ledger.add(mac, Traffic(1, 0)))
    }

    @Test
    fun changingTheZoneRecountsToday() {
        clock.set("2026-12-24T08:00:00")
        val ledger = clock.ledger(store)
        ledger.add(mac, Traffic(9, 0))
        ledger.publish()
        assertEquals(9, ledger.used().cellular)
        // 서울의 24일 8시는 런던의 23일이다. 런던 날짜로 오늘은 23일이고 그 양이 그대로 들어간다.
        clock.zone = ZoneId.of("Europe/London")
        ledger.refresh()
        assertEquals(LocalDate.of(2026, 12, 23), ledger.today.value!!.date)
        assertEquals(9, ledger.used().cellular)
    }

    @Test
    fun aRepeatedHourWhenSummerTimeEndsIsAddedToTheSameSlot() {
        clock.zone = ZoneId.of("America/New_York")
        clock.set("2026-11-01T01:30:00")
        val ledger = clock.ledger(store)
        val first = ledger.add(mac, Traffic(1, 0))
        clock.now += 3_600_000
        val second = ledger.add(mac, Traffic(2, 0))
        assertEquals(3_600_000, second - first)
        ledger.publish()
        assertEquals(Traffic(3, 0), ledger.today.value!!.hours[1])
        val date = LocalDate.of(2026, 11, 1)
        assertEquals(Traffic(3, 0), UsageSeries.hourly(ledger.read(date, date.plusDays(1)), date, clock.zone)[1])
    }

    @Test
    fun keepsWhatItCouldNotSave() {
        val ledger = clock.ledger(store)
        ledger.add(mac, Traffic(10, 0))
        store.failing = true
        assertThrows(IllegalStateException::class.java) { ledger.flush() }
        assertTrue(store.rows.isEmpty())
        store.failing = false
        ledger.add(mac, Traffic(1, 0))
        ledger.flush()
        ledger.flush()
        assertEquals(listOf(Traffic(11, 0)), store.rows.values.toList())
        ledger.publish()
        assertEquals(Traffic(11, 0), ledger.used())
    }

    @Test
    fun readsUnsavedAndSavedTogether() {
        val ledger = clock.ledger(store)
        ledger.add(mac, Traffic(10, 0))
        ledger.flush()
        ledger.add(mac, Traffic(3, 4))
        val date = LocalDate.of(2026, 12, 24)
        assertEquals(Traffic(13, 4), ledger.read(date, date.plusDays(1)).single().traffic)
    }

    @Test
    fun keepsOneYear() {
        store.add(listOf(
            UsageRow(clock.at("2025-12-23T23:00:00"), "mac:old", Traffic(1, 0)),
            UsageRow(clock.at("2025-12-24T00:00:00"), mac, Traffic(2, 0)),
        ))
        val ledger = clock.ledger(store)
        ledger.remember(UsageDevice("mac:old", "Old", DeviceKind.PHONE))
        ledger.remember(UsageDevice(mac, "MacBook", DeviceKind.COMPUTER))
        ledger.prune()
        assertEquals(listOf(Traffic(2, 0)), store.rows.values.toList())
        assertEquals(LocalDate.of(2025, 12, 24), ledger.firstDate())
        assertEquals(setOf(mac), ledger.devices().keys)
    }

    @Test
    fun remembersTheLastKnownNameOfADevice() {
        val ledger = clock.ledger(store)
        ledger.remember(UsageDevice(mac, "MacBook", DeviceKind.COMPUTER))
        ledger.remember(UsageDevice(mac, null, DeviceKind.OTHER))
        assertEquals(UsageDevice(mac, "MacBook", DeviceKind.COMPUTER), clock.ledger(store).devices()[mac])
    }

    @Test
    fun splitsByDeviceWithTheUnidentifiedLast() {
        val hour = clock.at("2026-12-24T10:00:00")
        val rows = listOf(
            UsageRow(hour, "a", Traffic(1, 1)), UsageRow(hour + 3_600_000, "a", Traffic(1, 0)),
            UsageRow(hour, "b", Traffic(10, 0)), UsageRow(hour, UsageLedger.UNKNOWN, Traffic(99, 0)),
        )
        assertEquals(listOf("b" to Traffic(10, 0), "a" to Traffic(2, 1), UsageLedger.UNKNOWN to Traffic(99, 0)), UsageSeries.byDevice(rows))
        val day = UsageSeries.hourly(rows, LocalDate.of(2026, 12, 24), clock.zone, "a")
        assertEquals(24, day.size)
        assertEquals(Traffic(1, 1), day[10])
        assertEquals(Traffic(1, 0), day[11])
        assertEquals(3, day.sumOf { it.total })
    }

    @Test
    fun hasNoFirstDateWithoutRecords() {
        assertNull(clock.ledger(store).firstDate())
    }

    @Test
    fun writesSizesInTheUnitOfTheLimit() {
        assertEquals("0 B", SizeText.short(0))
        assertEquals("999 B", SizeText.short(999))
        assertEquals("35 KB", SizeText.short(35_200))
        assertEquals("8.4 MB", SizeText.short(8_400_000))
        assertEquals("320 MB", SizeText.short(320_400_000))
        assertEquals("1.24 GB", SizeText.short(1_238_000_000))
        assertEquals("1.00 GB", SizeText.short(999_700_000))
        assertEquals("12.4 GB", SizeText.short(12_400_000_000))
        assertEquals("2 GB", SizeText.exact(2 * SizeText.GB))
        assertEquals("1.5 GB", SizeText.exact(1_500_000_000))
        assertEquals("500 MB", SizeText.exact(500 * SizeText.MB))
    }

    @Test
    fun readsTheLimitTheUserTypes() {
        assertEquals(1_500_000_000L, SizeText.parseGb("1.5"))
        assertEquals(1_500_000_000L, SizeText.parseGb(" 1,5 "))
        assertEquals(500_000_000L, SizeText.parseGb(".5"))
        listOf("", "0", "-1", "abc", "0.0001", "10000").forEach { assertNull(it, SizeText.parseGb(it)) }
        assertEquals("0.5", SizeText.toGb(500 * SizeText.MB))
        assertEquals(500 * SizeText.MB, SizeText.parseGb(SizeText.toGb(500 * SizeText.MB)))
    }

    @Test
    fun axisCoversTheHighestBarWithRoundSteps() {
        assertEquals(listOf(500 * SizeText.MB, SizeText.GB, 1_500 * SizeText.MB), UsageAxis.ticks(1_240 * SizeText.MB))
        assertEquals(listOf(SizeText.GB, 2 * SizeText.GB), UsageAxis.ticks(2 * SizeText.GB))
        listOf(0L, 1L, 7_000_000L, 999_999_999L, 73 * SizeText.GB).forEach { max ->
            val ticks = UsageAxis.ticks(max)
            assertTrue(ticks.last() >= max && ticks.size in 1..3)
        }
    }
}
