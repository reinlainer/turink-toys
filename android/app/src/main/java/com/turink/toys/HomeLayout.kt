package com.turink.toys

/** 홈의 도구 배치. 설정(순서, 숨김, 실행 중 먼저)과 지금 실행 중인 도구로 보여 줄 순서를 정한다. */
object HomeLayout {

    /** 저장된 순서를 따르되 모르는 도구는 빼고, 저장된 적 없는 새 도구는 등록 순서대로 뒤에 붙인다. */
    fun ordered(toolIds: List<String>, saved: List<String>): List<String> {
        val known = toolIds.toSet()
        val kept = saved.filter { it in known }.distinct()
        return kept + toolIds.filter { it !in kept }
    }

    /** 홈 격자에 보여 줄 도구. 숨긴 도구는 빼고, 켜져 있으면 실행 중인 도구를 앞으로(각 묶음의 순서는 유지). */
    fun arrange(
        toolIds: List<String>,
        saved: List<String>,
        hidden: Set<String>,
        runningFirst: Boolean,
        running: Set<String>,
    ): List<String> {
        val visible = ordered(toolIds, saved).filter { it !in hidden }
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
