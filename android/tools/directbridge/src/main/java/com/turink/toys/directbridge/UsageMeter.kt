package com.turink.toys.directbridge

/**
 * 프록시가 IP별로 센 양을 기기의 몫으로 옮겨 장부에 적고, 하루 한도를 넘었거나 접속을 끊은 기기를 막는다.
 * 한 작업 스레드에서만 부른다.
 */
class UsageMeter(
    private val links: ClientLinks,
    private val ledger: UsageLedger,
    private val rules: () -> LimitRules,
    /** 접속을 끊고 다시 받지 않는 기기. */
    private val held: () -> Set<String>,
) {
    private var devices: List<ConnectedDevice> = emptyList()
    private var owners: Map<String, String> = emptyMap()

    /** 지금 연결된 기기 가운데 하루 한도로 막힌 기기의 key. */
    var blocked: Set<String> = emptySet()
        private set

    /** 1초마다 부른다. 새로 센 양을 옮기고 한도를 다시 판정한다. */
    fun tick() {
        try {
            count()
        } finally {
            // 기록을 읽거나 쓰지 못해도 막는 일은 한다.
            judge()
        }
    }

    /** 기기의 열린 연결을 모두 닫는다. 다시 접속하지 못하게 했으면 새 연결도 받지 않는다. */
    fun disconnect(device: String) {
        judge()
        links().filter { ownerOf(it) == device }.forEach { it.disconnect() }
    }

    /** 「IP → 기기」 표가 바뀌었을 때 부른다. 지금까지 센 양은 앞 표에 따라 옮긴 뒤 새 표를 쓴다. */
    fun update(now: List<ConnectedDevice>) {
        try {
            count()
        } finally {
            try {
                assign(now)
            } finally {
                judge()
            }
        }
    }

    private fun count() {
        ledger.refresh()
        collect()
    }

    private fun assign(now: List<ConnectedDevice>) {
        val before = devices
        devices = now
        owners = ownersByIp(now)
        val present = now.associateBy { it.key }
        // IP를 모르던 기기가 떠났으면 주인을 모르는 통신이 그 기기의 것일 수 있다. 남은 기기의 몫으로 옮기지 않는다.
        val ambiguous = before.any { it.ip == null && it.key !in present } || (before.isNotEmpty() && now.isEmpty())
        links.current().forEach { link ->
            val owner = link.owner
            val next = link.ip?.let(owners::get)
            when {
                owner == null -> if (ambiguous) links.retire(link) else if (next != null) claim(link, next)
                next == owner -> Unit
                next == null && present[owner]?.let { it.ip == null } == true -> {
                    // 그룹이 IP를 알려 주지 않아 짐작으로 이었던 기기라면, 짐작이 풀린 뒤의 양은 그 기기의 것이라고 할 수 없다.
                    link.owner = null
                    links.retire(link)
                }
                else -> links.retire(link)
            }
        }
        now.forEach { d ->
            if (d.stableKey || d.key.startsWith(ConnectedDevice.KEY_IP)) ledger.remember(UsageDevice(d.key, d.autoName, d.kind))
        }
    }

    private fun collect() {
        // 새 통신은 다음 표를 기다리지 않고 지금 표로 바로 주인을 찾는다. 다시 연결한 기기를 곧바로 막기 위해서다.
        links.current().forEach { link ->
            if (link.owner == null) link.ip?.let(owners::get)?.let { claim(link, it) }
            record(link)
        }
        links.retired().forEach { link ->
            // 끝났는지를 먼저 보아야, 마지막으로 더한 양을 꺼내지 않고 버리는 일이 없다.
            val finished = link.idle
            record(link)
            if (finished) links.forget(link)
        }
    }

    private fun record(link: ClientLink) {
        val traffic = link.take()
        if (traffic.isEmpty) return
        val owner = link.owner
        val hour = ledger.add(owner ?: UsageLedger.UNKNOWN, traffic)
        if (owner == null) link.unclaimed[hour] = (link.unclaimed[hour] ?: Traffic()) + traffic
    }

    private fun claim(link: ClientLink, owner: String) {
        link.owner = owner
        link.unclaimed.forEach { (hour, traffic) -> ledger.move(hour, UsageLedger.UNKNOWN, owner, traffic) }
        link.unclaimed.clear()
    }

    private fun judge() {
        ledger.publish()
        val today = ledger.today.value
        val rules = rules()
        val held = held()
        fun overLimit(device: String) = today != null && rules.isBlocked(device, today)
        links().forEach { link ->
            val owner = ownerOf(link)
            link.refuse(
                when {
                    owner == null -> null
                    owner in held -> Refusal.HOLD
                    overLimit(owner) -> Refusal.LIMIT
                    else -> null
                },
            )
        }
        blocked = devices.map { it.key }.filter(::overLimit).toSet()
    }

    private fun links() = links.current() + links.retired()

    /** 통신을 하는 기기. 막 시작해 아직 옮겨 적지 않은 통신은 지금 표로 찾는다. IP를 내놓은 통신은 표로 찾을 수 없다. */
    private fun ownerOf(link: ClientLink): String? = link.owner ?: link.ip?.takeIf { links.isCurrent(link) }?.let(owners::get)

    /** 두 기기가 같은 IP로 보이면 어느 쪽인지 알 수 없으므로 잇지 않는다. */
    private fun ownersByIp(list: List<ConnectedDevice>): Map<String, String> = buildMap {
        list.groupBy { it.ip }.forEach { (ip, sharing) -> if (ip != null) sharing.singleOrNull()?.let { put(ip, it.key) } }
    }
}
