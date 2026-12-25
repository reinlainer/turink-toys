package com.turink.toys.directbridge

import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * 공유 중에 연결된 기기 목록을 만든다. 그룹의 기기 목록, 프록시에 연결해 온 IP, Bonjour로 찾은 이름을 합쳐
 * 몇 초마다 화면에 알린다. 이름 찾기는 기다림이 있어 한 줄의 작업 스레드에서 차례로 한다.
 */
class DeviceTracker(
    private val names: DeviceNames,
    private val activeIps: () -> Set<String>,
    private val refreshGroup: () -> Unit,
    private val publish: (List<ConnectedDevice>) -> Unit,
) {
    @Volatile private var session: Session? = null

    fun start(ownerAddress: String) {
        session?.close()
        session = Session(ownerAddress).also { it.open() }
    }

    fun update(clients: List<GroupClient>) {
        session?.update(clients)
    }

    fun stop() {
        session?.close()
        session = null
        publish(emptyList())
    }

    /** 그룹을 한 번 열 때마다 새로 만든다. 닫힌 뒤 늦게 끝난 작업은 화면에 알리지 않는다. */
    private inner class Session(ownerAddress: String) {
        private val executor: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor { r ->
            Thread(r, "devices").apply { isDaemon = true }
        }
        private val finder = NameFinder(ownerAddress)
        private var clients: List<GroupClient> = emptyList()
        private val found = HashMap<String, FoundName>()
        private val tries = HashMap<String, Try>()

        fun open() {
            executor.scheduleWithFixedDelay({ tick() }, 0, TICK_SECONDS, TimeUnit.SECONDS)
        }

        fun update(list: List<GroupClient>) = runCatching {
            executor.execute {
                clients = list
                tick(refresh = false)
            }
        }

        fun close() {
            executor.shutdownNow()
        }

        private fun tick(refresh: Boolean = true) {
            // 연결 알림은 기기가 IP를 받기 전에 오므로, IP가 채워지도록 그룹 정보를 다시 읽는다.
            if (refresh) refreshGroup()
            val active = activeIps()
            // 프록시에 연결해 온 IP에는 떠난 기기의 것도 있을 수 있으므로, 그룹이 IP를 알려 주지 않는 기기가 있을 때만 함께 본다.
            val clientIps = clients.mapNotNull { it.ip }
            val ips = (if (clientIps.size < clients.size) clientIps + active else clientIps).toSet()
            found.keys.retainAll(ips)
            tries.keys.retainAll(ips)
            val now = System.currentTimeMillis()
            val due = ips.filter { it !in found && (tries[it]?.next ?: 0L) <= now }
            if (due.isNotEmpty()) {
                // 이름 찾기는 1초 넘게 걸린다. 한도를 넘은 기기가 다시 붙었을 때 바로 막도록 IP를 아는 대로 먼저 알린다.
                announce(active)
                found += finder.lookup(due)
                due.forEach { ip ->
                    if (ip !in found) {
                        val count = (tries[ip]?.count ?: 0) + 1
                        tries[ip] = Try(count, now + if (count < QUICK_TRIES) QUICK_RETRY_MS else SLOW_RETRY_MS)
                    }
                }
            }
            announce(active)
        }

        private fun announce(active: Set<String>) {
            val devices = Devices.merge(clients, found, active, names::remembered)
            devices.forEach { d -> d.ip?.let { found[it] }?.let { names.remember(d.key, it) } }
            if (session === this) publish(devices)
        }
    }

    private data class Try(val count: Int, val next: Long)

    companion object {
        private const val TICK_SECONDS = 3L
        private const val QUICK_TRIES = 3
        private const val QUICK_RETRY_MS = 5_000L
        // 잠든 iPad처럼 답하지 않는 기기는 깨어날 때를 기다려 30초마다 다시 묻는다.
        private const val SLOW_RETRY_MS = 30_000L
    }
}
