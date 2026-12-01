package com.turink.toys.neuroreson

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/** NeuroReson이 자기 요소에 쓰는 물빛. 밤하늘 남색은 [NeuroResonTool.accent]의 그라데이션이다. */
internal object NeuroColors {
    val Aqua = Color(0xFF74D7C7)
    val OnAqua = Color(0xFF0B1A19)

    /** 밤하늘 면 위의 글자. */
    val Starlight = Color(0xFFEEF3F8)
}

/** 선택 표시용 라디오 점. */
@Composable
internal fun RadioDot(selected: Boolean, color: Color, idle: Color, modifier: Modifier = Modifier) {
    Box(
        modifier.size(20.dp).border(2.dp, if (selected) color else idle, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        if (selected) Box(Modifier.size(10.dp).clip(CircleShape).background(color))
    }
}

/** 셸이 준 자리 안에서 세로로 스크롤하는 페이지. 끝에는 내비게이션 막대에 가리지 않게 여백을 둔다. */
@Composable
internal fun ScrollPage(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        content()
        Spacer(Modifier.navigationBarsPadding().height(16.dp))
    }
}
