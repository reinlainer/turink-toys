package com.turink.toys

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.snapshotFlow
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.turink.toys.core.ToolIntents
import com.turink.toys.ui.ShellApp
import com.turink.toys.ui.ShellEnv
import com.turink.toys.update.UpdateNotice
import com.turink.toys.update.Updates
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {

    private lateinit var nav: ShellNav
    private lateinit var settings: ShellSettings
    private lateinit var actions: ShellActions

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        settings = ShellSettings(getSharedPreferences(ShellSettings.FILE, MODE_PRIVATE))
        nav = ShellNav(Backstack.decode(savedInstanceState?.getString(STATE_STACK)) { Tools.byId(it) != null })
        actions = ShellActions(this, nav)
        // 화면을 다시 만든 경우(회전 등)는 이미 처리한 요청이므로 인텐트를 다시 처리하지 않는다.
        if (savedInstanceState == null) handle(intent)
        lifecycleScope.launch {
            // 앞에 올 때마다, 그리고 보일 도구나 순서를 바꾸는 즉시 바로가기를 맞춘다.
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                snapshotFlow { Tools.visible(settings) }.collectLatest { tools ->
                    // 빠른 시작은 도구의 기록을 읽으므로 화면을 그리는 흐름과 따로 만든다.
                    withContext(Dispatchers.Default) { Shortcuts.refresh(applicationContext, tools) }
                }
            }
        }
        val env = ShellEnv(nav, settings, actions)
        setContent { ShellApp(env, exit = ::finish) }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handle(intent)
    }

    override fun onStart() {
        super.onStart()
        Tools.all.forEach { it.onShellStart(this) }
        Updates.checkOnOpen(applicationContext)
        Updates.resumeAfterPermission(applicationContext)
        UpdateNotice.take(this)?.let { nav.message(getString(R.string.update_done, it)) }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString(STATE_STACK, nav.stack.encode())
    }

    /** 알림, 바로가기가 보낸 요청. 모르는 도구면 홈을 보여 준다. */
    private fun handle(intent: Intent?) {
        val target = ToolIntents.parse(intent) ?: return
        val tool = Tools.byId(target.toolId)
        val actionId = target.actionId
        when {
            tool == null -> nav.goHome()
            actionId == null -> nav.showTool(tool.id)
            else -> actions.runExternal(tool, actionId)
        }
    }

    private companion object {
        const val STATE_STACK = "stack"
    }
}
