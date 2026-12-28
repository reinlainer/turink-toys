package com.turink.toys.update

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.IOException

class ApkFileTest {
    private val data = "abc".toByteArray()

    private fun copy(size: Long, out: ByteArrayOutputStream = ByteArrayOutputStream(), onProgress: (Float) -> Unit = {}) =
        ApkFile.copyExactly(data.inputStream(), out, size, onProgress)

    @Test
    fun 그대로_옮기고_체크섬을_돌려준다() {
        val out = ByteArrayOutputStream()
        var last = 0f
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", copy(3, out) { last = it })
        assertArrayEquals(data, out.toByteArray())
        assertEquals(1f, last)
    }

    @Test
    fun 덜_받으면_연결_문제로_본다() {
        assertThrows(IOException::class.java) { copy(4) }
    }

    @Test
    fun 알려진_크기보다_크면_받지_않는다() {
        val e = assertThrows(UpdateException::class.java) { copy(2) }
        assertEquals(InstallState.Reason.DAMAGED, e.reason)
    }
}
