package com.turink.toys

import com.turink.toys.core.ActionResult
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NavigationTest {
    private val known = { id: String -> id == "a" || id == "b" }

    @Test
    fun 뒤로_가면_홈에서_멈춘다() {
        val nav = ShellNav()
        nav.push(Route.Settings)
        nav.push(Route.About)
        assertTrue(nav.back())
        assertEquals(Route.Settings, nav.stack.top)
        assertTrue(nav.back())
        assertFalse(nav.back())
        assertEquals(Route.Home, nav.stack.top)
    }

    @Test
    fun 같은_화면을_연속으로_쌓지_않는다() {
        val nav = ShellNav()
        nav.push(Route.Settings)
        nav.push(Route.Settings)
        assertEquals(2, nav.stack.depth)
    }

    @Test
    fun 바깥에서_도구를_열면_뒤로_갔을_때_홈이_나온다() {
        val nav = ShellNav()
        nav.push(Route.Settings)
        nav.showTool("a")
        assertEquals(listOf(Route.Home, Route.Tool("a")), nav.stack.routes)
    }

    @Test
    fun 저장했다_복원하면_하위_페이지와_모르는_도구는_빠진다() {
        val stack = Backstack(listOf(Route.Home, Route.Tool("a"), Route.ToolSettings("a"), Route.Page(3, 0)))
        val restored = Backstack.decode(stack.encode(), known)
        assertEquals(listOf(Route.Home, Route.Tool("a"), Route.ToolSettings("a")), restored.routes)
        val gone = Backstack.decode("home\ntool:zzz\nsettings\nbogus", known)
        assertEquals(listOf(Route.Home, Route.Settings), gone.routes)
        assertEquals(listOf(Route.Home), Backstack.decode(null, known).routes)
    }

    @Test
    fun launchAction은_도구가_가져가기_전까지_남는다() {
        val nav = ShellNav()
        nav.onResult("a", "start", ActionResult.OpenScreen, external = false)
        assertEquals(Route.Tool("a"), nav.stack.top)
        assertEquals("start", nav.launchActionFor("a"))
        assertNull(nav.launchActionFor("b"))
        nav.consumeLaunchAction("b")
        assertEquals("start", nav.launchActionFor("a"))
        nav.consumeLaunchAction("a")
        assertNull(nav.launchActionFor("a"))
    }

    @Test
    fun 도구_화면을_떠나면_가져가지_않은_동작은_사라진다() {
        val nav = ShellNav()
        nav.onResult("a", "start", ActionResult.OpenScreen, external = true)
        nav.push(Route.ToolSettings("a"))
        nav.back()
        assertEquals("start", nav.launchActionFor("a"))
        nav.back()
        assertNull(nav.launchActionFor("a"))
    }

    @Test
    fun 홈에서_누른_동작이_끝나면_화면을_옮기지_않는다() {
        val nav = ShellNav()
        nav.onResult("a", "go", ActionResult.Done, external = false)
        assertEquals(Route.Home, nav.stack.top)
    }

    @Test
    fun 바깥에서_온_동작이_끝나면_도구_화면을_보여_준다() {
        val nav = ShellNav()
        nav.onResult("a", "go", ActionResult.Done, external = true)
        assertEquals(Route.Tool("a"), nav.stack.top)
        assertNull(nav.launchActionFor("a"))
    }

    @Test
    fun 메시지는_알림_줄로_가고_바깥_요청이면_도구_화면도_보여_준다() {
        val nav = ShellNav()
        nav.onResult("a", "go", ActionResult.Message("안 돼요"), external = false)
        assertEquals(Route.Home, nav.stack.top)
        assertEquals("안 돼요", nav.messages.tryReceive().getOrNull())
        nav.onResult("a", "go", ActionResult.Message("또 안 돼요"), external = true)
        assertEquals(Route.Tool("a"), nav.stack.top)
        assertEquals("또 안 돼요", nav.messages.tryReceive().getOrNull())
    }

    @Test
    fun 도구_호스트는_자기_도구의_동작만_본다() {
        val nav = ShellNav()
        var exited = false
        val a = ShellToolHost(nav, "a") { exited = true }
        val b = ShellToolHost(nav, "b") { exited = true }
        nav.onResult("a", "start", ActionResult.OpenScreen, external = true)
        assertEquals("start", a.launchAction)
        assertNull(b.launchAction)
        a.consumeLaunchAction()
        assertNull(a.launchAction)
        a.openSettings()
        assertEquals(Route.ToolSettings("a"), nav.stack.top)
        a.back()
        a.back()
        assertFalse(exited)
        a.back()
        assertTrue(exited)
    }
}
