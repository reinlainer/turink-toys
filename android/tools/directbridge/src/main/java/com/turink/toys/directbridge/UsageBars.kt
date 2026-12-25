package com.turink.toys.directbridge

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.turink.toys.core.Motion

/** 세로축의 눈금. */
object UsageAxis {
    /** 0을 뺀 눈금 값. 마지막 값이 축의 끝이며 [max]보다 작지 않다. 1·2·5의 배수로 잡아 읽기 쉽게 한다. */
    fun ticks(max: Long): List<Long> {
        val top = max.coerceAtLeast(MIN_TOP)
        var unit = 1L
        while (true) {
            for (m in longArrayOf(1, 2, 5)) {
                val step = unit * m
                val count = (top + step - 1) / step
                if (count <= MAX_TICKS) return (1..count).map { it * step }
            }
            unit *= 10
        }
    }

    private const val MAX_TICKS = 3
    // 몇 바이트만 쓴 날에 막대가 꽉 차 보이지 않게 한다.
    private const val MIN_TOP = 3 * SizeText.MB
}

/**
 * 시간이나 날짜마다 한 칸인 막대그래프. 모바일 데이터 위에 그 밖의 양을 쌓는다.
 * 누르거나 옆으로 끌면 그 칸을 고르고, 고른 칸을 다시 누르면 풀린다.
 * @param period 보여 주는 기간. 바뀌면 막대가 바닥에서 다시 자란다.
 * @param labels 가로축에 글자를 붙일 칸
 * @param describe 화면 낭독기가 읽을 한 칸의 내용
 */
@Composable
fun UsageBars(
    values: List<Traffic>,
    period: Any,
    labels: Map<Int, String>,
    selected: Int?,
    onSelect: (Int?) -> Unit,
    describe: (Int) -> String,
    modifier: Modifier = Modifier,
) {
    val c = LocalBridgeColors.current
    val measurer = rememberTextMeasurer()
    val style = TextStyle(color = c.sub, fontSize = 11.sp)
    val ticks = remember(values) { UsageAxis.ticks(values.maxOf { it.total }) }
    val tickTexts = remember(ticks, style) { ticks.map { measurer.measure(SizeText.exact(it), style) } }
    val labelTexts = remember(labels, style) { labels.mapValues { measurer.measure(it.value, style) } }
    // 글자를 크게 해도 눈금과 날짜가 막대에 겹치거나 잘리지 않게 자리를 넓힌다.
    val (gutter, axis) = with(LocalDensity.current) {
        maxOf(GUTTER, tickTexts.maxOf { it.size.width }.toDp() + 8.dp) to maxOf(AXIS, (labelTexts.values.maxOfOrNull { it.size.height } ?: 0).toDp() + 8.dp)
    }
    val grow = grow(period)
    val current by rememberUpdatedState(selected)
    val select by rememberUpdatedState(onSelect)
    val n = values.size

    Box(modifier) {
        Canvas(
            Modifier.fillMaxSize()
                .pointerInput(n, gutter) { detectTapGestures { at -> slotAt(at.x, gutter, n).let { select(if (current == it) null else it) } } }
                .pointerInput(n, gutter) {
                    detectHorizontalDragGestures { change, _ ->
                        change.consume()
                        select(slotAt(change.position.x, gutter, n))
                    }
                },
        ) {
            val plot = Size(size.width - gutter.toPx(), size.height - axis.toPx())
            // 맨 위 눈금 글자가 잘리지 않도록 위를 조금 비운다.
            val head = 8.dp.toPx()
            val full = plot.height - head
            (listOf(0L) + ticks).forEach { t ->
                val y = plot.height - full * t / ticks.last()
                drawLine(c.divider, Offset(0f, y), Offset(plot.width, y), 1.dp.toPx())
            }
            ticks.forEachIndexed { i, t ->
                val y = plot.height - full * t / ticks.last()
                val text = tickTexts[i]
                drawText(text, topLeft = Offset(size.width - text.size.width, y - text.size.height / 2f))
            }
            val slot = plot.width / n
            val width = minOf(slot * 0.64f, 24.dp.toPx())
            values.forEachIndexed { i, v ->
                val fade = if (selected == null || selected == i) 1f else 0.32f
                bar(v, slot * i + (slot - width) / 2, width, plot.height, full * grow.value / ticks.last(), c, fade)
            }
            labelTexts.forEach { (i, text) ->
                val x = (slot * i + slot / 2 - text.size.width / 2).coerceIn(0f, plot.width - text.size.width)
                drawText(text, topLeft = Offset(x, plot.height + 6.dp.toPx()))
            }
        }
        // 그림은 화면 낭독기가 읽을 수 없으므로 칸마다 읽을 내용을 겹쳐 둔다.
        Row(Modifier.fillMaxSize().padding(end = gutter)) {
            values.indices.forEach { i ->
                Box(Modifier.weight(1f).fillMaxHeight().semantics {
                    contentDescription = describe(i)
                    this.selected = selected == i
                    onClick { onSelect(if (selected == i) null else i); true }
                })
            }
        }
    }
}

/** 가로 위치 [x]에 있는 칸. 그래프 밖은 가장 가까운 칸으로 본다. */
private fun PointerInputScope.slotAt(x: Float, gutter: Dp, n: Int): Int = (x / (size.width - gutter.toPx()) * n).toInt().coerceIn(0, n - 1)

/** 카드에 넣는 작은 막대그래프. 축과 고르기가 없고, 쓰지 않은 시간은 바닥의 점으로 자리만 보인다. */
@Composable
fun MiniUsageBars(values: List<Traffic>, modifier: Modifier = Modifier) {
    val c = LocalBridgeColors.current
    val grow = grow(Unit)
    Canvas(modifier) {
        val slot = size.width / values.size
        val width = minOf(slot * 0.62f, 24.dp.toPx())
        val max = values.maxOf { it.total }.coerceAtLeast(SizeText.MB)
        values.forEachIndexed { i, v ->
            val left = slot * i + (slot - width) / 2
            if (v.isEmpty) {
                val h = 3.dp.toPx()
                drawRoundRect(c.divider, Offset(left, size.height - h), Size(width, h), CornerRadius(h / 2))
            } else {
                bar(v, left, width, size.height, size.height * grow.value / max, c, 1f)
            }
        }
    }
}

@Composable
private fun grow(period: Any): Animatable<Float, *> {
    val grow = remember(period) { Animatable(0f) }
    LaunchedEffect(grow) { grow.animateTo(1f, Motion.standard()) }
    return grow
}

/** 바닥은 곧고 끝만 둥근 막대 하나. 두 종류가 함께 있으면 사이를 바탕색으로 2dp 띄운다. */
private fun DrawScope.bar(v: Traffic, left: Float, width: Float, bottom: Float, perByte: Float, c: BridgeColors, alpha: Float) {
    if (v.isEmpty) return
    val least = 2.dp.toPx()
    val radius = minOf(4.dp.toPx(), width / 2)
    fun height(bytes: Long) = if (bytes <= 0) 0f else (bytes * perByte).coerceAtLeast(least)
    val low = height(v.cellular)
    val high = height(v.other)
    val gap = if (low > 0f && high > 0f) 2.dp.toPx() else 0f
    fun piece(top: Float, h: Float, color: Color, round: Boolean) {
        if (h <= 0f) return
        val r = if (round) CornerRadius(minOf(radius, h)) else CornerRadius.Zero
        drawPath(Path().apply { addRoundRect(RoundRect(Rect(left, top, left + width, top + h), topLeft = r, topRight = r)) }, color, alpha)
    }
    piece(bottom - low, low, c.usageCellular, round = high <= 0f)
    // 띄운 만큼 전체 높이가 늘지 않도록 위 막대에서 뺀다.
    val upper = (high - gap).coerceAtLeast(least)
    if (high > 0f) piece(bottom - low - gap - upper, upper, c.usageOther, round = true)
}

private val GUTTER = 50.dp
private val AXIS = 24.dp
