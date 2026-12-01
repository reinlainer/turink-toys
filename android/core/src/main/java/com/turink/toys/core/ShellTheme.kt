package com.turink.toys.core

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

/**
 * 셸의 색. 셸은 무채색 작업대이고 버튼과 스위치는 잉크색을 쓴다. 색은 도구가 가진다([ToolAccent]).
 * 도구 화면도 이 바탕색 위에 그리며, 밝은·어두운 화면 여부는 [dark]로 안다.
 */
@Immutable
data class ShellColors(
    val page: Color,
    val surface: Color,
    val surface2: Color,
    val ink: Color,
    val ink2: Color,
    val ink3: Color,
    val line: Color,
    val press: Color,
    /** 잉크색 버튼 위 글자. */
    val onInk: Color,
    val error: Color,
    val dark: Boolean,
)

val LightShellColors = ShellColors(
    page = Color(0xFFF3F4F6), surface = Color(0xFFFFFFFF), surface2 = Color(0xFFEEF0F3),
    ink = Color(0xFF15191C), ink2 = Color(0xFF4F5964), ink3 = Color(0xFF808A95),
    line = Color(0xFFE6E9ED), press = Color(0x0D0F1923), onInk = Color(0xFFFFFFFF),
    error = Color(0xFFD9452B), dark = false,
)

val DarkShellColors = ShellColors(
    page = Color(0xFF0F1114), surface = Color(0xFF1A1D22), surface2 = Color(0xFF23272D),
    ink = Color(0xFFECEFF2), ink2 = Color(0xFFAAB3BC), ink3 = Color(0xFF7F8A94),
    line = Color(0xFF2A2E35), press = Color(0x0FFFFFFF), onInk = Color(0xFF15191C),
    error = Color(0xFFFF8A73), dark = true,
)

val LocalShellColors = staticCompositionLocalOf { LightShellColors }

/** 화면 밝기 설정. 셸 설정에 저장한다. */
enum class ThemeMode(val key: String) {
    SYSTEM("system"), LIGHT("light"), DARK("dark");

    companion object {
        fun from(key: String?) = entries.firstOrNull { it.key == key } ?: SYSTEM
    }
}

@Composable
fun ShellTheme(dark: Boolean, content: @Composable () -> Unit) {
    val c = if (dark) DarkShellColors else LightShellColors
    val base = if (dark) darkColorScheme() else lightColorScheme()
    val scheme = base.copy(
        primary = c.ink, onPrimary = c.onInk, background = c.page, onBackground = c.ink,
        surface = c.surface, onSurface = c.ink, onSurfaceVariant = c.ink2,
        surfaceContainerLowest = c.surface, surfaceContainerLow = c.surface, surfaceContainer = c.surface,
        surfaceContainerHigh = c.surface, surfaceContainerHighest = c.surface2,
        outline = c.ink3, outlineVariant = c.line, error = c.error,
    )
    CompositionLocalProvider(LocalShellColors provides c) {
        MaterialTheme(colorScheme = scheme, content = content)
    }
}
