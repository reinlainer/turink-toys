package com.turink.toys

import androidx.annotation.StringRes

/** 셸이 보여 주는 화면. [Page]는 도구가 요청한 하위 페이지라 다시 만들 수 없어 저장하지 않는다. */
sealed interface Route {
    data object Home : Route
    data class Tool(val id: String) : Route
    data class ToolSettings(val id: String) : Route
    data object Settings : Route
    data object HomeOrder : Route
    data object About : Route
    data class Page(val key: Int, @StringRes val title: Int) : Route

    /** 저장용 문자열. 저장하지 않는 화면은 null. */
    fun encode(): String? = when (this) {
        Home -> "home"
        is Tool -> "tool:$id"
        is ToolSettings -> "toolSettings:$id"
        Settings -> "settings"
        HomeOrder -> "homeOrder"
        About -> "about"
        is Page -> null
    }

    /** 같은 화면이면 같은 값. 화면이 가진 저장 상태(스크롤 위치 등)를 구분하는 열쇠. */
    val stateKey: String get() = encode() ?: "page:${(this as Page).key}"

    companion object {
        fun decode(text: String, knownTool: (String) -> Boolean): Route? = when {
            text == "home" -> Home
            text == "settings" -> Settings
            text == "homeOrder" -> HomeOrder
            text == "about" -> About
            text.startsWith("tool:") -> text.removePrefix("tool:").takeIf(knownTool)?.let(::Tool)
            text.startsWith("toolSettings:") -> text.removePrefix("toolSettings:").takeIf(knownTool)?.let(::ToolSettings)
            else -> null
        }
    }
}

/** 화면 쌓임. 맨 아래는 항상 홈이다. */
data class Backstack(val routes: List<Route> = listOf(Route.Home)) {
    init {
        require(routes.firstOrNull() == Route.Home) { "맨 아래는 홈이어야 한다" }
    }

    val top: Route get() = routes.last()
    val depth: Int get() = routes.size

    fun push(route: Route): Backstack = if (route == top) this else Backstack(routes + route)

    /** 한 화면 뒤로. 홈이면 null. */
    fun pop(): Backstack? = if (routes.size > 1) Backstack(routes.dropLast(1)) else null

    /** 바깥에서 도구를 바로 열 때. 뒤로 가면 홈이 나오도록 쌓는다. */
    fun showTool(id: String): Backstack = if (top == Route.Tool(id)) this else Backstack(listOf(Route.Home, Route.Tool(id)))

    fun encode(): String = routes.mapNotNull { it.encode() }.joinToString("\n")

    companion object {
        fun decode(text: String?, knownTool: (String) -> Boolean): Backstack {
            val decoded = text.orEmpty().lines().mapNotNull { Route.decode(it, knownTool) }
            return Backstack(listOf(Route.Home) + decoded.filter { it != Route.Home })
        }
    }
}
