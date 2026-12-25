package com.turink.toys.directbridge

import java.io.BufferedInputStream
import java.io.DataInputStream
import java.io.IOException
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.SocketAddress
import java.nio.ByteBuffer
import java.util.concurrent.Future
import java.util.concurrent.atomic.AtomicReference

/**
 * SOCKS5 서버(RFC 1928, 인증 없음). Mac 클라이언트(tun2socks)가 Mac의 모든 통신을 이 서버로 보낸다.
 * - CONNECT: TCP 연결을 인터넷으로 이어 준다.
 * - UDP ASSOCIATE: DNS 같은 UDP 통신을 중계한다. 제어용 TCP 연결이 끊기면 중계도 끝낸다.
 */
class Socks5Handler(private val server: RelayServer) {

    private data class Dest(val host: String, val port: Int)

    fun serve(session: RelayServer.Session, raw: BufferedInputStream) {
        val client = session.client
        client.soTimeout = HANDSHAKE_TIMEOUT_MS
        val input = DataInputStream(raw)
        val out = client.getOutputStream()

        // 인사: 버전 5와 인증 방식 목록. 인증 없음(0)만 받는다.
        if (input.readUnsignedByte() != VERSION) return
        val methods = ByteArray(input.readUnsignedByte()).also { input.readFully(it) }
        if (methods.none { it.toInt() == 0 }) {
            out.write(byteArrayOf(VERSION.toByte(), 0xFF.toByte()))
            out.flush()
            return
        }
        out.write(byteArrayOf(VERSION.toByte(), 0))
        out.flush()

        // 요청: 버전, 명령, 예약, 주소, 포트
        if (input.readUnsignedByte() != VERSION) return
        val command = input.readUnsignedByte()
        input.readUnsignedByte()
        val dest = readAddress(input) ?: run { reply(out, REP_ADDRESS_NOT_SUPPORTED); return }

        if (session.refusal != null) {
            reply(out, REP_NOT_ALLOWED)
            return
        }
        when (command) {
            CMD_CONNECT -> connect(session, input, out, dest)
            CMD_UDP_ASSOCIATE -> udpAssociate(session, input, out)
            else -> reply(out, REP_COMMAND_NOT_SUPPORTED)
        }
    }

    private fun connect(session: RelayServer.Session, input: DataInputStream, out: OutputStream, dest: Dest) {
        val upstream = server.connectUpstream(session, dest.host, dest.port) ?: run {
            reply(out, REP_HOST_UNREACHABLE)
            return
        }
        try {
            // 연결 주소는 0.0.0.0:0으로 알린다. 폰이 IPv6로 나간 경우 실제 주소(IPv6)를 넣으면
            // IPv4 응답만 읽는 클라이언트(macOS nc 등)가 남은 바이트를 데이터로 잘못 받는다.
            reply(out, REP_SUCCEEDED)
            server.relay(session, input, upstream)
        } finally {
            server.closeQuietly(upstream.socket)
            session.untrack(upstream.socket)
        }
    }

    private fun udpAssociate(session: RelayServer.Session, input: DataInputStream, out: OutputStream) {
        val client = session.client
        // 클라이언트 쪽 소켓은 제어 연결이 들어온 주소(Wi-Fi Direct 또는 루프백)에, 인터넷 쪽 소켓은 기본 경로에 둔다.
        val clientSide = DatagramSocket(InetSocketAddress(client.localAddress, 0))
        val remote = DatagramSocket()
        server.upstreamNetwork?.bindSocket(remote)
        session.track(clientSide)
        session.track(remote)
        // 받는 스레드가 쓰고 돌려주는 스레드가 읽으므로 스레드 사이에 보이도록 원자 참조로 둔다.
        val clientAddr = AtomicReference<SocketAddress?>(null)
        val relays = ArrayList<Future<*>>(2)
        try {
            reply(out, REP_SUCCEEDED, client.localAddress, clientSide.localPort)
            val executor = server.pool ?: return

            // 클라이언트 → 인터넷: 머리(RSV RSV FRAG 주소 포트)를 떼고 보낸다. 조각난 패킷은 버린다.
            relays += executor.submit {
                val buf = ByteArray(MAX_DATAGRAM)
                try {
                    while (true) {
                        val packet = DatagramPacket(buf, buf.size)
                        clientSide.receive(packet)
                        if (packet.address != client.inetAddress) continue
                        val bb = ByteBuffer.wrap(packet.data, packet.offset, packet.length)
                        if (bb.remaining() < 4) continue
                        bb.short
                        if (bb.get().toInt() != 0) continue
                        val dest = readAddress(bb) ?: continue
                        clientAddr.set(packet.socketAddress)
                        val target = resolve(dest.host) ?: continue
                        val payload = bb.remaining()
                        remote.send(DatagramPacket(bb.array(), bb.position(), payload, target, dest.port))
                        session.link.add(payload.toLong(), server.viaCellular)
                    }
                } catch (e: IOException) {
                }
            }
            // 인터넷 → 클라이언트: 보낸 곳의 주소를 머리에 붙여 돌려준다.
            relays += executor.submit {
                val buf = ByteArray(MAX_DATAGRAM)
                try {
                    while (true) {
                        val packet = DatagramPacket(buf, buf.size)
                        remote.receive(packet)
                        val to = clientAddr.get() ?: continue
                        val header = udpHeader(packet.address, packet.port)
                        val data = ByteArray(header.size + packet.length)
                        System.arraycopy(header, 0, data, 0, header.size)
                        System.arraycopy(packet.data, packet.offset, data, header.size, packet.length)
                        clientSide.send(DatagramPacket(data, data.size, to))
                        session.link.add(packet.length.toLong(), server.viaCellular)
                    }
                } catch (e: IOException) {
                }
            }
            // 제어 연결이 끊길 때까지 기다린다.
            client.soTimeout = 0
            while (input.read() >= 0) { }
        } finally {
            server.closeQuietly(clientSide)
            server.closeQuietly(remote)
            // 중계 스레드가 마지막 패킷까지 센 뒤에 이 연결을 끝난 것으로 본다.
            relays.forEach { try { it.get() } catch (e: Exception) { } }
            session.untrack(clientSide)
            session.untrack(remote)
        }
    }

    private fun resolve(host: String): InetAddress? = try {
        server.upstreamNetwork?.getByName(host) ?: InetAddress.getByName(host)
    } catch (e: Exception) {
        null
    }

    private fun readAddress(input: DataInputStream): Dest? {
        val host = when (input.readUnsignedByte()) {
            ATYP_IPV4 -> InetAddress.getByAddress(ByteArray(4).also { input.readFully(it) }).hostAddress
            ATYP_IPV6 -> InetAddress.getByAddress(ByteArray(16).also { input.readFully(it) }).hostAddress
            ATYP_DOMAIN -> String(ByteArray(input.readUnsignedByte()).also { input.readFully(it) }, Charsets.US_ASCII)
            else -> return null
        } ?: return null
        return Dest(host, input.readUnsignedShort())
    }

    private fun readAddress(bb: ByteBuffer): Dest? = try {
        val host = when (bb.get().toInt() and 0xFF) {
            ATYP_IPV4 -> InetAddress.getByAddress(ByteArray(4).also { bb.get(it) }).hostAddress
            ATYP_IPV6 -> InetAddress.getByAddress(ByteArray(16).also { bb.get(it) }).hostAddress
            ATYP_DOMAIN -> String(ByteArray(bb.get().toInt() and 0xFF).also { bb.get(it) }, Charsets.US_ASCII)
            else -> null
        }
        host?.let { Dest(it, bb.short.toInt() and 0xFFFF) }
    } catch (e: Exception) {
        null
    }

    private fun addressBytes(address: InetAddress?, port: Int): ByteArray {
        val raw = address?.address ?: ByteArray(4)
        val atyp = if (address is Inet4Address || address == null) ATYP_IPV4 else ATYP_IPV6
        return byteArrayOf(atyp.toByte()) + raw + byteArrayOf((port shr 8).toByte(), port.toByte())
    }

    private fun udpHeader(address: InetAddress, port: Int) = byteArrayOf(0, 0, 0) + addressBytes(address, port)

    private fun reply(out: OutputStream, code: Int, address: InetAddress? = null, port: Int = 0) {
        try {
            out.write(byteArrayOf(VERSION.toByte(), code.toByte(), 0) + addressBytes(address, port))
            out.flush()
        } catch (e: IOException) {
        }
    }

    companion object {
        private const val VERSION = 5
        private const val CMD_CONNECT = 1
        private const val CMD_UDP_ASSOCIATE = 3
        private const val ATYP_IPV4 = 1
        private const val ATYP_DOMAIN = 3
        private const val ATYP_IPV6 = 4
        private const val REP_SUCCEEDED = 0
        private const val REP_NOT_ALLOWED = 2
        private const val REP_HOST_UNREACHABLE = 4
        private const val REP_COMMAND_NOT_SUPPORTED = 7
        private const val REP_ADDRESS_NOT_SUPPORTED = 8
        private const val HANDSHAKE_TIMEOUT_MS = 30_000
        private const val MAX_DATAGRAM = 65_535
    }
}
