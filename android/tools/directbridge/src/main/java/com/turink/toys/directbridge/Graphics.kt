package com.turink.toys.directbridge

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.StartOffset
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.withTransform
import com.turink.toys.core.strokeIcon

/**
 * 아이콘(H2)과 같은 그림: 폰에서 솟은 전파 두 줄이 노트북에 내려앉는다.
 * 좌표는 아이콘 격자(108) 기준이며 viewport로 보여 줄 범위를 정한다.
 * pulse가 true면 전파가 차례로 은은하게 깜박인다(공유 중 표시).
 */
@Composable
fun BridgeGlyph(
    modifier: Modifier,
    color: Color,
    viewport: Rect = Rect(18f, 18f, 90f, 90f),
    innerAlpha: Float = 0.72f,
    pulse: Boolean = false,
) {
    // 깜박임은 켜고 끌 때 깊이를 서서히 바꿔 전파가 툭 어두워지거나 밝아지지 않게 한다.
    val depth = animateFloatAsState(if (pulse) 1f else 0f, tween(400), label = "pulseDepth")
    val waves = if (pulse || depth.value > 0f) {
        val t = rememberInfiniteTransition(label = "pulse")
        t.animateFloat(0.35f, 1f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "a1") to
            t.animateFloat(0.35f, 1f, infiniteRepeatable(tween(900), RepeatMode.Reverse, StartOffset(300)), label = "a2")
    } else null
    Canvas(modifier) {
        val d = depth.value
        val a1 = waves?.let { 1f - d * (1f - it.first.value) } ?: 1f
        val a2 = waves?.let { 1f - d * (1f - it.second.value) } ?: 1f
        val s = minOf(size.width / viewport.width, size.height / viewport.height)
        val ox = (size.width - viewport.width * s) / 2 - viewport.left * s
        val oy = (size.height - viewport.height * s) / 2 - viewport.top * s
        withTransform({
            translate(ox, oy)
            scale(s, s, pivot = Offset.Zero)
        }) {
            // 기기 둘레에 틈을 두고 그 안쪽의 전파를 지운다.
            val gaps = Path().apply {
                addRoundRect(RoundRect(Rect(22.6f, 41.6f, 41.4f, 71.4f), CornerRadius(5.8f)))
                addRoundRect(RoundRect(Rect(53.6f, 49.6f, 83.4f, 70.4f), CornerRadius(5.0f)))
            }
            clipPath(gaps, ClipOp.Difference) {
                drawArc(color, 180f, 180f, false, Offset(32f, 36.5f), Size(37f, 37f),
                    alpha = a1, style = Stroke(4.4f, cap = StrokeCap.Round))
                drawArc(color, 180f, 180f, false, Offset(39f, 43.5f), Size(23f, 23f),
                    alpha = a2 * innerAlpha, style = Stroke(4.4f, cap = StrokeCap.Round))
            }
            val devices = Path().apply {
                fillType = PathFillType.EvenOdd
                addRoundRect(RoundRect(Rect(25f, 44f, 39f, 69f), CornerRadius(3.4f)))
                addRoundRect(RoundRect(Rect(27.2f, 46.2f, 36.8f, 64.2f), CornerRadius(1.2f)))
                addRoundRect(RoundRect(Rect(56f, 52f, 81f, 68f), CornerRadius(2.6f)))
                addRoundRect(RoundRect(Rect(58.2f, 54.2f, 78.8f, 65.8f), CornerRadius(1f)))
            }
            drawPath(devices, color)
            drawLine(color, Offset(53.5f, 71.5f), Offset(83.5f, 71.5f), 4f, StrokeCap.Round)
        }
    }
}

/** 공유 화면의 선 아이콘(24 격자). 셸과 겹치는 아이콘은 [com.turink.toys.core.ShellIcons]를 쓴다. */
object BridgeIcons {
    val Copy = strokeIcon("copy", "M11.5 9h6A2.5 2.5 0 0 1 20 11.5v6a2.5 2.5 0 0 1-2.5 2.5h-6A2.5 2.5 0 0 1 9 17.5v-6A2.5 2.5 0 0 1 11.5 9z M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15")
    val Warn = strokeIcon("warn", "M12 3.5 2.8 19.5h18.4z M12 10v4.5 M12 17.5v.01")
    val Nearby = strokeIcon("nearby", "M5 12.5a10 10 0 0 1 14 0 M8 15.5a5.5 5.5 0 0 1 8 0 M12 18.5v.01", 2.2f)
    val Bell = strokeIcon("bell", "M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z M10 20.5a2 2 0 0 0 4 0")
    val Laptop = strokeIcon("laptop", "M6.5 5h11A1.5 1.5 0 0 1 19 6.5V15H5V6.5A1.5 1.5 0 0 1 6.5 5z M2.5 18.5h19")
    val Tablet = strokeIcon("tablet", "M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M11 17.5h2")
    val Phone = strokeIcon("phone", "M9 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M11 17.5h2")
    val Bars = strokeIcon("bars", "M5.5 19v-6 M12 19V5 M18.5 19v-9", 2.6f)
    val Pencil = strokeIcon("pencil", "M4.5 19.5h4l10-10-4-4-10 10z M13 7l4 4")
    val Eye = strokeIcon("eye", "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z")
    val EyeOff = strokeIcon("eye-off", "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z M4 4l16 16")
}
