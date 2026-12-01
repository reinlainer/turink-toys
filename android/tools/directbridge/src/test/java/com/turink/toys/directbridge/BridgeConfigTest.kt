package com.turink.toys.directbridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BridgeConfigTest {
    @Test
    fun suffixNeedsTwoAlphanumericStart() {
        assertNull(BridgeConfig.checkSuffix("Bridge"))
        assertNull(BridgeConfig.checkSuffix("a1"))
        assertEquals(SsidProblem.BAD_START, BridgeConfig.checkSuffix(""))
        assertEquals(SsidProblem.BAD_START, BridgeConfig.checkSuffix("a"))
        assertEquals(SsidProblem.BAD_START, BridgeConfig.checkSuffix("a-b"))
        assertEquals(SsidProblem.BAD_START, BridgeConfig.checkSuffix("-ab"))
        assertEquals(SsidProblem.BAD_START, BridgeConfig.checkSuffix("가나"))
    }

    @Test
    fun suffixLimitsUtf8Bytes() {
        val fits = "ab" + "c".repeat(BridgeConfig.MAX_NAME_BYTES - BridgeConfig.PREFIX.length - 2)
        assertNull(BridgeConfig.checkSuffix(fits))
        assertEquals(SsidProblem.TOO_LONG, BridgeConfig.checkSuffix(fits + "c"))
        // 한글은 글자당 3바이트다.
        assertEquals(SsidProblem.TOO_LONG, BridgeConfig.checkSuffix("ab" + "가".repeat(8)))
    }

    @Test
    fun passwordRules() {
        assertNull(BridgeConfig.checkPassword("abcd1234"))
        assertNull(BridgeConfig.checkPassword("a b!@#\$%^"))
        assertEquals(PasswordProblem.TOO_SHORT, BridgeConfig.checkPassword("abc1234"))
        assertEquals(PasswordProblem.NOT_ASCII, BridgeConfig.checkPassword("비밀번호비밀번호비밀"))
        assertEquals(PasswordProblem.NOT_ASCII, BridgeConfig.checkPassword("abcd\t1234"))
    }

    @Test
    fun generatedPassphraseIsValid() {
        repeat(20) {
            val p = BridgeConfig.newPassphrase()
            assertEquals(10, p.length)
            assertTrue(BridgeConfig.checkPassword(p) == null)
        }
    }
}
