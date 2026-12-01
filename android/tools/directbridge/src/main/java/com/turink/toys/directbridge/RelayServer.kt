package com.turink.toys.directbridge

import android.net.Network
import java.io.BufferedInputStream
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread

/**
 * 폰 안에서 연결을 받아 인터넷으로 이어 주는 서버의 공통 부분(HTTP 프록시, SOCKS5).
 * 루프백(USB 시험)과 Wi-Fi Direct 대역(192.168.49.x)에서 온 연결만 받는다.
 * 폰이 함께 붙어 있는 집 Wi-Fi 같은 다른 네트워크에서는 쓸 수 없게 막는다.
 */
abstract class RelayServer(private val port: Int, private val name: String) {
    /** 지금까지 주고받은 데이터 양. */
    val totalBytes: Long get() = bytes.get()

    /** 연결해 온 기기의 IP 주소별로 주고받은 데이터 양. 루프백(USB 시험)은 넣지 않는다. */
    val usageByAddress: Map<String, Long> get() = usage.mapValues { it.value.get() }

    /** null이면 폰의 기본 인터넷을 쓴다. 지정하면 그 네트워크(예: 모바일 데이터)로만 내보낸다. */
    @Volatile var upstreamNetwork: Network? = null

    private var server: ServerSocket? = null
    internal var pool: ExecutorService? = null
        private set
    private val sockets = ConcurrentHashMap.newKeySet<Closeable>()
    private val bytes = AtomicLong()
    private val usage = ConcurrentHashMap<String, AtomicLong>()

    @Synchronized
    fun start() {
        if (server != null) return
        val s = ServerSocket().apply {
            reuseAddress = true
            bind(InetSocketAddress(port), 128)
        }
        server = s
        pool = Executors.newCachedThreadPool()
        thread(name = "$name-accept", isDaemon = true) { acceptLoop(s) }
    }

    @Synchronized
    fun stop() {
        server?.let { closeQuietly(it) }
        server = null
        sockets.forEach { closeQuietly(it) }
        sockets.clear()
        pool?.shutdownNow()
        pool = null
    }

    /** 연결 하나를 처리한다. input은 받은 연결의 입력(앞부분을 미리 읽었을 수 있음). 반환되면 연결은 닫힌다. */
    protected abstract fun serve(client: Socket, input: BufferedInputStream)

    private fun acceptLoop(s: ServerSocket) {
        while (!s.isClosed) {
            val client = try {
                s.accept()
            } catch (e: IOException) {
                break
            }
            if (!isAllowed(client)) {
                closeQuietly(client)
                continue
            }
            val executor = pool ?: run { closeQuietly(client); return }
            try {
                executor.execute { handle(client) }
            } catch (e: Exception) {
                closeQuietly(client)
            }
        }
    }

    private fun isAllowed(client: Socket): Boolean {
        val local = client.localAddress
        return local.isLoopbackAddress || local.hostAddress?.startsWith("192.168.49.") == true
    }

    private fun handle(client: Socket) {
        track(client)
        try {
            client.tcpNoDelay = true
            serve(client, BufferedInputStream(client.getInputStream()))
        } catch (e: IOException) {
            // 연결 중 끊김은 정상 흐름으로 본다.
        } finally {
            closeQuietly(client)
            untrack(client)
        }
    }

    /** 서버가 멈출 때 함께 닫을 자원으로 등록한다. */
    internal fun track(c: Closeable) { sockets += c }
    internal fun untrack(c: Closeable) { sockets -= c }

    /** 인터넷 쪽 TCP 연결. 실패하면 null. 호출한 쪽이 다 쓰고 닫는다. */
    internal fun connectUpstream(host: String, port: Int): Socket? {
        val network = upstreamNetwork
        val socket = try {
            network?.socketFactory?.createSocket() ?: Socket()
        } catch (e: Exception) {
            return null
        }
        track(socket)
        return try {
            val address = if (network != null) {
                InetSocketAddress(network.getByName(host), port)
            } else {
                InetSocketAddress(host, port)
            }
            socket.connect(address, CONNECT_TIMEOUT_MS)
            socket.tcpNoDelay = true
            socket.keepAlive = true
            socket
        } catch (e: Exception) {
            // 실패한 연결도 열린 소켓이므로 닫지 않으면 서버가 멈출 때까지 남는다.
            closeQuietly(socket)
            untrack(socket)
            null
        }
    }

    /** 위→아래 방향이 끝나면 모두 닫는다. 아래→위 방향이 끝나면 위쪽에 보내기 종료만 알린다. */
    internal fun relay(client: Socket, clientIn: InputStream, upstream: Socket) {
        client.soTimeout = 0
        client.keepAlive = true
        val executor = pool ?: return
        val down = executor.submit {
            pipe(client, upstream.getInputStream(), client.getOutputStream())
            closeQuietly(client)
            closeQuietly(upstream)
        }
        pipe(client, clientIn, upstream.getOutputStream())
        try { upstream.shutdownOutput() } catch (e: IOException) { }
        try { down.get() } catch (e: Exception) { }
    }

    private fun pipe(client: Socket, from: InputStream, to: OutputStream) {
        val buffer = ByteArray(16 * 1024)
        try {
            while (true) {
                val n = from.read(buffer)
                if (n < 0) break
                to.write(buffer, 0, n)
                to.flush()
                addUsage(client, n.toLong())
            }
        } catch (e: IOException) {
        }
    }

    /** 연결 client를 거쳐 주고받은 데이터 양을 전체와 그 기기 몫에 더한다. */
    internal fun addUsage(client: Socket, n: Long) {
        bytes.addAndGet(n)
        val address = client.inetAddress ?: return
        if (address.isLoopbackAddress) return
        val key = address.hostAddress ?: return
        usage.getOrPut(key) { AtomicLong() }.addAndGet(n)
    }

    internal fun closeQuietly(c: Closeable) {
        try { c.close() } catch (e: IOException) { }
    }

    companion object {
        const val CONNECT_TIMEOUT_MS = 15_000
    }
}
