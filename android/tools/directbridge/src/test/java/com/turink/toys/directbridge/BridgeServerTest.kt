package com.turink.toys.directbridge

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.BufferedReader
import java.io.DataInputStream
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import kotlin.concurrent.thread

/** 한 포트에서 HTTP 프록시와 SOCKS5를 함께 받는지 확인한다. */
class BridgeServerTest {
    private lateinit var server: BridgeServer
    private lateinit var echo: ServerSocket
    private var port = 0
    private val loopback = InetAddress.getLoopbackAddress()

    @Before
    fun setUp() {
        echo = ServerSocket(0, 50, loopback)
        thread(isDaemon = true) {
            while (!echo.isClosed) {
                val s = try { echo.accept() } catch (e: Exception) { break }
                thread(isDaemon = true) { s.use { it.getInputStream().copyTo(it.getOutputStream()) } }
            }
        }
        server = BridgeServer(0, testPages())
        server.listenAddress = InetAddress.getLoopbackAddress()
        server.start()
        port = server.boundPort
    }

    @After
    fun tearDown() {
        server.stop()
        echo.close()
    }

    @Test
    fun httpConnectWorksOnTheSharedPort() {
        Socket(loopback, port).use { s ->
            s.soTimeout = 5000
            s.getOutputStream().write("CONNECT 127.0.0.1:${echo.localPort} HTTP/1.1\r\n\r\nping\n".toByteArray())
            val reader = BufferedReader(InputStreamReader(s.getInputStream()))
            assertEquals("HTTP/1.1 200 Connection Established", reader.readLine())
            assertEquals("", reader.readLine())
            assertEquals("ping", reader.readLine())
        }
    }

    @Test
    fun socks5WorksOnTheSharedPort() {
        Socket(loopback, port).use { s ->
            s.soTimeout = 5000
            val out = s.getOutputStream()
            out.write(byteArrayOf(5, 1, 0))
            val input = DataInputStream(s.getInputStream())
            assertEquals(5, input.readUnsignedByte()); assertEquals(0, input.readUnsignedByte())
            val p = echo.localPort
            out.write(byteArrayOf(5, 1, 0, 1, 127, 0, 0, 1, (p shr 8).toByte(), p.toByte()))
            val reply = ByteArray(10).also { input.readFully(it) }
            assertEquals(0, reply[1].toInt())
            out.write("pong".toByteArray())
            assertEquals("pong", String(ByteArray(4).also { input.readFully(it) }))
        }
    }

    @Test
    fun loopbackIsNotListedAsADevice() {
        Socket(loopback, port).use { s ->
            s.soTimeout = 5000
            s.getOutputStream().write("CONNECT 127.0.0.1:${echo.localPort} HTTP/1.1\r\n\r\nping\n".toByteArray())
            val reader = BufferedReader(InputStreamReader(s.getInputStream()))
            repeat(2) { reader.readLine() }
            assertEquals("ping", reader.readLine())
            assertTrue(server.links.addresses.isEmpty())
        }
    }

    @Test
    fun statusPageStillShowsForDirectRequests() {
        Socket(loopback, port).use { s ->
            s.soTimeout = 5000
            s.getOutputStream().write("GET / HTTP/1.1\r\nHost: x\r\n\r\n".toByteArray())
            val body = s.getInputStream().readBytes().toString(Charsets.UTF_8)
            assertTrue(body.startsWith("HTTP/1.1 200 OK"))
        }
    }
}
