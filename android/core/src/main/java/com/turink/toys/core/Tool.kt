package com.turink.toys.core

import android.content.Context
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import kotlinx.coroutines.flow.Flow

/**
 * 셸이 도구를 그리고 부르는 데 필요한 것. 새 도구는 이 계약을 채운 object 하나를 내놓고,
 * 셸의 도구 목록에 더하면 홈 카드, 실행 중 띠, 설정, 바로가기에 자리를 얻는다.
 */
interface Tool {
    /** 바뀌지 않는 영문 식별자. 인텐트, 설정 키, 바로가기 ID에 쓴다. */
    val id: String

    @get:StringRes val name: Int

    /** 단색 벡터 아이콘. 알림 작은 아이콘, 바로가기, 카드에 쓴다. */
    @get:DrawableRes val icon: Int

    val accent: ToolAccent

    /** 지금 상태. 원본은 도구의 서비스이고 셸은 받아서 그리기만 한다. */
    fun status(context: Context): Flow<ToolStatus>

    /** 이 상태에서 할 수 있는 빠른 동작. 첫 번째가 주 동작(카드 버튼)이다. */
    fun actions(status: ToolStatus): List<ToolAction>

    /** 빠른 동작을 실행한다. 화면 밖(홈 카드, 알림, 바로가기)에서도 불린다. */
    fun perform(context: Context, actionId: String): ActionResult

    /** 셸 화면이 앞에 올 때마다 불린다(예: 닫힌 진행 중 알림을 되살리기). */
    fun onShellStart(context: Context) {
    }

    /** 홈 「바로 시작」과 앱 바로가기에 내놓는 항목. */
    fun quickStarts(context: Context): List<QuickStart> = emptyList()

    /** 도구 화면 본문. 셸의 도구 막대(뒤로, 이름, ⋮) 아래에 그린다. */
    @Composable
    fun Screen(host: ToolHost)

    /** 설정 > 도구 > 이 도구 페이지 본문. 설정이 없는 도구는 false로 둔다. */
    val hasSettings: Boolean get() = false

    @Composable
    fun Settings(host: ToolHost) {
    }

    /** 도구 막대 ⋮ 메뉴에 더할 항목. 셸은 이 뒤에 「설정」을 붙인다(설정이 있을 때). */
    fun menu(): List<ToolMenuItem> = emptyList()
}

enum class RunState {
    IDLE, STARTING, RUNNING, PAUSED, ERROR;

    /** 실행 중 띠에 올라가는 상태. */
    val active: Boolean get() = this == STARTING || this == RUNNING || this == PAUSED
}

/**
 * 셸이 보여 주는 도구 상태.
 * @param line 상태 한 줄(현재 앱 언어). 예: 「공유 중 · 기기 2대」, 「23:41 남음」
 * @param progress 0~1의 진행 정도. 남은 시간처럼 줄어드는 값이 있을 때만 둔다.
 */
@Immutable
data class ToolStatus(
    val state: RunState,
    val line: String,
    val progress: Float? = null,
) {
    val active: Boolean get() = state.active
}

/** 빠른 동작. [id]는 [Tool.perform]과 인텐트에 쓰고, 문구와 아이콘은 버튼에 쓴다. */
@Immutable
data class ToolAction(
    val id: String,
    @StringRes val label: Int,
    val icon: ImageVector? = null,
    val emphasis: Emphasis = Emphasis.PRIMARY,
) {
    enum class Emphasis { PRIMARY, SECONDARY }
}

sealed interface ActionResult {
    /** 바로 처리했다. */
    data object Done : ActionResult

    /** 화면에서 마저 처리해야 한다(권한 요청 등). 셸이 도구 화면을 열고 [ToolHost.launchAction]으로 넘긴다. */
    data object OpenScreen : ActionResult

    /** 할 수 없는 까닭을 사용자에게 알린다. */
    data class Message(val text: String) : ActionResult
}

/** 「바로 시작」 항목. [label]과 [detail]은 현재 앱 언어로 만든다. */
@Immutable
data class QuickStart(
    val id: String,
    val label: String,
    val detail: String?,
    val actionId: String,
)

@Immutable
data class ToolMenuItem(
    @StringRes val label: Int,
    val onClick: (ToolHost) -> Unit,
)

/** 도구 화면이 셸에 부탁하는 일. */
interface ToolHost {
    fun back()

    /** 이 도구의 설정 페이지를 연다. */
    fun openSettings()

    /** 셸의 도구 막대와 뒤로 가기를 갖춘 하위 페이지를 연다(약관 등). */
    fun openPage(@StringRes title: Int, content: @Composable () -> Unit)

    /** 바깥(홈 카드, 알림, 바로가기)에서 요청한 동작. 처리했으면 [consumeLaunchAction]을 부른다. */
    val launchAction: String?

    fun consumeLaunchAction()
}

/** 도구의 색. 셸은 무채색이고 색은 도구가 가진다. */
@Immutable
data class ToolAccent(val light: AccentColors, val dark: AccentColors) {
    fun of(dark: Boolean): AccentColors = if (dark) this.dark else light
}

/**
 * @param gradient 실행 중 띠와 물들인 면(2~3색, 왼쪽 위에서 오른쪽 아래로)
 * @param solid 버튼, 알림 강조색, 진행 막대
 * @param onSolid [solid]와 [gradient] 위의 글자
 * @param tint 옅은 바탕(상태 배지, 아이콘 칸)
 * @param onTint [tint] 위의 글자와 아이콘
 */
@Immutable
data class AccentColors(
    val gradient: List<Color>,
    val solid: Color,
    val onSolid: Color,
    val tint: Color,
    val onTint: Color,
)
