package com.turink.toys.directbridge

import java.io.IOException
import java.net.DatagramPacket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.nio.ByteBuffer
import kotlin.random.Random

/** DNS 메시지 중 기기 이름을 찾는 데 필요한 부분(질의 만들기, 응답의 PTR·SRV·TXT 읽기)만 다룬다. */
object Dns {
    const val TYPE_PTR = 12
    const val TYPE_TXT = 16
    const val TYPE_SRV = 33
    private const val CLASS_IN = 1
    private const val MAX_JUMPS = 32

    /** 이름은 점으로 나누지 않고 라벨 목록으로 다룬다. 기기 이름에 점이나 공백이 들어가도 그대로 남는다. */
    data class Record(val name: List<String>, val type: Int, val target: List<String>? = null, val texts: List<String> = emptyList())

    fun query(id: Int, name: List<String>, type: Int): ByteArray {
        val buf = ByteBuffer.allocate(512)
        buf.putShort(id.toShort()).putShort(0).putShort(1).putShort(0).putShort(0).putShort(0)
        for (label in name) {
            val bytes = label.toByteArray(Charsets.UTF_8)
            buf.put(bytes.size.toByte()).put(bytes)
        }
        buf.put(0).putShort(type.toShort()).putShort(CLASS_IN.toShort())
        return buf.array().copyOf(buf.position())
    }

    /** IPv4 주소의 역방향 이름(예: 23.49.168.192.in-addr.arpa). */
    fun reverseName(ipv4: String): List<String>? {
        val parts = ipv4.split(".")
        if (parts.size != 4 || parts.any { it.toIntOrNull() !in 0..255 }) return null
        return parts.reversed() + listOf("in-addr", "arpa")
    }

    /** 응답 메시지의 답·권한·추가 레코드. 응답이 아니거나 형식이 깨졌으면 null. */
    fun parse(data: ByteArray, length: Int = data.size): List<Record>? = try {
        val buf = ByteBuffer.wrap(data, 0, length)
        buf.short
        val flags = buf.short.toInt()
        if (flags and 0x8000 == 0) null else {
            val questions = buf.short.toInt() and 0xFFFF
            val records = (buf.short.toInt() and 0xFFFF) + (buf.short.toInt() and 0xFFFF) + (buf.short.toInt() and 0xFFFF)
            repeat(questions) {
                readName(data, buf)
                buf.position(buf.position() + 4)
            }
            (0 until records).map { readRecord(data, buf) }
        }
    } catch (e: RuntimeException) {
        null
    }

    private fun readRecord(data: ByteArray, buf: ByteBuffer): Record {
        val name = readName(data, buf)
        val type = buf.short.toInt() and 0xFFFF
        buf.short
        buf.int
        val len = buf.short.toInt() and 0xFFFF
        val start = buf.position()
        val end = start + len
        require(end <= buf.limit())
        val record = when (type) {
            TYPE_PTR -> Record(name, type, target = readName(data, buf))
            TYPE_SRV -> {
                buf.position(start + 6)
                Record(name, type, target = readName(data, buf))
            }
            TYPE_TXT -> {
                val texts = mutableListOf<String>()
                while (buf.position() < end) {
                    val n = buf.get().toInt() and 0xFF
                    require(buf.position() + n <= end)
                    texts += String(data, buf.position(), n, Charsets.UTF_8)
                    buf.position(buf.position() + n)
                }
                Record(name, type, texts = texts)
            }
            else -> Record(name, type)
        }
        buf.position(end)
        return record
    }

    /** 압축 포인터를 따라가며 이름을 읽는다. 포인터가 고리를 이루면 예외로 끝낸다. */
    private fun readName(data: ByteArray, buf: ByteBuffer): List<String> {
        val labels = mutableListOf<String>()
        var pos = buf.position()
        var resume = -1
        var jumps = 0
        while (true) {
            require(pos < buf.limit())
            val len = data[pos].toInt() and 0xFF
            when {
                len == 0 -> { pos += 1; break }
                len and 0xC0 == 0xC0 -> {
                    require(pos + 1 < buf.limit() && ++jumps <= MAX_JUMPS)
                    if (resume < 0) resume = pos + 2
                    pos = ((len and 0x3F) shl 8) or (data[pos + 1].toInt() and 0xFF)
                }
                else -> {
                    require(pos + 1 + len <= buf.limit())
                    labels += String(data, pos + 1, len, Charsets.UTF_8)
                    pos += 1 + len
                }
            }
        }
        buf.position(if (resume >= 0) resume else pos)
        return labels
    }
}

/** 기기가 Bonjour로 알린 레코드에서 사람이 알아볼 이름과 기기 종류를 고른다. */
object DeviceIdentity {
    /** 앞에 있을수록 사람이 정한 기기 이름(「OO의 iPad」)일 가능성이 높다. */
    val SERVICES = listOf("_device-info", "_companion-link", "_rdlink", "_airplay", "_raop", "_smb", "_afpovertcp", "_sftp-ssh", "_ssh")

    fun from(records: List<Dns.Record>): FoundName? {
        val instances = LinkedHashMap<String, String>()
        var model: String? = null
        var host: String? = null
        for (r in records) {
            serviceOf(r.name)?.let { svc -> instances.putIfAbsent(svc, r.name[0]) }
            if (r.type == Dns.TYPE_PTR) {
                val t = r.target ?: continue
                if (isServiceType(r.name) && t.size == r.name.size + 1 && t.drop(1) == r.name) {
                    instances.putIfAbsent(r.name[0], t[0])
                }
                if (r.name.takeLast(2) == listOf("in-addr", "arpa") && t.size >= 2) host = t[0]
            }
            if (r.type == Dns.TYPE_SRV && host == null) r.target?.takeIf { it.size >= 2 }?.let { host = it[0] }
            if (r.type == Dns.TYPE_TXT && serviceOf(r.name) == "_device-info") {
                model = r.texts.firstOrNull { it.startsWith("model=") }?.removePrefix("model=")
            }
        }
        val service = SERVICES.firstOrNull { it in instances } ?: instances.keys.firstOrNull()
        val name = service?.let { clean(it, instances.getValue(it)) }?.takeIf { it.isNotBlank() }
            ?: host?.let(::fromHostName)?.takeIf { it.isNotBlank() }
            ?: return null
        return FoundName(name, model?.let(::kindOfModel) ?: kindOfName(name))
    }

    /** 레코드 이름이 「인스턴스._서비스._tcp.local」 꼴이면 서비스 이름. */
    private fun serviceOf(name: List<String>): String? =
        if (name.size == 4 && isServiceType(name.drop(1))) name[1] else null

    private fun isServiceType(name: List<String>) =
        name.size == 3 && name[0].startsWith("_") && name[1] in setOf("_tcp", "_udp") && name[2] == "local"

    /** AirPlay 음향(_raop)은 「주소@이름」 꼴이라 앞부분을 뗀다. */
    private fun clean(service: String, instance: String) =
        if (service == "_raop") instance.substringAfter('@') else instance

    /** 호스트 이름은 기기 이름의 공백을 하이픈으로 바꾼 꼴이다(예: Johns-MacBook-Pro.local). */
    fun fromHostName(host: String) = host.removeSuffix(".local").replace('-', ' ').trim()

    fun kindOfModel(model: String): DeviceKind = when {
        model.startsWith("iPad") -> DeviceKind.TABLET
        model.startsWith("iPhone") || model.startsWith("iPod") -> DeviceKind.PHONE
        model.contains("Mac") -> DeviceKind.COMPUTER
        else -> DeviceKind.OTHER
    }

    fun kindOfName(name: String): DeviceKind = when {
        name.contains("iPad", ignoreCase = true) -> DeviceKind.TABLET
        name.contains("iPhone", ignoreCase = true) -> DeviceKind.PHONE
        name.contains("Mac", ignoreCase = true) -> DeviceKind.COMPUTER
        else -> DeviceKind.OTHER
    }
}

/**
 * Wi-Fi Direct 대역의 기기에 Bonjour(mDNS)로 이름을 묻는다.
 * 기기 주소로 직접 묻고, 대역 전체에도 한 번 묻는다. 보낸 포트가 5353이 아니면 기기가 이 포트로 바로 답하므로
 * 멀티캐스트 수신이 필요 없고, 답이 온 주소로 어느 기기의 이름인지 안다.
 */
class NameFinder(private val ownerAddress: String) {

    fun lookup(ips: Collection<String>): Map<String, FoundName> {
        val records = HashMap<String, MutableList<Dns.Record>>()
        try {
            val local = InetAddress.getByName(ownerAddress)
            MulticastSocket(InetSocketAddress(local, 0)).use { socket ->
                socket.soTimeout = RECEIVE_SLICE_MS
                try {
                    NetworkInterface.getByInetAddress(local)?.let { socket.networkInterface = it }
                    socket.timeToLive = 255
                } catch (e: IOException) {
                }
                val services = SERVICE_TYPES.map { it to Dns.TYPE_PTR }
                for (ip in ips) {
                    val target = InetSocketAddress(InetAddress.getByName(ip), PORT)
                    val questions = listOfNotNull(Dns.reverseName(ip)?.let { it to Dns.TYPE_PTR }) + services
                    questions.forEach { (name, type) -> send(socket, name, type, target) }
                }
                services.forEach { (name, type) -> send(socket, name, type, InetSocketAddress(GROUP, PORT)) }

                val deadline = System.currentTimeMillis() + WAIT_MS
                val buf = ByteArray(9000)
                while (System.currentTimeMillis() < deadline) {
                    val packet = DatagramPacket(buf, buf.size)
                    try {
                        socket.receive(packet)
                    } catch (e: SocketTimeoutException) {
                        continue
                    }
                    val from = packet.address?.hostAddress ?: continue
                    val parsed = Dns.parse(packet.data.copyOf(packet.length)) ?: continue
                    records.getOrPut(from) { mutableListOf() } += parsed
                }
            }
        } catch (e: IOException) {
            // 그룹이 닫히는 중이면 주소에 묶을 수 없다. 다음 차례에 다시 묻는다.
        } catch (e: SecurityException) {
        }
        return records.mapNotNull { (ip, list) -> DeviceIdentity.from(list)?.let { ip to it } }.toMap()
    }

    private fun send(socket: MulticastSocket, name: List<String>, type: Int, to: InetSocketAddress) {
        val bytes = Dns.query(Random.nextInt(1, 0xFFFF), name, type)
        try {
            socket.send(DatagramPacket(bytes, bytes.size, to))
        } catch (e: IOException) {
        }
    }

    companion object {
        private const val PORT = 5353
        private const val WAIT_MS = 1500L
        private const val RECEIVE_SLICE_MS = 250
        private val GROUP = InetAddress.getByName("224.0.0.251")
        private val SERVICE_TYPES = listOf("_companion-link", "_rdlink", "_airplay", "_raop", "_device-info", "_smb")
            .map { listOf(it, "_tcp", "local") }
    }
}
