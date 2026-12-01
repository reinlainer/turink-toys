package com.turink.toys.neuroreson

/**
 * 바이노럴 프리셋. 왼쪽 귀는 반송파, 오른쪽 귀는 반송파 + 비트 주파수를 듣는다.
 *
 * 반송파 400Hz: 바이노럴 비트는 반송파 400~500Hz 부근에서 가장 뚜렷하게 지각된다는 보고
 * (Perrott & Nelson, 1969)에 맞췄다. 대역별 효과는 연구마다 결론이 갈리므로 문구에서 효능을 단정하지 않는다.
 *
 * [Preset.id]는 저장된 프리셋 값이므로 바꾸면 저장된 설정이 무효가 된다.
 */
const val CARRIER_HZ = 400.0

enum class Band(val label: String) {
    DELTA("Delta"), THETA("Theta"), ALPHA("Alpha"), BETA("Beta"), GAMMA("Gamma"),
}

data class Preset(val id: String, val band: Band, val beatHz: Int) {
    val leftHz: Double get() = CARRIER_HZ
    val rightHz: Double get() = CARRIER_HZ + beatHz
}

val PRESETS: List<Preset> = listOf(
    Preset("binaural-delta-3", Band.DELTA, 3),
    Preset("binaural-theta-6", Band.THETA, 6),
    Preset("binaural-alpha-8", Band.ALPHA, 8),
    Preset("binaural-alpha-10", Band.ALPHA, 10),
    Preset("binaural-beta-18", Band.BETA, 18),
    Preset("binaural-gamma-40", Band.GAMMA, 40),
)

const val DEFAULT_PRESET_ID = "binaural-theta-6"

fun presetById(id: String?): Preset? = PRESETS.firstOrNull { it.id == id }

/** 빠른 선택 타이머(분). null은 무제한. */
val TIMER_OPTIONS: List<Int?> = listOf(null, 15, 30, 45, 60)

const val DEFAULT_TIMER_MINUTES = 45
const val TIMER_MINUTES_MIN = 1
const val TIMER_MINUTES_MAX = 24 * 60

fun isValidTimerMinutes(minutes: Int): Boolean = minutes in TIMER_MINUTES_MIN..TIMER_MINUTES_MAX

fun minutesToMs(minutes: Int?): Long? = minutes?.let { it * 60_000L }

/** 주파수 표기. 정수면 소수점 없이 쓴다. */
fun formatHz(hz: Double): String =
    if (hz == Math.rint(hz)) hz.toLong().toString() else hz.toString()
