package com.turink.toys

import org.junit.Assert.assertEquals
import org.junit.Test

class HomeLayoutTest {
    private val all = listOf("a", "b", "c", "d")

    @Test
    fun 저장된_순서가_없으면_등록_순서() {
        assertEquals(all, HomeLayout.ordered(all, emptyList()))
    }

    @Test
    fun 저장된_순서를_따르고_새_도구는_뒤에_붙는다() {
        assertEquals(listOf("c", "a", "b", "d"), HomeLayout.ordered(all, listOf("c", "a")))
    }

    @Test
    fun 없어진_도구와_중복은_걸러낸다() {
        assertEquals(listOf("b", "a", "c", "d"), HomeLayout.ordered(all, listOf("x", "b", "b", "a")))
    }

    @Test
    fun 숨긴_도구는_격자에서_빠진다() {
        val shown = HomeLayout.arrange(all, listOf("d", "c"), setOf("c"), runningFirst = false, running = emptySet())
        assertEquals(listOf("d", "a", "b"), shown)
    }

    @Test
    fun 실행_중인_도구가_앞으로_오고_각_묶음의_순서는_유지된다() {
        val shown = HomeLayout.arrange(all, emptyList(), emptySet(), runningFirst = true, running = setOf("d", "b"))
        assertEquals(listOf("b", "d", "a", "c"), shown)
    }

    @Test
    fun 실행_중_먼저를_끄면_순서_그대로() {
        val shown = HomeLayout.arrange(all, emptyList(), emptySet(), runningFirst = false, running = setOf("d"))
        assertEquals(all, shown)
    }

    @Test
    fun 숨긴_도구는_실행_중이어도_격자에_없다() {
        val shown = HomeLayout.arrange(all, emptyList(), setOf("d"), runningFirst = true, running = setOf("d"))
        assertEquals(listOf("a", "b", "c"), shown)
    }

    @Test
    fun 옮기기는_끝에서_멈춘다() {
        assertEquals(listOf("a", "c", "b", "d"), HomeLayout.move(all, "b", 1))
        assertEquals(all, HomeLayout.move(all, "a", -1))
        assertEquals(all, HomeLayout.move(all, "d", 1))
        assertEquals(all, HomeLayout.move(all, "zz", 1))
    }
}
