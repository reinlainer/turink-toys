package com.turink.toys.directbridge

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.DataInputStream
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

/**
 * 하루 한도의 차단과 해제를 실제 소켓으로 확인한다. 시험은 모두 루프백으로 연결하므로,
 * 연결마다 쓰는 포트로 어느 기기인지 정해 서로 다른 IP에서 온 것처럼 센다.
 */
class UsageLimitServerTest {
    private val loopback = InetAddress.getLoopbackAddress()
    private val store = FakeUsageStore()
    private val clock = TestClock("2026-12-24T14:20:00")
    private val ledger = clock.ledger(store)
    private val ipOfPort = ConcurrentHashMap<Int, String>()
    @Volatile private var internet = InternetSource.CELLULAR
    @Volatile private var onInternetRead: () -> Unit = {}
    @Volatile private var held = emptySet<String>()
    @Volatile private var rules = LimitRules(devices = mapOf(A to DeviceLimit.Bytes(LIMIT)))
    private lateinit var server: BridgeServer
    private lateinit var meter: UsageMeter
    private lateinit var echo: ServerSocket
    private lateinit var endless: ServerSocket
    private lateinit var udpEcho: DatagramSocket
    private var port = 0

    @Before
    fun setUp() {
        echo = serve { s -> s.getInputStream().copyTo(s.getOutputStream()) }
        // 끝나지 않는 큰 내려받기
        endless = serve { s ->
            val block = ByteArray(16 * 1024)
            while (true) s.getOutputStream().write(block)
        }
        udpEcho = DatagramSocket(0, loopback)
        thread(isDaemon = true) {
            val buf = ByteArray(2048)
            while (!udpEcho.isClosed) {
                val p = DatagramPacket(buf, buf.size)
                try { udpEcho.receive(p); udpEcho.send(p) } catch (e: IOException) { break }
            }
        }
        open()
    }

    private fun open() {
        server = BridgeServer(0, testPages(), { internet.also { onInternetRead() } }) { ipOfPort[it.port] }
        meter = UsageMeter(server.links, ledger, { rules }) { held }
        server.listenAddress = InetAddress.getLoopbackAddress()
        server.start()
        port = server.boundPort
        meter.update(listOf(device(A, IP_A), device(B, IP_B)))
    }

    @After
    fun tearDown() {
        server.stop()
        echo.close()
        endless.close()
        udpEcho.close()
    }

    private fun serve(work: (Socket) -> Unit): ServerSocket {
        val s = ServerSocket(0, 50, loopback)
        thread(isDaemon = true) {
            while (!s.isClosed) {
                val c = try { s.accept() } catch (e: IOException) { break }
                thread(isDaemon = true) { try { c.use(work) } catch (e: IOException) { } }
            }
        }
        return s
    }

    /** [ip]에서 온 것으로 셀 연결. */
    private fun connect(ip: String): Socket = Socket().apply {
        bind(InetSocketAddress(loopback, 0))
        ipOfPort[localPort] = ip
        soTimeout = 5000
        connect(InetSocketAddress(loopback, this@UsageLimitServerTest.port))
    }

    private fun portBytes(p: Int) = byteArrayOf((p shr 8).toByte(), p.toByte())

    /** SOCKS5로 요청하고 (응답 코드, 응답의 포트)를 돌려준다. */
    private fun Socket.socks(command: Int, target: Int): Pair<Int, Int> {
        val input = DataInputStream(getInputStream())
        getOutputStream().write(byteArrayOf(5, 1, 0))
        assertEquals(5, input.readUnsignedByte()); assertEquals(0, input.readUnsignedByte())
        getOutputStream().write(byteArrayOf(5, command.toByte(), 0, 1, 127, 0, 0, 1) + portBytes(target))
        val reply = ByteArray(10).also { input.readFully(it) }
        return reply[1].toInt() to (((reply[8].toInt() and 0xFF) shl 8) or (reply[9].toInt() and 0xFF))
    }

    private fun Socket.httpConnect(target: Int): String {
        getOutputStream().write("CONNECT 127.0.0.1:$target HTTP/1.1\r\n\r\n".toByteArray())
        val head = StringBuilder()
        while (!head.endsWith("\r\n\r\n")) {
            val c = getInputStream().read()
            if (c < 0) break
            head.append(c.toChar())
        }
        return head.toString().substringBefore("\r\n")
    }

    private fun Socket.echoes(text: String): Boolean = try {
        getOutputStream().write(text.toByteArray())
        val got = ByteArray(text.length)
        DataInputStream(getInputStream()).readFully(got)
        text == String(got)
    } catch (e: IOException) {
        false
    }

    private fun udpSend(udp: DatagramSocket, relayPort: Int) {
        val payload = byteArrayOf(0, 0, 0, 1, 127, 0, 0, 1) + portBytes(udpEcho.localPort) + "ping".toByteArray()
        udp.send(DatagramPacket(payload, payload.size, loopback, relayPort))
    }

    private fun udpAnswered(udp: DatagramSocket, relayPort: Int): Boolean {
        udpSend(udp, relayPort)
        return try {
            udp.receive(DatagramPacket(ByteArray(2048), 2048))
            true
        } catch (e: SocketTimeoutException) {
            false
        }
    }

    /** 한도를 채우는 양을 A로 보내고 판정한다. */
    private fun useUpA() {
        connect(IP_A).use { s ->
            assertEquals(0, s.socks(1, echo.localPort).first)
            val block = ByteArray(LIMIT.toInt()) { 7 }
            thread(isDaemon = true) { s.getOutputStream().write(block) }
            assertArrayEquals(block, ByteArray(block.size).also { DataInputStream(s.getInputStream()).readFully(it) })
        }
        tickUntil { A in meter.blocked }
    }

    private fun tickUntil(what: () -> Boolean) {
        val deadline = System.currentTimeMillis() + 5000
        while (System.currentTimeMillis() < deadline) {
            meter.tick()
            if (what()) return
            Thread.sleep(10)
        }
        throw AssertionError("기다려도 바뀌지 않았어요")
    }

    /** 상대가 닫을 때까지 읽는다. 읽은 바이트 수. */
    private fun Socket.drain(): Long {
        var n = 0L
        val buf = ByteArray(64 * 1024)
        try {
            while (true) { val r = getInputStream().read(buf); if (r < 0) break; n += r }
        } catch (e: SocketTimeoutException) {
            throw AssertionError("연결이 닫히지 않았어요")
        } catch (e: IOException) {
        }
        return n
    }

    @Test
    fun aDownloadInProgressIsCutAtTheLimit() {
        listOf<(Socket) -> Unit>(
            { assertEquals(0, it.socks(1, endless.localPort).first) },
            { assertTrue(it.httpConnect(endless.localPort).contains(" 200 ")) },
        ).forEachIndexed { i, request ->
            // 두 번째는 다음 날로 옮겨 새 한도로 시험한다.
            clock.set("2026-12-${24 + i}T14:20:00")
            meter.tick()
            connect(IP_A).use { s ->
                request(s)
                var got = 0L
                val reader = thread { got = s.drain() }
                tickUntil { A in meter.blocked }
                reader.join(5000)
                assertFalse("내려받기가 계속돼요", reader.isAlive)
                assertTrue("$got", got > 0)
            }
            // 끊기는 동안 받은 양이 다음 날로 넘어가지 않게, 연결이 끝난 뒤 한 번 더 센다.
            tickUntil { server.links.current().all { it.idle } }
            meter.tick()
        }
    }

    @Test
    fun newRequestsAreRefusedWithAReason() {
        useUpA()
        connect(IP_A).use { assertEquals(2, it.socks(1, echo.localPort).first) }
        connect(IP_A).use { assertEquals(2, it.socks(3, 0).first) }
        connect(IP_A).use { assertEquals("HTTP/1.1 403 Forbidden", it.httpConnect(echo.localPort)) }
        connect(IP_A).use { s ->
            s.getOutputStream().write("GET http://127.0.0.1:${echo.localPort}/ HTTP/1.1\r\nHost: x\r\n\r\n".toByteArray())
            val page = s.getInputStream().readBytes().toString(Charsets.UTF_8)
            assertTrue(page, page.startsWith("HTTP/1.1 403 Forbidden"))
            assertTrue(page, "오늘 한도" in page && "&lt;내일&gt; 다시" in page)
        }
    }

    @Test
    fun udpRelayStopsAtTheLimit() {
        connect(IP_A).use { control ->
            val (code, relayPort) = control.socks(3, 0)
            assertEquals(0, code)
            DatagramSocket(0, loopback).use { udp ->
                udp.soTimeout = 3000
                assertTrue(udpAnswered(udp, relayPort))
                tickUntil { ledger.today.value!!.of(A).cellular == 8L }
                useUpA()
                control.drain()
                udp.soTimeout = 300
                assertFalse(udpAnswered(udp, relayPort))
            }
        }
    }

    @Test
    fun otherDevicesKeepTheirConnections() {
        val tcp = connect(IP_B).also { assertEquals(0, it.socks(1, echo.localPort).first) }
        val https = connect(IP_B).also { assertTrue(it.httpConnect(echo.localPort).contains(" 200 ")) }
        val control = connect(IP_B)
        val relayPort = control.socks(3, 0).second
        DatagramSocket(0, loopback).use { udp ->
            udp.soTimeout = 3000
            assertTrue(tcp.echoes("before") && https.echoes("before") && udpAnswered(udp, relayPort))
            useUpA()
            assertTrue(tcp.echoes("after") && https.echoes("after") && udpAnswered(udp, relayPort))
            connect(IP_B).use { assertEquals(0, it.socks(1, echo.localPort).first) }
        }
        assertEquals(setOf(A), meter.blocked)
        listOf(tcp, https, control).forEach { it.close() }
    }

    @Test
    fun liftingLetsTheDeviceBackInForTheDay() {
        useUpA()
        rules = rules.copy(lifted = mapOf(A to LocalDate.of(2026, 12, 24)))
        meter.tick()
        connect(IP_A).use { s ->
            assertEquals(0, s.socks(1, echo.localPort).first)
            assertTrue(s.echoes("again"))
        }
    }

    @Test
    fun midnightLetsTheDeviceBackInWhileSharingStaysOn() {
        useUpA()
        clock.set("2026-12-25T00:00:00")
        meter.tick()
        connect(IP_A).use { s ->
            assertEquals(0, s.socks(1, echo.localPort).first)
            assertTrue(s.echoes("new day"))
        }
        tickUntil { ledger.today.value!!.of(A).cellular == 14L }
    }

    @Test
    fun restartingTheShareKeepsTheUsageAndTheBlock() {
        useUpA()
        val used = ledger.today.value!!.of(A)
        server.stop()
        assertTrue(server.awaitStopped(2000))
        meter.tick()
        ledger.flush()
        open()
        assertEquals(used, ledger.today.value!!.of(A))
        connect(IP_A).use { s ->
            // 새로 연 서버의 첫 연결은 기기를 알아본 뒤부터 막힌다.
            tickUntil { server.links.current().any { it.blocked } }
            s.drain()
        }
        connect(IP_A).use { assertEquals(2, it.socks(1, echo.localPort).first) }
    }

    @Test
    fun countsEveryByteAndSplitsByTheInternetOfTheConnection() {
        val cellular = connect(IP_A).also { it.socks(1, echo.localPort) }
        assertTrue(cellular.echoes("12345"))
        // 폰이 Wi-Fi로 옮겨도 이미 열린 연결은 모바일 데이터로 나간다.
        internet = InternetSource.WIFI
        assertTrue(cellular.echoes("12345"))
        connect(IP_A).use { it.socks(1, echo.localPort); assertTrue(it.echoes("123")) }
        cellular.close()
        tickUntil { ledger.today.value!!.of(A) == Traffic(20, 6) }
        assertTrue(ledger.today.value!!.of(UsageLedger.UNKNOWN).isEmpty)
        assertTrue(ledger.today.value!!.of(B).isEmpty)
    }

    @Test
    fun aConnectionOpenedWhileMovingToMobileDataCountsTowardTheLimit() {
        internet = InternetSource.WIFI
        onInternetRead = { internet = InternetSource.CELLULAR }
        connect(IP_A).use { it.socks(1, echo.localPort); assertTrue(it.echoes("12345")) }
        tickUntil { ledger.today.value!!.of(A) == Traffic(10, 0) }
    }

    /** TCP, HTTPS, UDP 연결을 하나씩 연다. 돌려주는 함수는 셋이 모두 살아 있는지, 모두 끊겼는지 확인한다. */
    private fun openAll(ip: String): (String) -> Boolean {
        val tcp = connect(ip).also { assertEquals(0, it.socks(1, echo.localPort).first) }
        val https = connect(ip).also { assertTrue(it.httpConnect(echo.localPort).contains(" 200 ")) }
        val control = connect(ip)
        val relayPort = control.socks(3, 0).second
        val udp = DatagramSocket(0, loopback).apply { soTimeout = 1000 }
        assertTrue(tcp.echoes("a") && https.echoes("a") && udpAnswered(udp, relayPort))
        return { text ->
            val alive = listOf(tcp.echoes(text), https.echoes(text), udpAnswered(udp, relayPort))
            assertEquals("일부만 끊겼어요 $alive", 1, alive.toSet().size)
            alive.first()
        }
    }

    @Test
    fun disconnectingClosesEveryConnectionOfThatDeviceOnly() {
        val a = openAll(IP_A)
        val b = openAll(IP_B)
        meter.disconnect(A)
        assertFalse(a("after"))
        assertTrue(b("after"))
        // 다시 접속하지 못하게 하지 않았으면 바로 새로 연결할 수 있다.
        connect(IP_A).use { assertEquals(0, it.socks(1, echo.localPort).first) }
    }

    @Test
    fun aHeldDeviceCannotReconnectUntilAllowed() {
        val b = openAll(IP_B)
        held = setOf(A)
        meter.disconnect(A)
        // 끊는 순간 통신이 없던 기기도 다음 판정부터 막는다.
        connect(IP_A).use { s -> tickUntil { server.links.current().any { it.refusal == Refusal.HOLD } }; s.drain() }
        connect(IP_A).use { assertEquals(2, it.socks(1, echo.localPort).first) }
        connect(IP_A).use { s ->
            s.getOutputStream().write("GET http://127.0.0.1:${echo.localPort}/ HTTP/1.1\r\nHost: x\r\n\r\n".toByteArray())
            assertTrue("접속 끊음" in s.getInputStream().readBytes().toString(Charsets.UTF_8))
        }
        assertTrue(b("still"))
        assertTrue("한도 알림과 섞이지 않아야 해요", meter.blocked.isEmpty())
        held = emptySet()
        meter.tick()
        connect(IP_A).use { s ->
            assertEquals(0, s.socks(1, echo.localPort).first)
            assertTrue(s.echoes("again"))
        }
    }

    private companion object {
        const val A = "mac:aa"
        const val B = "mac:bb"
        const val IP_A = "192.168.49.10"
        const val IP_B = "192.168.49.11"
        const val LIMIT = 200_000L
    }
}
