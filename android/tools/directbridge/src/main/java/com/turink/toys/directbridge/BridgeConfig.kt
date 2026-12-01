package com.turink.toys.directbridge

import android.content.Context
import androidx.core.content.edit
import java.security.SecureRandom
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

enum class SsidProblem { BAD_START, TOO_LONG }
enum class PasswordProblem { TOO_SHORT, NOT_ASCII }

/** 사용자가 정한 Wi-Fi 이름·비밀번호. 한 번 정하면 그대로 유지해 기기가 저장된 Wi-Fi로 다시 붙게 한다. */
class BridgeConfig(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("bridge", Context.MODE_PRIVATE)

    val networkName: String
        get() = prefs.getString(KEY_NAME, null) ?: DEFAULT_NAME.also { save(KEY_NAME, it) }

    val passphrase: String
        get() = prefs.getString(KEY_PASS, null) ?: newPassphrase().also { save(KEY_PASS, it) }

    val port: Int get() = prefs.getInt(KEY_PORT, DEFAULT_PORT)

    fun update(networkName: String, passphrase: String) {
        prefs.edit { putString(KEY_NAME, networkName).putString(KEY_PASS, passphrase) }
        _revision.value += 1
    }

    private fun save(key: String, value: String) = prefs.edit { putString(key, value) }

    companion object {
        // Android는 Wi-Fi Direct 이름이 "DIRECT-" + 영숫자 두 글자로 시작하지 않으면 거부한다(Android 17에서 확인).
        const val PREFIX = "DIRECT-"
        const val DEFAULT_NAME = "DIRECT-Bridge"
        /** HTTP 프록시와 SOCKS5를 함께 받는 포트. Mac 쪽(directbridge 명령, turink-toys 프록시 터널) 기본값과 같아야 한다. */
        const val DEFAULT_PORT = 8282
        const val DEFAULT_OWNER_ADDRESS = "192.168.49.1"
        const val MAX_NAME_BYTES = 32
        const val MAX_PASSWORD = 63
        private const val KEY_NAME = "network_name"
        private const val KEY_PASS = "passphrase"
        private const val KEY_PORT = "port"

        // 메인 화면과 설정 페이지가 같은 값을 보도록, 바뀔 때마다 올라가는 번호를 알린다.
        private val _revision = MutableStateFlow(0)
        val revision: StateFlow<Int> = _revision

        // iPad에서 손으로 입력하기 쉽도록 헷갈리는 글자(0/o, 1/l/i)를 뺀다.
        private const val ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"

        fun newPassphrase(): String {
            val random = SecureRandom()
            return (1..10).map { ALPHABET[random.nextInt(ALPHABET.length)] }.joinToString("")
        }

        private fun isAsciiAlnum(c: Char) = c in 'a'..'z' || c in 'A'..'Z' || c in '0'..'9'

        /** 접두 「DIRECT-」 뒤에 붙는 부분을 검사한다. */
        fun checkSuffix(suffix: String): SsidProblem? = when {
            suffix.length < 2 || !isAsciiAlnum(suffix[0]) || !isAsciiAlnum(suffix[1]) -> SsidProblem.BAD_START
            (PREFIX + suffix).toByteArray(Charsets.UTF_8).size > MAX_NAME_BYTES -> SsidProblem.TOO_LONG
            else -> null
        }

        /** WPA2 비밀번호 규칙: 인쇄 가능한 ASCII 8~63자. */
        fun checkPassword(password: String): PasswordProblem? = when {
            password.any { it.code !in 0x20..0x7E } -> PasswordProblem.NOT_ASCII
            password.length < 8 -> PasswordProblem.TOO_SHORT
            else -> null
        }
    }
}
