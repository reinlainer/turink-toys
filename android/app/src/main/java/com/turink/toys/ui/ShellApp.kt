package com.turink.toys.ui

import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.dp
import androidx.core.graphics.drawable.toDrawable
import com.turink.toys.Route
import com.turink.toys.ShellToolHost
import com.turink.toys.Tools
import com.turink.toys.core.LocalShellColors
import com.turink.toys.core.Motion
import com.turink.toys.core.ShellTheme
import com.turink.toys.core.ThemeMode
import kotlinx.coroutines.channels.Channel

private data class Frame(val route: Route, val depth: Int)

/** 셸의 뿌리: 테마, 시스템 막대, 화면 전환, 알림 줄. */
@Composable
fun ShellApp(env: ShellEnv, exit: () -> Unit) {
    val nav = env.nav
    val system = isSystemInDarkTheme()
    val dark = when (env.settings.themeMode) {
        ThemeMode.SYSTEM -> system
        ThemeMode.LIGHT -> false
        ThemeMode.DARK -> true
    }
    ShellTheme(dark) {
        val colors = LocalShellColors.current
        SystemBars(dark, colors.page.toArgb())
        Surface(Modifier.fillMaxSize(), color = colors.page, contentColor = colors.ink) {
            CompositionLocalProvider(LocalShell provides env) {
                Box(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.systemBars.union(WindowInsets.displayCutout).only(WindowInsetsSides.Horizontal))) {
                    BackHandler(enabled = nav.stack.depth > 1) { nav.back() }
                    Routes(env, exit)
                    Messages(nav.messages)
                    UpdateSheet()
                }
            }
        }
    }
}

/** 테마가 바뀌면 상태 막대·내비게이션 막대 아이콘 색과 창 배경(첫 프레임 전 깜박임 방지)을 맞춘다. */
@Composable
private fun SystemBars(dark: Boolean, pageColor: Int) {
    val activity = LocalActivity.current as ComponentActivity
    DisposableEffect(dark, pageColor) {
        val style = SystemBarStyle.auto(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT) { dark }
        activity.enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
        activity.window.setBackgroundDrawable(pageColor.toDrawable())
        onDispose { }
    }
}

@Composable
private fun Routes(env: ShellEnv, exit: () -> Unit) {
    val nav = env.nav
    val holder = rememberSaveableStateHolder()
    val frame = Frame(nav.stack.top, nav.stack.depth)
    AnimatedContent(frame, Modifier.fillMaxSize(), transitionSpec = { transition(initialState, targetState) }, label = "routes") { shown ->
        holder.SaveableStateProvider(shown.route.stateKey) {
            RouteContent(shown.route, env, exit)
        }
    }
}

/** 앞으로 갈 때는 새 화면이 오른쪽에서 살짝 들어오고, 뒤로 갈 때는 지금 화면이 오른쪽으로 빠지며 아래 화면이 드러난다. */
private fun transition(from: Frame, to: Frame): ContentTransform {
    val forward = to.depth > from.depth
    val offset = { width: Int -> width / 10 }
    return if (forward) {
        (fadeIn(Motion.standard(230, 90)) + slideInHorizontally(Motion.standard(), offset)) togetherWith fadeOut(Motion.standard(90))
    } else {
        (fadeIn(Motion.standard(230, 60)) togetherWith (fadeOut(Motion.standard(160)) + slideOutHorizontally(Motion.standard(), offset)))
            .apply { targetContentZIndex = -1f }
    }
}

@Composable
private fun RouteContent(route: Route, env: ShellEnv, exit: () -> Unit) {
    val nav = env.nav
    when (route) {
        Route.Home -> HomeScreen()
        is Route.Tool -> Tools.byId(route.id)?.let { ToolScreen(it, remember(it) { ShellToolHost(nav, it.id, exit) }) }
        is Route.ToolSettings -> Tools.byId(route.id)?.let { ToolSettingsScreen(it, remember(it) { ShellToolHost(nav, it.id, exit) }) }
        Route.Settings -> SettingsScreen()
        Route.HomeOrder -> HomeOrderScreen()
        Route.About -> AboutScreen()
        is Route.Page -> ToolPageScreen(route.title, { nav.back() }, nav.page(route.key))
    }
}

@Composable
private fun Messages(messages: Channel<String>) {
    val c = LocalShellColors.current
    val host = remember { SnackbarHostState() }
    LaunchedEffect(messages) {
        for (text in messages) host.showSnackbar(text)
    }
    Box(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.navigationBars), contentAlignment = Alignment.BottomCenter) {
        SnackbarHost(host, Modifier.padding(horizontal = 8.dp)) { data ->
            Snackbar(data, containerColor = c.ink, contentColor = c.onInk)
        }
    }
}
