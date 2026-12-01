package com.turink.toys.directbridge

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.BufferedInputStream
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import kotlin.concurrent.thread

class ProxyServerTest {
    private lateinit var proxy: ProxyServer
    private lateinit var origin: ServerSocket
    private var proxyPort = 0
    @Volatile private var lastOriginHead = ""

    @Before
    fun setUp() {
        // 원 서버 역할: 받은 요청 머리를 기록하고 고정 응답을 보낸 뒤 닫는다. "ECHO"로 시작하면 받은 줄을 그대로 돌려준다.
        origin = ServerSocket(0, 50, InetAddress.getLoopbackAddress())
        thread(isDaemon = true) {
            while (!origin.isClosed) {
                val s = try { origin.accept() } catch (e: Exception) { break }
                thread(isDaemon = true) {
                    s.use {
                        val reader = BufferedReader(InputStreamReader(it.getInputStream(), Charsets.ISO_8859_1))
                        val first = reader.readLine() ?: return@use
                        if (first.startsWith("ECHO")) {
                            it.getOutputStream().write("$first\n".toByteArray())
                            return@use
                        }
                        val head = StringBuilder(first).append("\r\n")
                        while (true) {
                            val line = reader.readLine() ?: break
                            if (line.isEmpty()) break
                            head.append(line).append("\r\n")
                        }
                        lastOriginHead = head.toString()
                        it.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nhello".toByteArray())
                    }
                }
            }
        }
        proxyPort = ServerSocket(0).use { it.localPort }
        proxy = ProxyServer(proxyPort, "DirectBridge", "body")
        proxy.start()
    }

    @After
    fun tearDown() {
        proxy.stop()
        origin.close()
    }

    private fun exchange(request: String): String =
        Socket(InetAddress.getLoopbackAddress(), proxyPort).use { s ->
            s.soTimeout = 5000
            s.getOutputStream().write(request.toByteArray(Charsets.ISO_8859_1))
            s.getInputStream().readBytes().toString(Charsets.ISO_8859_1)
        }

    @Test
    fun plainHttpIsForwardedInOriginForm() {
        val port = origin.localPort
        val response = exchange(
            "GET http://127.0.0.1:$port/a/b?x=1 HTTP/1.1\r\nHost: 127.0.0.1:$port\r\n" +
                "Proxy-Connection: keep-alive\r\n\r\n")
        assertTrue(response, response.startsWith("HTTP/1.1 200 OK"))
        assertTrue(response.endsWith("hello"))
        assertTrue(lastOriginHead, lastOriginHead.startsWith("GET /a/b?x=1 HTTP/1.1\r\n"))
        assertTrue(lastOriginHead, !lastOriginHead.contains("Proxy-Connection"))
        assertTrue(lastOriginHead, lastOriginHead.contains("Connection: close"))
    }

    @Test
    fun connectTunnelsBytesBothWays() {
        val port = origin.localPort
        Socket(InetAddress.getLoopbackAddress(), proxyPort).use { s ->
            s.soTimeout = 5000
            val out = s.getOutputStream()
            // 머리와 첫 데이터를 한 번에 보내도 데이터가 사라지지 않아야 한다(TLS가 이렇게 보낼 수 있음).
            out.write("CONNECT 127.0.0.1:$port HTTP/1.1\r\nHost: 127.0.0.1:$port\r\n\r\nECHO ping\n".toByteArray())
            val reader = BufferedReader(InputStreamReader(s.getInputStream()))
            assertEquals("HTTP/1.1 200 Connection Established", reader.readLine())
            assertEquals("", reader.readLine())
            assertEquals("ECHO ping", reader.readLine())
        }
    }

    @Test
    fun unreachableHostGivesBadGateway() {
        val closedPort = ServerSocket(0).use { it.localPort }
        val response = exchange("CONNECT 127.0.0.1:$closedPort HTTP/1.1\r\n\r\n")
        assertTrue(response, response.startsWith("HTTP/1.1 502"))
    }

    @Test
    fun directRequestShowsStatusPage() {
        val response = exchange("GET / HTTP/1.1\r\nHost: 192.168.49.1:8282\r\n\r\n")
        assertTrue(response, response.startsWith("HTTP/1.1 200 OK"))
        assertTrue(response.contains("DirectBridge"))
    }
}

/** HTTP 프록시만 받는 시험용 서버. 앱은 [BridgeServer]로 HTTP와 SOCKS5를 한 포트에서 받는다. */
private class ProxyServer(port: Int, statusTitle: String, statusBody: String) : RelayServer(port, "proxy") {
    private val http = HttpProxyHandler(this, statusTitle, statusBody)
    override fun serve(client: Socket, input: BufferedInputStream) = http.serve(client, input)
}
