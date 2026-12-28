package com.turink.toys

/** 어떤 도구를 어떤 순서로 보여 줄지 정한다. 재료는 설정(순서, 숨김, 실행 중 먼저)과 지금 실행 중인 도구다. */
object HomeLayout {

    /** 저장된 순서를 따르되 모르는 도구는 빼고, 저장된 적 없는 새 도구는 등록 순서대로 뒤에 붙인다. */
    fun ordered(toolIds: List<String>, saved: List<String>): List<String> {
        val known = toolIds.toSet()
        val kept = saved.filter { it in known }.distinct()
        return kept + toolIds.filter { it !in kept }
    }

    /** 사용자가 고른 도구. 하나는 늘 보여야 하므로, 모두 숨긴 값이 저장되어 있으면 순서상 첫 도구를 보여 준다. */
    fun visible(toolIds: List<String>, saved: List<String>, hidden: Set<String>): List<String> {
        val ordered = ordered(toolIds, saved)
        return ordered.filter { it !in hidden }.ifEmpty { ordered.take(1) }
    }

    /** [id]를 보이거나 숨긴 뒤의 숨김 목록. 마지막 하나를 숨기려 하면 지금 보이는 상태를 그대로 둔다. */
    fun hiddenAfter(
        toolIds: List<String>,
        saved: List<String>,
        hidden: Set<String>,
        id: String,
        show: Boolean,
    ): Set<String> {
        val now = visible(toolIds, saved, hidden).toSet()
        val next = (if (show) now + id else now - id).ifEmpty { now }
        return toolIds.toSet() - next
    }

    /** 홈 격자에 보여 줄 도구. 고른 도구만 두고, 켜져 있으면 실행 중인 도구를 앞으로(각 묶음의 순서는 유지). */
    fun arrange(
        toolIds: List<String>,
        saved: List<String>,
        hidden: Set<String>,
        runningFirst: Boolean,
        running: Set<String>,
    ): List<String> {
        val visible = visible(toolIds, saved, hidden)
        if (!runningFirst) return visible
        val (on, off) = visible.partition { it in running }
        return on + off
    }

    /** [id]를 [delta]칸 옮긴다. 범위를 벗어나면 끝에서 멈추고, 목록에 없으면 그대로 둔다. */
    fun move(ids: List<String>, id: String, delta: Int): List<String> {
        val from = ids.indexOf(id)
        if (from < 0) return ids
        val to = (from + delta).coerceIn(0, ids.lastIndex)
        if (to == from) return ids
        return ids.toMutableList().apply { add(to, removeAt(from)) }
    }
}
