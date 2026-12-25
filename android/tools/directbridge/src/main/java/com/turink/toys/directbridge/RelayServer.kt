package com.turink.toys.directbridge

import android.net.Network
import java.io.BufferedInputStream
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * 폰 안에서 연결을 받아 인터넷으로 이어 주는 서버의 공통 부분(HTTP 프록시, SOCKS5).
 * 루프백(USB 시험)과 Wi-Fi Direct 대역(192.168.49.x)에서 온 연결만 받는다.
 * 폰이 함께 붙어 있는 집 Wi-Fi 같은 다른 네트워크에서는 쓸 수 없게 막는다.
 */
abstract class RelayServer(
    private val port: Int,
    private val name: String,
    /** 폰이 지금 쓰는 인터넷. 연결을 열 때의 종류로 그 연결의 사용량을 나눠 센다. */
    private val internet: () -> InternetSource,
    /** 연결해 온 기기의 IP 주소. null이면 사용량에 넣지 않는다. */
    private val clientAddress: (Socket) -> String? = ::remoteAddress,
) {
    /** 연결해 온 기기별 통신. 루프백(USB 시험)은 넣지 않는다. */
    val links = ClientLinks()

    /** null이면 폰의 기본 인터넷을 쓴다. 지정하면 그 네트워크(예: 모바일 데이터)로만 내보낸다. */
    @Volatile var upstreamNetwork: Network? = null

    private var server: ServerSocket? = null

    /** 연결을 받을 폰의 주소. null이면 모든 주소에서 받는다. */
    internal var listenAddress: InetAddress? = null

    /** 실제로 연 포트. 포트를 0으로 주면 시스템이 고른 빈 포트다. */
    internal val boundPort: Int get() = server?.localPort ?: port
    internal var pool: ExecutorService? = null
        private set
    private var stopped: ExecutorService? = null
    private val sockets = ConcurrentHashMap.newKeySet<Closeable>()
    private val uncounted = ClientLink(null)

    @Synchronized
    fun start() {
        if (server != null) return
        val s = ServerSocket().apply {
            reuseAddress = true
            bind(InetSocketAddress(listenAddress, port), 128)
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
        pool?.let {
            it.shutdownNow()
            stopped = it
        }
        pool = null
    }

    /** 멈춘 뒤 처리하던 연결이 모두 끝나기를 기다린다. 그 뒤에 꺼낸 사용량이 마지막 값이다. */
    fun awaitStopped(timeoutMs: Long): Boolean =
        synchronized(this) { stopped }?.awaitTermination(timeoutMs, TimeUnit.MILLISECONDS) ?: true

    /**
     * 받은 연결 하나와 그 기기의 통신. 여기에 등록한 자원은 서버가 멈추거나 그 기기를 막을 때 함께 닫는다.
     */
    inner class Session internal constructor(val client: Socket, internal val link: ClientLink) {
        /** 이 기기를 막은 까닭. 새 요청을 받을 때 확인하고 거절한다. 막지 않았으면 null. */
        val refusal: Refusal? get() = link.refusal

        internal fun track(c: Closeable) {
            sockets += c
            link.track(c)
        }

        internal fun untrack(c: Closeable) {
            sockets -= c
            link.untrack(c)
        }
    }

    /** 인터넷 쪽 연결. 폰의 인터넷이 바뀌어도 이미 열린 연결은 열 때의 인터넷을 계속 쓴다. */
    internal class Upstream(val socket: Socket, val viaCellular: Boolean)

    /** 연결 하나를 처리한다. input은 받은 연결의 입력(앞부분을 미리 읽었을 수 있음). 반환되면 연결은 닫힌다. */
    protected abstract fun serve(session: Session, input: BufferedInputStream)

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
        sockets += client
        val link = clientAddress(client)?.let { links.open(it, client) } ?: uncounted
        try {
            client.tcpNoDelay = true
            serve(Session(client, link), BufferedInputStream(client.getInputStream()))
        } catch (e: IOException) {
            // 연결 중 끊김은 정상 흐름으로 본다.
        } catch (e: RejectedExecutionException) {
            // 서버를 멈추는 순간 중계를 시작하려던 연결이다. 던지면 앱이 꺼진다.
        } finally {
            closeQuietly(client)
            sockets -= client
            link.untrack(client)
        }
    }

    internal val viaCellular: Boolean get() = internet() == InternetSource.CELLULAR

    /** 인터넷 쪽 TCP 연결. 실패하면 null. 호출한 쪽이 다 쓰고 닫는다. */
    internal fun connectUpstream(session: Session, host: String, port: Int): Upstream? {
        val network = upstreamNetwork
        val socket = try {
            network?.socketFactory?.createSocket() ?: Socket()
        } catch (e: Exception) {
            return null
        }
        session.track(socket)
        return try {
            val address = if (network != null) {
                InetSocketAddress(network.getByName(host), port)
            } else {
                InetSocketAddress(host, port)
            }
            val before = viaCellular
            socket.connect(address, CONNECT_TIMEOUT_MS)
            socket.tcpNoDelay = true
            socket.keepAlive = true
            // 인터넷이 바뀌는 순간에는 바뀌었다는 알림이 연결보다 늦을 수 있어, 앞뒤로 한 번씩 본다.
            Upstream(socket, before || viaCellular)
        } catch (e: Exception) {
            // 실패한 연결도 열린 소켓이므로 닫지 않으면 서버가 멈출 때까지 남는다.
            closeQuietly(socket)
            session.untrack(socket)
            null
        }
    }

    /** 위→아래 방향이 끝나면 모두 닫는다. 아래→위 방향이 끝나면 위쪽에 보내기 종료만 알린다. */
    internal fun relay(session: Session, clientIn: InputStream, upstream: Upstream) {
        val client = session.client
        val remote = upstream.socket
        client.soTimeout = 0
        client.keepAlive = true
        val executor = pool ?: return
        val down = executor.submit {
            pipe(session.link, upstream.viaCellular, remote.getInputStream(), client.getOutputStream())
            closeQuietly(client)
            closeQuietly(remote)
        }
        pipe(session.link, upstream.viaCellular, clientIn, remote.getOutputStream())
        try { remote.shutdownOutput() } catch (e: IOException) { }
        try { down.get() } catch (e: Exception) { }
    }

    private fun pipe(link: ClientLink, viaCellular: Boolean, from: InputStream, to: OutputStream) {
        val buffer = ByteArray(16 * 1024)
        try {
            while (true) {
                val n = from.read(buffer)
                if (n < 0) break
                to.write(buffer, 0, n)
                to.flush()
                link.add(n.toLong(), viaCellular)
            }
        } catch (e: IOException) {
        }
    }

    internal fun closeQuietly(c: Closeable) {
        try { c.close() } catch (e: IOException) { }
    }

    companion object {
        const val CONNECT_TIMEOUT_MS = 15_000
    }
}

/** 루프백(USB 시험)은 기기로 보지 않는다. */
internal fun remoteAddress(client: Socket): String? =
    client.inetAddress?.takeUnless { it.isLoopbackAddress }?.hostAddress
