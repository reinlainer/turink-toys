package com.turink.toys.directbridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream

/** Bonjour 응답에서 기기 이름을 읽고, 그룹 기기 목록·이름·사용량을 한 기기로 잇는지 확인한다. */
class DevicesTest {

    /** 시험용 응답 메시지. 이름은 라벨로 쓰고, ptr(x)는 앞서 쓴 이름의 위치를 가리키는 압축 포인터다. */
    private class Response {
        private val out = ByteArrayOutputStream()
        private var count = 0

        fun name(labels: List<String>, pointer: Int? = null): ByteArray {
            val b = ByteArrayOutputStream()
            labels.forEach { val bytes = it.toByteArray(Charsets.UTF_8); b.write(bytes.size); b.write(bytes) }
            if (pointer != null) { b.write(0xC0 or (pointer shr 8)); b.write(pointer and 0xFF) } else b.write(0)
            return b.toByteArray()
        }

        /** 레코드를 더하고, 레코드 이름이 시작하는 위치(헤더 12바이트 포함)를 돌려준다. */
        fun record(owner: ByteArray, type: Int, rdata: ByteArray): Int {
            val at = 12 + out.size()
            out.write(owner)
            out.write(byteArrayOf(0, type.toByte(), 0, 1, 0, 0, 0, 120, (rdata.size shr 8).toByte(), rdata.size.toByte()))
            out.write(rdata)
            count++
            return at
        }

        fun bytes(): ByteArray = byteArrayOf(0, 0, 0x84.toByte(), 0, 0, 0, 0, count.toByte(), 0, 0, 0, 0) + out.toByteArray()
    }

    private fun txt(vararg items: String): ByteArray {
        val b = ByteArrayOutputStream()
        items.forEach { val bytes = it.toByteArray(); b.write(bytes.size); b.write(bytes) }
        return b.toByteArray()
    }

    @Test
    fun readsTheNameAnIPadAnnounces() {
        val r = Response()
        val svc = r.record(r.name(listOf("_companion-link", "_tcp", "local")), Dns.TYPE_PTR, r.name(listOf("홍길동의 iPad"), 12))
        r.record(r.name(listOf("홍길동의 iPad", "_device-info"), svc + "_companion-link".length + 1), Dns.TYPE_TXT, txt("model=iPad13,4", "osxvers=24"))
        val records = Dns.parse(r.bytes())!!
        val found = DeviceIdentity.from(records)!!
        assertEquals("홍길동의 iPad", found.name)
        assertEquals(DeviceKind.TABLET, found.kind)
    }

    @Test
    fun prefersAirPlayNameOverHostNameAndStripsRaopPrefix() {
        val r = Response()
        r.record(r.name(listOf("5", "49", "168", "192", "in-addr", "arpa")), Dns.TYPE_PTR, r.name(listOf("Johns-MacBook-Pro", "local")))
        r.record(r.name(listOf("_raop", "_tcp", "local")), Dns.TYPE_PTR, r.name(listOf("A1B2C3D4E5F6@John’s MacBook Pro", "_raop", "_tcp", "local")))
        val found = DeviceIdentity.from(Dns.parse(r.bytes())!!)!!
        assertEquals("John’s MacBook Pro", found.name)
        assertEquals(DeviceKind.COMPUTER, found.kind)
    }

    @Test
    fun fallsBackToTheHostName() {
        val r = Response()
        r.record(r.name(listOf("5", "49", "168", "192", "in-addr", "arpa")), Dns.TYPE_PTR, r.name(listOf("Johns-MacBook-Pro", "local")))
        assertEquals(FoundName("Johns MacBook Pro", DeviceKind.COMPUTER), DeviceIdentity.from(Dns.parse(r.bytes())!!))
    }

    @Test
    fun rejectsQueriesAndBrokenMessages() {
        val query = Dns.query(7, listOf("_airplay", "_tcp", "local"), Dns.TYPE_PTR)
        assertNull(Dns.parse(query))
        val loop = byteArrayOf(0, 0, 0x84.toByte(), 0, 0, 0, 0, 1, 0, 0, 0, 0, 0xC0.toByte(), 12)
        assertNull(Dns.parse(loop))
        assertNull(Dns.parse(byteArrayOf(0, 0, 0x84.toByte(), 0, 0, 0, 0, 1)))
    }

    @Test
    fun buildsReverseNames() {
        assertEquals(listOf("23", "49", "168", "192", "in-addr", "arpa"), Dns.reverseName("192.168.49.23"))
        assertNull(Dns.reverseName("fe80::1"))
    }

    @Test
    fun mergesNamesAndUsageByIp() {
        val clients = listOf(
            GroupClient("A8:BB:CC:00:00:01", "", "192.168.49.10"),
            GroupClient("02:00:00:00:00:00", null, "192.168.49.11"),
            GroupClient("ee:00:00:00:00:02", "Galaxy Tab", null, DeviceKind.TABLET),
        )
        val found = mapOf("192.168.49.10" to FoundName("MacBook Air", DeviceKind.COMPUTER))
        val usage = mapOf("192.168.49.10" to 1000L, "192.168.49.11" to 5L)
        val devices = Devices.merge(clients, found, usage) { null }

        assertEquals(listOf("mac:a8:bb:cc:00:00:01", "ip:192.168.49.11", "mac:ee:00:00:00:00:02"), devices.map { it.key })
        assertEquals("MacBook Air", devices[0].autoName)
        assertEquals(1000L, devices[0].bytes)
        assertFalse(devices[0].privateAddress)
        // 감춘 주소는 모르는 것으로 보고 IP로 기억한다.
        assertNull(devices[1].address)
        assertFalse(devices[1].stableKey)
        assertNull(devices[1].autoName)
        // Wi-Fi Direct로 붙은 기기는 그룹이 알려 준 이름을 쓰고, IP를 모르면 사용량을 나누지 않는다.
        assertEquals("Galaxy Tab", devices[2].autoName)
        assertNull(devices[2].bytes)
        assertTrue(devices[2].privateAddress)
    }

    @Test
    fun guessesTheIpOnlyWhenItIsUnambiguous() {
        val one = Devices.merge(listOf(GroupClient("aa:00:00:00:00:01", null, null)), emptyMap(), mapOf("192.168.49.20" to 7L)) { null }
        assertEquals("192.168.49.20", one.single().ip)
        assertEquals(7L, one.single().bytes)

        val two = Devices.merge(
            listOf(GroupClient("aa:00:00:00:00:01", null, null), GroupClient("aa:00:00:00:00:02", null, null)),
            emptyMap(), mapOf("192.168.49.20" to 7L),
        ) { null }
        assertTrue(two.all { it.ip == null && it.bytes == null })
    }

    @Test
    fun usesRememberedNameWhenTheDeviceDoesNotAnswer() {
        val remembered = FoundName("거실 iPad", DeviceKind.TABLET)
        val devices = Devices.merge(listOf(GroupClient("aa:00:00:00:00:01", null, "192.168.49.3")), emptyMap(), emptyMap()) {
            if (it == "mac:aa:00:00:00:00:01") remembered else null
        }
        assertEquals("거실 iPad", devices.single().autoName)
        assertEquals(DeviceKind.TABLET, devices.single().kind)
    }

    @Test
    fun numbersUnnamedDevicesOnlyWhenThereAreSeveral() {
        fun device(key: String, auto: String? = null) = ConnectedDevice(key, null, null, auto, DeviceKind.OTHER, null)
        val single = Devices.displayNames(listOf(device("a"), device("b", "Mac")), emptyMap(), "새 기기", "새 기기 {n}")
        assertEquals(mapOf("a" to "새 기기", "b" to "Mac"), single)

        val several = Devices.displayNames(listOf(device("a"), device("b"), device("c")), mapOf("b" to "작업용 Mac"), "새 기기", "새 기기 {n}")
        assertEquals(mapOf("a" to "새 기기 1", "b" to "작업용 Mac", "c" to "새 기기 2"), several)
    }

    @Test
    fun readsWpsDeviceCategories() {
        assertEquals(DeviceKind.PHONE, Devices.kindOfWps("10-0050F204-5"))
        assertEquals(DeviceKind.COMPUTER, Devices.kindOfWps("1-0050F204-1"))
        assertEquals(DeviceKind.OTHER, Devices.kindOfWps(null))
    }
}
