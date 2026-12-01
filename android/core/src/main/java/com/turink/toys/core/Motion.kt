package com.turink.toys.core

import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.TweenSpec
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.IntSize

/** 화면 전환에 함께 쓰는 시간과 곡선. 모양과 크기는 0.32초에 바꾸고, 넓은 면의 색은 더 천천히 바꾼다. */
object Motion {
    private const val MEDIUM = 320
    private const val SURFACE = 600
    private const val FADE_OUT = 90
    private const val FADE_IN = 230

    fun <T> standard(duration: Int = MEDIUM, delay: Int = 0): TweenSpec<T> =
        tween(duration, delay, FastOutSlowInEasing)

    /**
     * 카드 바탕처럼 넓은 면과 그 위 글자·그림의 색. 처음부터 빠르게 바뀌면 색이 툭 튀어나와 보이므로
     * 천천히 시작해 천천히 끝나는 곡선을 쓴다.
     */
    fun <T> surface(): TweenSpec<T> = tween(SURFACE, easing = CubicBezierEasing(0.45f, 0f, 0.55f, 1f))

    /** 위에서 아래로 펼치고 아래에서 위로 접는다(기본값은 왼쪽 위 모서리에서 대각선으로 커진다). */
    val foldEnter = expandVertically(standard(), expandFrom = Alignment.Top) + fadeIn(standard(FADE_IN, FADE_OUT))
    val foldExit = shrinkVertically(standard(), shrinkTowards = Alignment.Top) + fadeOut(standard(FADE_IN))

    /** 앞 내용이 빠르게 사라진 뒤 새 내용이 나타난다. 줄 수가 달라도 높이를 부드럽게 맞춘다. */
    fun <S> fadeThrough(): AnimatedContentTransitionScope<S>.() -> ContentTransform = {
        fadeIn(standard(FADE_IN, FADE_OUT)) togetherWith fadeOut(standard(FADE_OUT)) using
            SizeTransform(clip = false) { _, _ -> standard<IntSize>() }
    }
}

/**
 * 목록의 항목이 생기면 그 자리에서 펼치고, 없어지면 마지막 모습으로 접은 뒤 뺀다.
 * 처음 그릴 때 이미 있던 항목은 펼치는 연출 없이 바로 보인다(감싼 카드가 함께 펼쳐지므로).
 */
@Composable
fun <T : Any> FoldColumn(items: List<T>, keyOf: (T) -> String, row: @Composable (item: T, first: Boolean) -> Unit) {
    val now = items.map(keyOf)
    val latest = rememberUpdatedState(now.toSet())
    val initial = remember { now.toSet() }
    val values = remember { HashMap<String, T>() }
    items.forEach { values[keyOf(it)] = it }
    var order by remember { mutableStateOf(now) }
    val shown = order + now.filter { it !in order }
    SideEffect { if (order != shown) order = shown }
    Column {
        shown.forEach { k ->
            key(k) {
                val visible = remember { MutableTransitionState(k in initial) }
                visible.targetState = k in now
                LaunchedEffect(visible.isIdle, visible.currentState) {
                    if (visible.isIdle && !visible.currentState && k !in latest.value) {
                        order = order - k
                        values.remove(k)
                    }
                }
                AnimatedVisibility(visible, enter = Motion.foldEnter, exit = Motion.foldExit) {
                    values[k]?.let { row(it, k == shown.first()) }
                }
            }
        }
    }
}

/** 값이 있으면 펼쳐 보여 주고, 값이 없어지면 마지막 값을 보여 준 채로 접는다. */
@Composable
fun <T : Any> Fold(value: T?, modifier: Modifier = Modifier, content: @Composable (T) -> Unit) {
    val last = remember { mutableStateOf(value) }
    if (value != null) last.value = value
    AnimatedVisibility(value != null, modifier, enter = Motion.foldEnter, exit = Motion.foldExit) {
        last.value?.let { content(it) }
    }
}
