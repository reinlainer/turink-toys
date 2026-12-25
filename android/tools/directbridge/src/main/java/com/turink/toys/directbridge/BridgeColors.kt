package com.turink.toys.directbridge

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import com.turink.toys.core.LightShellColors
import com.turink.toys.core.LocalShellColors
import com.turink.toys.core.ShellColors

/**
 * 도구 화면이 쓰는 색. 바탕과 글자는 셸의 색을 따르고, 강조색(브랜드)과 오류색, 안내 상자색은 도구가 가진다.
 * 강조색은 [DirectBridgeTool.accent]에서 가져온다.
 */
@Immutable
data class BridgeColors(
    val b1: Color, val b2: Color, val b3: Color,
    val tint: Color, val onTint: Color,
    val card: Color, val text: Color, val sub: Color,
    val divider: Color, val segment: Color, val disabled: Color, val onDisabled: Color,
    val glyphOff: Color, val noteBg: Color,
    /** 사용량 그래프에서 모바일 데이터와 그 밖(Wi-Fi 등)의 색. 색각 이상이 있어도 구분되는 짝이다. */
    val usageCellular: Color, val usageOther: Color,
    val errBg: Color, val errIcon: Color, val errTitle: Color, val errBody: Color, val errAction: Color,
)

fun bridgeColors(shell: ShellColors): BridgeColors {
    val a = DirectBridgeTool.accent.of(shell.dark)
    val (b1, _, b3) = a.gradient
    val shared = BridgeColors(
        b1 = b1, b2 = a.solid, b3 = b3, tint = a.tint, onTint = a.onTint,
        card = shell.surface, text = shell.ink, sub = shell.ink2,
        divider = shell.line, segment = shell.surface2, disabled = shell.line, onDisabled = shell.ink3,
        glyphOff = Color.Unspecified, noteBg = shell.surface2,
        usageCellular = if (shell.dark) b1 else a.solid, usageOther = Color(0xFF12A594),
        errBg = Color.Unspecified, errIcon = Color.Unspecified, errTitle = Color.Unspecified,
        errBody = Color.Unspecified, errAction = Color.Unspecified,
    )
    return if (!shell.dark) shared.copy(
        glyphOff = Color(0xFFC9CDD5),
        errBg = Color(0xFFFFF1EE), errIcon = Color(0xFFD9452B), errTitle = Color(0xFF7A1F10),
        errBody = Color(0xFF8A3B2D), errAction = Color(0xFFC2381F),
    ) else shared.copy(
        glyphOff = Color(0xFF3A3E46),
        errBg = Color(0xFF3A1F1A), errIcon = Color(0xFFFF8A73), errTitle = Color(0xFFFFB4A6),
        errBody = Color(0xFFF2C4BA), errAction = Color(0xFFFF8A73),
    )
}

val LocalBridgeColors = staticCompositionLocalOf { bridgeColors(LightShellColors) }

/** 도구 화면과 설정 페이지를 감싼다. 셸의 밝기를 따라 색을 정한다. */
@Composable
fun BridgeTheme(content: @Composable () -> Unit) {
    val shell = LocalShellColors.current
    val colors = remember(shell) { bridgeColors(shell) }
    CompositionLocalProvider(LocalBridgeColors provides colors, content = content)
}
