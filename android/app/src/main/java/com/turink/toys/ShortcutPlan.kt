package com.turink.toys

import com.turink.toys.core.QuickStart

/** 앱 바로가기 한 줄. 인텐트와 아이콘은 만드는 쪽에서 [toolId], [actionId]로 채운다. */
data class ShortcutSpec(
    val id: String,
    val toolId: String,
    val actionId: String?,
    val shortLabel: String,
    val longLabel: String,
)

data class ToolShortcutSource(
    val toolId: String,
    val toolName: String,
    /** 「도구 열기」 항목의 긴 이름(현재 앱 언어). */
    val openLabel: String,
    val quickStarts: List<QuickStart>,
)

/** 런처가 보여 줄 수 있는 개수 안에서 바로가기를 고른다. */
object ShortcutPlan {

    /**
     * 도구마다 [빠른 시작들, 도구 열기] 순으로 줄을 세우고, 도구를 번갈아 한 줄씩 가져간다.
     * 개수가 모자라도 도구마다 첫 빠른 시작이 먼저 들어가고, 빠른 시작이 없는 도구는 열기 항목이 대신한다.
     */
    fun build(sources: List<ToolShortcutSource>, max: Int): List<ShortcutSpec> {
        if (max <= 0) return emptyList()
        val queues = sources.map { source ->
            val quick = source.quickStarts
                .filter { it.label.isNotBlank() }
                .map {
                    ShortcutSpec(
                        id = "qs:${source.toolId}:${it.id}",
                        toolId = source.toolId,
                        actionId = it.actionId,
                        shortLabel = it.label,
                        longLabel = "${it.label} · ${source.toolName}",
                    )
                }
            val open = ShortcutSpec("open:${source.toolId}", source.toolId, null, source.toolName, source.openLabel)
            ArrayDeque(quick + open)
        }
        val result = LinkedHashMap<String, ShortcutSpec>()
        while (result.size < max && queues.any { it.isNotEmpty() }) {
            for (queue in queues) {
                val next = queue.removeFirstOrNull() ?: continue
                if (result.size < max) result.putIfAbsent(next.id, next)
            }
        }
        return result.values.toList()
    }
}
