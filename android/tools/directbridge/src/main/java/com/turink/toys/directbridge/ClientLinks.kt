package com.turink.toys.directbridge

import java.io.Closeable
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

/** 주고받은 데이터 양. 폰이 모바일 데이터로 내보낸 양과 그 밖(Wi-Fi 등)으로 내보낸 양을 나눈다. */
data class Traffic(val cellular: Long = 0, val other: Long = 0) {
    val total: Long get() = cellular + other
    val isEmpty: Boolean get() = cellular == 0L && other == 0L

    operator fun plus(t: Traffic) = Traffic(cellular + t.cellular, other + t.other)
    operator fun unaryMinus() = Traffic(-cellular, -other)
}

/** 기기의 요청을 거절하는 까닭. */
enum class Refusal { LIMIT, HOLD }

/**
 * 한 기기가 IP 하나를 쓰는 동안의 통신. 사용량을 세고, 막으면 열린 연결을 모두 닫는다.
 * IP를 다른 기기가 이어받으면 새로 만들어, 앞 기기의 남은 연결이 뒤 기기의 몫으로 들어가지 않게 한다.
 */
class ClientLink(val ip: String?) {
    private val cellular = AtomicLong()
    private val other = AtomicLong()
    private val open = ConcurrentHashMap.newKeySet<Closeable>()

    /** 막은 까닭. 막지 않았으면 null. */
    @Volatile var refusal: Refusal? = null
        private set
    val blocked: Boolean get() = refusal != null

    // 아래 둘은 UsageMeter의 작업 스레드만 다룬다.
    /** 이 통신을 하는 기기. 아직 모르면 null. */
    internal var owner: String? = null

    /** 기기를 모르는 동안 센 양(시각별). 기기를 알게 되면 그 기기의 몫으로 옮긴다. */
    internal val unclaimed = HashMap<Long, Traffic>()

    /** 열린 연결이 없는지. */
    val idle: Boolean get() = open.isEmpty()

    fun add(bytes: Long, viaCellular: Boolean) {
        (if (viaCellular) cellular else other).addAndGet(bytes)
    }

    /** 지난번에 꺼낸 뒤로 쌓인 양을 꺼낸다. 0으로 바꾸면서 읽으므로 그 사이 더해지는 양을 잃거나 두 번 세지 않는다. */
    fun take() = Traffic(cellular.getAndSet(0), other.getAndSet(0))

    /** 막을 때 닫을 자원으로 등록한다. 막는 순간과 겹쳐도 빠져나가지 않도록 등록한 뒤에 다시 확인한다. */
    internal fun track(c: Closeable, refuseIfBlocked: Boolean = true) {
        open += c
        if (refuseIfBlocked && blocked) close(c)
    }

    internal fun untrack(c: Closeable) {
        open -= c
    }

    fun refuse(reason: Refusal?) {
        val before = refusal
        refusal = reason
        if (before == null && reason != null) disconnect()
    }

    /** 지금 열린 연결을 모두 닫는다. 막지 않았으면 새 연결은 받는다. */
    fun disconnect() = open.forEach(::close)

    private fun close(c: Closeable) {
        try { c.close() } catch (e: IOException) { }
    }
}

/** IP별로 지금 쓰는 [ClientLink]와, IP를 내놓았지만 연결이 남은 [ClientLink]의 모음. */
class ClientLinks {
    private val current = ConcurrentHashMap<String, ClientLink>()
    private val retired = ConcurrentHashMap.newKeySet<ClientLink>()

    /** 지금 통신이 있었던 IP. */
    val addresses: Set<String> get() = current.keys.toSet()

    /** 새 연결을 그 IP의 통신에 넣는다. 찾기와 넣기를 한 번에 해서, 그 사이 물러난 통신이 버려지지 않게 한다. */
    internal fun open(ip: String, client: Closeable): ClientLink =
        // 막힌 기기의 연결도 까닭을 답해야 하므로 여기서는 닫지 않는다.
        current.compute(ip) { _, link -> (link ?: ClientLink(ip)).also { it.track(client, refuseIfBlocked = false) } }!!

    fun current(): List<ClientLink> = current.values.toList()

    fun retired(): List<ClientLink> = retired.toList()

    fun isCurrent(link: ClientLink): Boolean = link !in retired

    /** IP를 내놓은 통신으로 돌린다. 남은 연결은 계속 이 통신에 세고, 새 연결은 새 통신으로 시작한다. */
    fun retire(link: ClientLink) {
        val ip = link.ip ?: return
        // 두 모음 어디에도 없는 순간이 생기지 않도록 먼저 넣고 뺀다.
        retired += link
        current.remove(ip, link)
    }

    fun forget(link: ClientLink) {
        retired -= link
    }
}
