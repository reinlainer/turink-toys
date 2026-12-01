package com.turink.toys

import com.turink.toys.core.QuickStart
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ShortcutPlanTest {
    private fun qs(id: String) = QuickStart(id, "빠른 $id", null, "act-$id")

    private val db = ToolShortcutSource("db", "DirectBridge", "DirectBridge 열기", listOf(qs("share")))
    private val nr = ToolShortcutSource("nr", "NeuroReson", "NeuroReson 열기", listOf(qs("r1"), qs("r2"), qs("r3")))

    @Test
    fun 도구를_번갈아_한_줄씩_가져간다() {
        val ids = ShortcutPlan.build(listOf(db, nr), 4).map { it.id }
        assertEquals(listOf("qs:db:share", "qs:nr:r1", "open:db", "qs:nr:r2"), ids)
    }

    @Test
    fun 개수가_모자라도_도구마다_첫_빠른_시작이_먼저다() {
        val ids = ShortcutPlan.build(listOf(db, nr), 2).map { it.id }
        assertEquals(listOf("qs:db:share", "qs:nr:r1"), ids)
    }

    @Test
    fun 빠른_시작이_없는_도구는_열기_항목이_대신한다() {
        val bare = ToolShortcutSource("x", "엑스", "엑스 열기", emptyList())
        val specs = ShortcutPlan.build(listOf(bare), 4)
        assertEquals(1, specs.size)
        assertEquals("open:x", specs[0].id)
        assertEquals(null, specs[0].actionId)
        assertEquals("엑스", specs[0].shortLabel)
        assertEquals("엑스 열기", specs[0].longLabel)
    }

    @Test
    fun 빠른_시작은_동작을_들고_도구_이름이_긴_이름에_붙는다() {
        val spec = ShortcutPlan.build(listOf(db), 4).first()
        assertEquals("act-share", spec.actionId)
        assertEquals("빠른 share · DirectBridge", spec.longLabel)
    }

    @Test
    fun 최대_개수와_중복과_빈_이름을_지킨다() {
        val dup = db.copy(quickStarts = listOf(qs("a"), qs("a"), QuickStart("blank", " ", null, "z")))
        val specs = ShortcutPlan.build(listOf(dup, nr), 10)
        assertEquals(specs.map { it.id }.distinct(), specs.map { it.id })
        assertTrue(specs.none { it.shortLabel.isBlank() })
        assertEquals(emptyList<ShortcutSpec>(), ShortcutPlan.build(listOf(db), 0))
        assertEquals(3, ShortcutPlan.build(listOf(db, nr), 3).size)
    }
}
