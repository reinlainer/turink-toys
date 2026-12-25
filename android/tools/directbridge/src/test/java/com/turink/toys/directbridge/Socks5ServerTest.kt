package com.turink.toys.directbridge

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import java.io.BufferedInputStream
import java.io.DataInputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import kotlin.concurrent.thread

class Socks5ServerTest {
    private lateinit var socks: Socks5Server
    private lateinit var echo: ServerSocket
    private lateinit var udpEcho: DatagramSocket
    private var port = 0
    private val loopback = InetAddress.getLoopbackAddress()

    @Before
    fun setUp() {
        // TCP 메아리 서버
        echo = ServerSocket(0, 50, loopback)
        thread(isDaemon = true) {
            while (!echo.isClosed) {
                val s = try { echo.accept() } catch (e: Exception) { break }
                thread(isDaemon = true) { s.use { it.getInputStream().copyTo(it.getOutputStream()) } }
            }
        }
        // UDP 메아리 서버: 받은 내용 앞에 "re:"를 붙여 돌려준다
        udpEcho = DatagramSocket(0, loopback)
        thread(isDaemon = true) {
            val buf = ByteArray(2048)
            while (!udpEcho.isClosed) {
                val p = DatagramPacket(buf, buf.size)
                try { udpEcho.receive(p) } catch (e: Exception) { break }
                val reply = "re:".toByteArray() + p.data.copyOfRange(p.offset, p.offset + p.length)
                udpEcho.send(DatagramPacket(reply, reply.size, p.socketAddress))
            }
        }
        socks = Socks5Server(0)
        socks.listenAddress = InetAddress.getLoopbackAddress()
        socks.start()
        port = socks.boundPort
    }

    @After
    fun tearDown() {
        socks.stop()
        echo.close()
        udpEcho.close()
    }

    private fun greet(s: Socket): DataInputStream {
        s.soTimeout = 5000
        s.getOutputStream().write(byteArrayOf(5, 1, 0))
        val input = DataInputStream(s.getInputStream())
        assertEquals(5, input.readUnsignedByte())
        assertEquals(0, input.readUnsignedByte())
        return input
    }

    private fun readReply(input: DataInputStream): Pair<Int, Int> {
        assertEquals(5, input.readUnsignedByte())
        val code = input.readUnsignedByte()
        input.readUnsignedByte()
        val atyp = input.readUnsignedByte()
        input.readFully(ByteArray(if (atyp == 4) 16 else 4))
        return code to input.readUnsignedShort()
    }

    private fun portBytes(p: Int) = byteArrayOf((p shr 8).toByte(), p.toByte())

    @Test
    fun connectByIpRelaysBothWays() {
        Socket(loopback, port).use { s ->
            val input = greet(s)
            s.getOutputStream().write(byteArrayOf(5, 1, 0, 1, 127, 0, 0, 1) + portBytes(echo.localPort))
            // 연결 성공 응답은 IPv4 형식(10바이트)이어야 한다.
            assertEquals(0 to 0, readReply(input))
            s.getOutputStream().write("hello".toByteArray())
            val got = ByteArray(5).also { input.readFully(it) }
            assertArrayEquals("hello".toByteArray(), got)
        }
    }

    @Test
    fun connectByDomainName() {
        Socket(loopback, port).use { s ->
            val input = greet(s)
            val host = "localhost".toByteArray()
            s.getOutputStream().write(byteArrayOf(5, 1, 0, 3, host.size.toByte()) + host + portBytes(echo.localPort))
            assertEquals(0, readReply(input).first)
            s.getOutputStream().write("dns".toByteArray())
            assertArrayEquals("dns".toByteArray(), ByteArray(3).also { input.readFully(it) })
        }
    }

    @Test
    fun unreachableTargetIsReported() {
        val closed = ServerSocket(0).use { it.localPort }
        Socket(loopback, port).use { s ->
            val input = greet(s)
            s.getOutputStream().write(byteArrayOf(5, 1, 0, 1, 127, 0, 0, 1) + portBytes(closed))
            assertEquals(4, readReply(input).first)
        }
    }

    @Test
    fun unsupportedCommandIsRejected() {
        Socket(loopback, port).use { s ->
            val input = greet(s)
            s.getOutputStream().write(byteArrayOf(5, 2, 0, 1, 127, 0, 0, 1, 0, 80))
            assertEquals(7, readReply(input).first)
        }
    }

    @Test
    fun authenticationOnlyClientIsRefused() {
        Socket(loopback, port).use { s ->
            s.soTimeout = 5000
            s.getOutputStream().write(byteArrayOf(5, 1, 2))
            val input = DataInputStream(s.getInputStream())
            assertEquals(5, input.readUnsignedByte())
            assertEquals(0xFF, input.readUnsignedByte())
        }
    }

    @Test
    fun udpAssociateRelaysDatagrams() {
        Socket(loopback, port).use { control ->
            val input = greet(control)
            control.getOutputStream().write(byteArrayOf(5, 3, 0, 1, 0, 0, 0, 0, 0, 0))
            val (code, relayPort) = readReply(input)
            assertEquals(0, code)
            DatagramSocket(0, loopback).use { udp ->
                udp.soTimeout = 5000
                val header = byteArrayOf(0, 0, 0, 1, 127, 0, 0, 1) + portBytes(udpEcho.localPort)
                val payload = header + "ping".toByteArray()
                udp.send(DatagramPacket(payload, payload.size, loopback, relayPort))
                val buf = ByteArray(2048)
                val p = DatagramPacket(buf, buf.size)
                udp.receive(p)
                // 돌아온 패킷: 머리 10바이트(보낸 곳 주소) + "re:ping"
                val body = String(p.data, p.offset + 10, p.length - 10)
                assertEquals("re:ping", body)
                assertEquals(udpEcho.localPort, ((p.data[8].toInt() and 0xFF) shl 8) or (p.data[9].toInt() and 0xFF))
            }
        }
    }
}

/** SOCKS5만 받는 시험용 서버. 앱은 [BridgeServer]로 HTTP와 SOCKS5를 한 포트에서 받는다. */
private class Socks5Server(port: Int) : RelayServer(port, "socks5", { InternetSource.CELLULAR }) {
    private val socks = Socks5Handler(this)
    override fun serve(session: Session, input: BufferedInputStream) = socks.serve(session, input)
}
