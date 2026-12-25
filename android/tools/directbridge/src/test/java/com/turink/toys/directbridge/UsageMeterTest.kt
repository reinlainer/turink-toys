package com.turink.toys.directbridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.Closeable
import java.time.LocalDate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/** IP별로 센 양이 맞는 기기의 몫이 되는지, 한도의 판정이 맞는지 확인한다. */
class UsageMeterTest {
    private class Conn : Closeable {
        @Volatile var closed = false
        override fun close() { closed = true }
    }

    private val store = FakeUsageStore()
    private val clock = TestClock("2026-12-24T14:20:00")
    private val ledger = clock.ledger(store)
    private val links = ClientLinks()
    private var rules = LimitRules()
    private var held = emptySet<String>()
    private val meter = UsageMeter(links, ledger, { rules }) { held }
    private val a = "mac:aa"
    private val b = "mac:bb"
    private val ip = "192.168.49.10"

    private fun used(key: String) = ledger.today.value!!.of(key)
    private val unknown get() = used(UsageLedger.UNKNOWN)

    @Test
    fun usageBeforeTheDeviceIsKnownMovesToIt() {
        links.open(ip, Conn()).add(100, true)
        meter.tick()
        // 구분하지 못한 동안에도 합계에서 빠지지 않는다.
        assertEquals(Traffic(100, 0), unknown)
        clock.set("2026-12-24T15:00:01")
        links.open(ip, Conn()).add(5, false)
        meter.tick()
        meter.update(listOf(device(a, ip)))
        assertEquals(Traffic(100, 5), used(a))
        assertTrue(unknown.isEmpty)
        assertEquals(Traffic(100, 0), ledger.today.value!!.hours[14])
        assertEquals(Traffic(0, 5), ledger.today.value!!.hours[15])
    }

    @Test
    fun usageMovedAfterMidnightStaysOnTheDayItWasUsed() {
        clock.set("2026-12-24T23:59:59")
        links.open(ip, Conn()).add(100, true)
        meter.tick()
        clock.set("2026-12-25T00:00:02")
        meter.update(listOf(device(a, ip)))
        assertTrue(used(a).isEmpty)
        assertTrue(unknown.isEmpty)
        val eve = LocalDate.of(2026, 12, 24)
        assertEquals(listOf(a to Traffic(100, 0)), UsageSeries.byDevice(ledger.read(eve, eve.plusDays(1))))
    }

    @Test
    fun anotherDeviceTakingTheIpDoesNotInheritUsage() {
        val old = links.open(ip, Conn())
        meter.update(listOf(device(a, ip)))
        old.add(100, true)
        // 센 양을 꺼내기 전에 주인이 바뀌어도 앞 기기의 몫이다.
        meter.update(listOf(device(b, ip)))
        assertEquals(100, used(a).cellular)
        val fresh = links.open(ip, Conn())
        assertNotSame(old, fresh)
        old.add(7, true)
        fresh.add(30, true)
        meter.tick()
        assertEquals(107, used(a).cellular)
        assertEquals(30, used(b).cellular)
    }

    @Test
    fun aDeviceThatLeftKeepsItsBlockOnlyForItself() {
        rules = LimitRules(devices = mapOf(a to DeviceLimit.Bytes(100)))
        val conn = Conn()
        links.open(ip, conn).add(100, true)
        meter.update(listOf(device(a, ip)))
        assertTrue(conn.closed)
        assertEquals(setOf(a), meter.blocked)
        meter.update(emptyList())
        val next = Conn()
        val link = links.open(ip, next)
        meter.update(listOf(device(b, ip)))
        assertFalse(link.blocked)
        assertFalse(next.closed)
        // 막혔던 기기가 다른 IP로 돌아오면 첫 통신부터 막는다.
        val back = Conn()
        val again = links.open("192.168.49.77", back)
        meter.update(listOf(device(b, ip), device(a, "192.168.49.77")))
        assertTrue(again.blocked)
        assertTrue(back.closed)
        assertFalse(next.closed)
    }

    @Test
    fun usageOfAnUnidentifiedDeviceThatLeftIsNotGivenToTheOneThatStayed() {
        // Android 14 이하: 기기 둘의 IP를 모르고, 한쪽만 데이터를 쓴다.
        links.open(ip, Conn()).add(100, true)
        meter.update(listOf(device(a, null), device(b, null)))
        meter.tick()
        assertEquals(100, unknown.cellular)
        // 한쪽이 떠나면 남은 기기의 것으로 짐작하기 쉽지만, 떠난 기기가 쓴 양일 수 있다.
        meter.update(listOf(device(a, ip)))
        assertEquals(100, unknown.cellular)
        assertTrue(used(a).isEmpty)
        links.open(ip, Conn()).add(5, true)
        meter.tick()
        assertEquals(5, used(a).cellular)
    }

    @Test
    fun aWithdrawnGuessCountsAsUnidentified() {
        val link = links.open(ip, Conn())
        meter.update(listOf(device(a, ip)))
        link.add(10, true)
        meter.update(listOf(device(a, null), device(b, null)))
        link.add(20, true)
        meter.tick()
        assertEquals(10, used(a).cellular)
        assertEquals(20, unknown.cellular)
    }

    @Test
    fun twoDevicesOnOneIpAreNotGuessed() {
        links.open(ip, Conn()).add(10, true)
        meter.update(listOf(device(a, ip), device(b, ip)))
        assertEquals(10, unknown.cellular)
    }

    @Test
    fun concurrentTrafficIsNeitherLostNorCountedTwice() {
        // 여러 연결이 세는 동안 꺼내기와 주인 바뀜이 겹쳐도 합계가 정확히 맞아야 한다.
        val writers = 8
        val rounds = 60_000
        val go = CountDownLatch(1)
        val done = AtomicBoolean(false)
        val threads = (0 until writers).map { n ->
            thread {
                go.await()
                var conn = Conn()
                var link = links.open(ip, conn)
                repeat(rounds) { i ->
                    if (i % 500 == 499) {
                        link.untrack(conn)
                        conn = Conn()
                        link = links.open(ip, conn)
                    }
                    link.add(1, viaCellular = (i + n) % 3 != 0)
                }
                link.untrack(conn)
            }
        }
        val reader = thread {
            go.await()
            var turn = 0
            while (!done.get()) {
                meter.tick()
                if (++turn % 3 == 0) meter.update(listOf(device(if (turn % 2 == 0) a else b, ip)))
                if (turn % 5 == 0) ledger.flush()
            }
        }
        go.countDown()
        threads.forEach { it.join() }
        done.set(true)
        reader.join()
        meter.tick()
        ledger.flush()
        val total = ledger.today.value!!.total
        assertEquals(writers.toLong() * rounds, total.total)
        assertEquals((0 until writers).sumOf { n -> (0 until rounds).count { (it + n) % 3 != 0 } }.toLong(), total.cellular)
        assertEquals(total, store.rows.values.fold(Traffic(), Traffic::plus))
        // 끝난 통신은 치워져 쌓이지 않는다.
        assertTrue(links.retired().isEmpty())
    }

    @Test
    fun onlyMobileDataCountsTowardTheLimit() {
        rules = LimitRules(default = 100)
        val link = links.open(ip, Conn())
        meter.update(listOf(device(a, ip)))
        link.add(1_000, false)
        link.add(99, true)
        meter.tick()
        assertFalse(link.blocked)
        link.add(1, true)
        meter.tick()
        assertTrue(link.blocked)
    }

    @Test
    fun theBlockSurvivesARestartOfTheApp() {
        rules = LimitRules(devices = mapOf(a to DeviceLimit.Bytes(100)))
        links.open(ip, Conn()).add(150, true)
        meter.update(listOf(device(a, ip)))
        ledger.flush()

        val newLinks = ClientLinks()
        val again = UsageMeter(newLinks, clock.ledger(store), { rules }) { held }
        val conn = Conn()
        val link = newLinks.open(ip, conn)
        again.update(listOf(device(a, ip)))
        assertTrue(link.blocked)
        assertTrue(conn.closed)
    }

    @Test
    fun midnightEndsTheBlockAndTheLift() {
        rules = LimitRules(default = 100)
        val link = links.open(ip, Conn())
        meter.update(listOf(device(a, ip)))
        link.add(100, true)
        meter.tick()
        assertTrue(link.blocked)
        rules = rules.copy(lifted = mapOf(a to LocalDate.of(2026, 12, 24)))
        meter.tick()
        assertFalse(link.blocked)
        assertTrue(meter.blocked.isEmpty())

        clock.set("2026-12-25T00:00:00")
        meter.tick()
        assertFalse(link.blocked)
        // 어제의 해제는 오늘 한도에 듣지 않는다.
        link.add(100, true)
        meter.tick()
        assertTrue(link.blocked)
        clock.set("2026-12-26T00:00:00")
        meter.tick()
        assertFalse(link.blocked)
    }

    @Test
    fun eachDeviceCanFollowTheDefaultOrItsOwnLimit() {
        val rules = LimitRules(default = 100, devices = mapOf("none" to DeviceLimit.None, "own" to DeviceLimit.Bytes(300)))
        val used = listOf("plain", "none", "own").associateWith { Traffic(200, 0) }
        val today = UsageToday(LocalDate.of(2026, 12, 24), used)
        assertEquals(listOf(true, false, false), used.keys.map { rules.isBlocked(it, today) })
        assertEquals(listOf(100L, null, 300L), used.keys.map { rules.limitOf(it) })
        assertFalse(LimitRules().isBlocked("plain", today))
    }

    @Test
    fun closesAConnectionThatArrivesWhileBlocking() {
        val link = links.open(ip, Conn())
        link.refuse(Refusal.LIMIT)
        val late = Conn()
        link.track(late)
        assertTrue(late.closed)
    }

    @Test
    fun aHeldDeviceStaysBlockedOnItsNewIpAndTheOldIpIsFree() {
        meter.update(listOf(device(a, ip)))
        held = setOf(a)
        val left = Conn()
        links.open(ip, left)
        meter.disconnect(a)
        assertTrue(left.closed)
        // 끊긴 기기가 다른 IP로 다시 붙고, 앞의 IP는 다른 기기가 받았다.
        val newIp = "192.168.49.20"
        meter.update(listOf(device(a, newIp), device(b, ip)))
        assertEquals(null, links.open(ip, Conn()).refusal)
        val again = links.open(newIp, Conn())
        meter.tick()
        assertEquals(Refusal.HOLD, again.refusal)
        assertEquals(listOf(null), links.current().filter { it.ip == ip }.map { it.refusal })
    }

    @Test
    fun disconnectingWithoutARestrictionOnlyClosesWhatIsOpen() {
        meter.update(listOf(device(a, ip)))
        val open = Conn()
        // 아직 옮겨 적기 전이라 주인이 없는 통신도 끊는다.
        val link = links.open(ip, open)
        meter.disconnect(a)
        assertTrue(open.closed)
        val next = Conn()
        link.track(next)
        assertFalse(next.closed)
    }

    @Test
    fun theLimitTakesOverWhenTheHoldEnds() {
        rules = LimitRules(default = 100)
        held = setOf(a)
        val link = links.open(ip, Conn())
        link.add(100, true)
        meter.update(listOf(device(a, ip)))
        assertEquals(Refusal.HOLD, link.refusal)
        held = emptySet()
        meter.tick()
        assertEquals(Refusal.LIMIT, link.refusal)
    }

    @Test
    fun aHoldWorksEvenWhenTheRecordsCannotBeRead() {
        val broken = object : UsageStore by store {
            override fun read(from: Long, until: Long): List<UsageRow> = throw IllegalStateException("읽기 실패")
        }
        val meter = UsageMeter(links, UsageLedger(broken, { clock.now }, { clock.zone }), { rules }) { held }
        runCatching { meter.update(listOf(device(a, ip))) }
        held = setOf(a)
        val open = Conn()
        links.open(ip, open)
        meter.disconnect(a)
        assertTrue(open.closed)
    }
}
