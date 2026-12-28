package com.turink.toys

import com.turink.toys.core.Tool
import com.turink.toys.directbridge.DirectBridgeTool
import com.turink.toys.neuroreson.NeuroResonTool

/** 셸에 올라가는 도구 목록. 새 도구는 모듈을 만들어 계약을 채운 뒤 여기에 한 줄을 더한다. */
object Tools {
    val all: List<Tool> = listOf(DirectBridgeTool, NeuroResonTool)

    val ids: List<String> = all.map { it.id }

    /** 사용자가 고른 도구를 정한 순서로. 홈, 바로가기, 설정의 도구 목록이 함께 쓴다. */
    fun visible(settings: ShellSettings): List<Tool> =
        HomeLayout.visible(ids, settings.order, settings.hidden).mapNotNull(::byId)

    fun byId(id: String?): Tool? = all.firstOrNull { it.id == id }
}
