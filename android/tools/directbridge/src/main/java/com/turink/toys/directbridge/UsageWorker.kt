package com.turink.toys.directbridge

import java.time.LocalDate
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/** 공유하는 동안 1초마다 사용량을 옮겨 적고 막을 기기를 판정한다. 저장은 15초마다, 그리고 공유를 끝낼 때 한다. */
class UsageWorker(
    private val server: RelayServer,
    private val ledger: UsageLedger,
    private val rules: () -> LimitRules,
    held: () -> Set<String>,
    /** 한도로 막힌 기기, 날짜, 한도 규칙 가운데 하나라도 바뀌면 작업 스레드에서 부른다. */
    private val onBlocked: (Set<String>) -> Unit,
) {
    private val executor: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "usage").apply { isDaemon = true }
    }
    private val meter = UsageMeter(server.links, ledger, rules, held)
    private var ticks = 0
    private var reported: Any? = null
    private var prunedOn: LocalDate? = null

    fun start() {
        // 한 차례의 오류를 밖으로 던지면 반복이 멈춰 한도도 멈춘다.
        executor.scheduleWithFixedDelay({
            usingStorage { meter.tick() }
            report()
            if (++ticks % FLUSH_TICKS == 0) usingStorage { ledger.flush() }
            prune()
        }, 0, 1, TimeUnit.SECONDS)
    }

    fun update(devices: List<ConnectedDevice>) = submit {
        usingStorage { meter.update(devices) }
        report()
    }

    fun disconnect(device: String) = submit { meter.disconnect(device) }

    private fun submit(work: () -> Unit) {
        try {
            executor.execute(work)
        } catch (e: RejectedExecutionException) {
            // 공유를 끝낸 뒤 늦게 온 일이다.
        }
    }

    /** 서버를 멈춘 뒤에 부른다. 처리하던 연결이 끝나기를 기다려 남은 양까지 적고 저장한다. */
    fun stop() {
        executor.execute {
            server.awaitStopped(STOP_WAIT_MS)
            usingStorage { meter.tick() }
            usingStorage { ledger.flush() }
        }
        executor.shutdown()
    }

    private fun report() {
        // 떠난 기기의 막힘이 풀리는 때(자정, 한도 변경)도 알려야 그 기기의 알림을 내릴 수 있다.
        val now = Triple(meter.blocked, ledger.today.value?.date, rules())
        if (now == reported) return
        reported = now
        onBlocked(meter.blocked)
    }

    private fun prune() {
        val date = ledger.today.value?.date ?: return
        if (date == prunedOn) return
        prunedOn = date
        usingStorage { ledger.prune() }
    }

    private companion object {
        const val FLUSH_TICKS = 15
        const val STOP_WAIT_MS = 1_000L
    }
}
