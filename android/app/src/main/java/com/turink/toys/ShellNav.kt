package com.turink.toys

import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.turink.toys.core.ActionResult
import com.turink.toys.core.ToolHost
import kotlinx.coroutines.channels.Channel

/**
 * 셸의 화면 이동과 바깥(홈 카드, 알림, 바로가기)에서 온 동작의 뒷처리를 맡는다.
 * 화면 쌓임은 Compose 상태라 바뀌면 화면이 다시 그려진다.
 */
class ShellNav(initial: Backstack = Backstack()) {

    var stack by mutableStateOf(initial)
        private set

    /** 도구 화면이 처리해야 하는 동작. 도구 화면이 가져가거나 그 화면을 떠나면 없어진다. */
    private var launch by mutableStateOf<Pair<String, String>?>(null)

    /** 사용자에게 알릴 문구. 화면 아래 알림 줄이 하나씩 꺼내 보여 준다. */
    val messages = Channel<String>(Channel.BUFFERED)

    private val pages = HashMap<Int, @Composable () -> Unit>()
    private var nextPageKey = 0

    fun push(route: Route) {
        stack = stack.push(route)
    }

    /** 한 화면 뒤로. 더 갈 곳이 없으면(홈) false. */
    fun back(): Boolean {
        val popped = stack.pop() ?: return false
        if (stack.top is Route.Tool) launch = null
        stack = popped
        return true
    }

    fun goHome() {
        stack = Backstack()
        launch = null
    }

    fun showTool(toolId: String, launchAction: String? = null) {
        stack = stack.showTool(toolId)
        launch = launchAction?.let { toolId to it }
    }

    fun launchActionFor(toolId: String): String? = launch?.takeIf { it.first == toolId }?.second

    fun consumeLaunchAction(toolId: String) {
        if (launch?.first == toolId) launch = null
    }

    fun message(text: String) {
        messages.trySend(text)
    }

    /**
     * 도구 동작의 결과를 처리한다.
     * [external]은 알림·바로가기처럼 앱 바깥에서 온 요청이다. 그때는 처리가 끝나도 도구 화면을 보여 주고,
     * 홈 안에서 누른 버튼이면 화면을 옮기지 않는다.
     */
    fun onResult(toolId: String, actionId: String, result: ActionResult, external: Boolean) {
        when (result) {
            ActionResult.Done -> if (external) showTool(toolId)
            ActionResult.OpenScreen -> showTool(toolId, actionId)
            is ActionResult.Message -> {
                if (external) showTool(toolId)
                message(result.text)
            }
        }
    }

    fun openPage(@StringRes title: Int, content: @Composable () -> Unit) {
        val alive = stack.routes.filterIsInstance<Route.Page>().map { it.key }.toSet()
        pages.keys.retainAll(alive)
        val key = nextPageKey++
        pages[key] = content
        push(Route.Page(key, title))
    }

    /** 하위 페이지 내용. 화면을 다시 만든 뒤에는 없다. */
    fun page(key: Int): (@Composable () -> Unit)? = pages[key]
}

/** 도구 화면이 셸에 부탁하는 일을 [ShellNav]로 잇는다. */
class ShellToolHost(
    private val nav: ShellNav,
    private val toolId: String,
    private val exit: () -> Unit,
) : ToolHost {
    override fun back() {
        if (!nav.back()) exit()
    }

    override fun openSettings() = nav.push(Route.ToolSettings(toolId))

    override fun openPage(title: Int, content: @Composable () -> Unit) = nav.openPage(title, content)

    override val launchAction: String? get() = nav.launchActionFor(toolId)

    override fun consumeLaunchAction() = nav.consumeLaunchAction(toolId)
}
