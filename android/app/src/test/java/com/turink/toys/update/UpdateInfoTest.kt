package com.turink.toys.update

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdateInfoTest {
    private val base = "https://example.test/releases/download/"

    private fun json(
        url: String = "${base}android-v0.3.0/app.apk",
        sha: String = "a".repeat(64),
        size: Long = 100,
        notes: String = """{"ko": ["하나", "둘"], "en": ["one"]}""",
    ) = """{"versionCode": 3, "versionName": "0.3.0", "minSdk": 29, "url": "$url", "size": $size, "sha256": "$sha", "notes": $notes}"""

    private fun rejects(text: String) {
        assertThrows(IllegalArgumentException::class.java) { UpdateInfo.parse(text, base) }
    }

    @Test
    fun 버전_정보를_읽는다() {
        val info = UpdateInfo.parse(json(), base)
        assertEquals(3L, info.versionCode)
        assertEquals("0.3.0", info.versionName)
        assertEquals(listOf("one"), info.notesFor("en"))
        assertEquals(listOf("하나", "둘"), info.notesFor("ko"))
    }

    @Test
    fun 지원하지_않는_언어는_앱의_기본_언어로() {
        assertEquals(listOf("하나", "둘"), UpdateInfo.parse(json(), base).notesFor("ja"))
    }

    @Test
    fun 더_높은_버전이고_기기가_지원할_때만_업데이트다() {
        val info = UpdateInfo.parse(json(), base)
        assertTrue(info.isUpdateFor(2, 36))
        assertFalse(info.isUpdateFor(3, 36))
        assertFalse(info.isUpdateFor(4, 36))
        assertFalse(info.isUpdateFor(2, 28))
    }

    @Test
    fun 잘못된_정보는_거절한다() {
        rejects("")
        rejects("<html></html>")
        rejects("{}")
        rejects(json(url = "https://evil.test/app.apk"))
        rejects(json(sha = "abc"))
        rejects(json(size = 0))
        rejects(json(notes = """{"ko": ["하나"]}"""))
    }

    @Test
    fun 이미_찾은_새_버전은_확인이_실패해도_남는다() {
        val found = UpdateCheck(checking = true, result = UpdateCheck.Result.Available(UpdateInfo.parse(json(), base)))
        assertEquals("0.3.0", found.failed().available?.versionName)
        assertFalse(found.failed().checking)
        assertEquals(UpdateCheck.Result.Failed, UpdateCheck(result = UpdateCheck.Result.Latest).failed().result)
        assertEquals(UpdateCheck.Result.Failed, UpdateCheck().failed().result)
    }
}
