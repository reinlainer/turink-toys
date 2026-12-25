package com.turink.toys.directbridge

import java.math.BigDecimal
import java.math.RoundingMode

/** 데이터 양의 표기. 한도와 같은 단위(1 GB = 1,000,000,000바이트)를 쓴다. */
object SizeText {
    const val MB = 1_000_000L
    const val GB = 1_000_000_000L
    private val units = listOf("B" to 1L, "KB" to 1_000L, "MB" to MB, "GB" to GB, "TB" to 1_000L * GB)

    /** 쓴 양. 세 자리쯤으로 줄여 읽기 쉽게 한다: 「1.24 GB」, 「35.2 MB」, 「320 MB」. */
    fun short(bytes: Long): String {
        // 999.6 MB처럼 반올림하면 1000이 되는 값은 다음 단위로 적는다.
        val (unit, size) = units.last { (_, size) -> size == 1L || bytes >= size - size / 2_000 }
        if (size == 1L) return "$bytes B"
        val value = BigDecimal(bytes).divide(BigDecimal(size))
        val digits = when {
            unit == "KB" || value >= BigDecimal("99.95") -> 0
            unit == "MB" || value >= BigDecimal("9.995") -> 1
            else -> 2
        }
        return "${value.setScale(digits, RoundingMode.HALF_UP).toPlainString()} $unit"
    }

    /** 정한 값(한도, 눈금). 줄이지 않고 뒤의 0만 뗀다: 「2 GB」, 「1.5 GB」, 「500 MB」. */
    fun exact(bytes: Long): String {
        val (unit, size) = units.last { (_, size) -> size == 1L || bytes >= size }
        return "${BigDecimal(bytes).divide(BigDecimal(size)).stripTrailingZeros().toPlainString()} $unit"
    }

    /** 입력한 GB 값을 바이트로 바꾼다. 숫자가 아니거나 1 MB보다 작거나 너무 크면 null. */
    fun parseGb(text: String): Long? {
        val value = text.trim().replace(',', '.').toBigDecimalOrNull() ?: return null
        if (value <= BigDecimal.ZERO || value > MAX_GB) return null
        // 1 MB 아래는 쓸모가 없으므로 버린다.
        return (value.multiply(BigDecimal(1_000)).setScale(0, RoundingMode.DOWN).toLong() * MB).takeIf { it >= MB }
    }

    /** [parseGb]로 되돌릴 수 있는 GB 값. */
    fun toGb(bytes: Long): String = BigDecimal(bytes).divide(BigDecimal(GB)).stripTrailingZeros().toPlainString()

    private val MAX_GB = BigDecimal(9_999)
}
