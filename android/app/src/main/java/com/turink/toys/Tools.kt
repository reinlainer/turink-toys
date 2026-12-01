package com.turink.toys

import com.turink.toys.core.Tool
import com.turink.toys.directbridge.DirectBridgeTool
import com.turink.toys.neuroreson.NeuroResonTool

/** 셸에 올라가는 도구 목록. 새 도구는 모듈을 만들어 계약을 채운 뒤 여기에 한 줄을 더한다. */
object Tools {
    val all: List<Tool> = listOf(DirectBridgeTool, NeuroResonTool)

    fun byId(id: String?): Tool? = all.firstOrNull { it.id == id }
}
