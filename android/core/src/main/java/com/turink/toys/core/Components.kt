package com.turink.toys.core

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** 문구의 {이름} 자리를 값으로 바꾼다. */
fun String.fill(vararg values: Pair<String, Any>): String =
    values.fold(this) { s, (k, v) -> s.replace("{$k}", v.toString()) }

/** 24 격자의 선 아이콘을 SVG 경로 문자열로 만든다. */
fun strokeIcon(name: String, d: String, width: Float = 2f): ImageVector = ImageVector.Builder(
    name = name, defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f,
).addPath(
    pathData = addPathNodes(d),
    stroke = SolidColor(Color.Black), strokeLineWidth = width,
    strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round,
).build()

/** 셸과 도구가 함께 쓰는 선 아이콘. */
object ShellIcons {
    val Back = strokeIcon("back", "M15 5l-7 7 7 7")
    val More = strokeIcon("more", "M12 5v.01 M12 12v.01 M12 19v.01", 3f)
    val Settings = strokeIcon(
        "settings",
        "M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z M19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7 7 0 0 1-2.1 1.2L14.7 21h-4l-.3-2.4a7 7 0 0 1-2.1-1.2l-1.9.7-2-3.4 1.6-1.2a7 7 0 0 1 0-3l-1.6-1.2 2-3.4 1.9.7a7 7 0 0 1 2.1-1.2L10.7 3h4l.3 2.4a7 7 0 0 1 2.1 1.2l1.9-.7 2 3.4-1.6 1.2a7 7 0 0 1 0 3z",
        1.8f,
    )
    val ChevronRight = strokeIcon("right", "m9 6 6 6-6 6")
    val ChevronDown = strokeIcon("down", "m6 9 6 6 6-6")
    val Info = strokeIcon("info", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 11v5 M12 8v.01")
    val Play = strokeIcon("play", "M8 5.5v13l10.5-6.5z", 2.2f)
    val Pause = strokeIcon("pause", "M8.5 5.5v13 M15.5 5.5v13", 2.6f)
    val Stop = strokeIcon("stop", "M7 7h10v10H7z", 2.2f)
    val Up = strokeIcon("up", "m6 15 6-6 6 6")
}

@Composable
fun SmallIcon(icon: ImageVector, tint: Color, size: Dp = 20.dp) =
    Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(size))

/** 셸의 기본 카드. 둥근 흰 면(어두운 화면에서는 짙은 회색) 위에 내용을 세로로 놓는다. */
@Composable
fun Panel(
    modifier: Modifier = Modifier,
    color: Color = LocalShellColors.current.surface,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(color),
        content = content,
    )
}

/** 알약 모양의 큰 버튼. 색과 글자는 부드럽게 바뀌고, busy면 옅은 빛 띠가 천천히 지나간다. */
@Composable
fun PillButton(
    text: String,
    bg: Color,
    fg: Color,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    busy: Boolean = false,
    sheen: Color = fg.copy(alpha = 0.3f),
    height: Dp = 54.dp,
    onClick: () -> Unit,
) {
    val bgColor = animateColorAsState(bg, Motion.standard(), label = "pillBg")
    val fgColor by animateColorAsState(fg, Motion.standard(), label = "pillFg")
    Box(
        modifier.fillMaxWidth().height(height).clip(RoundedCornerShape(50))
            .drawBehind { drawRect(bgColor.value) }
            .sheen(busy, sheen)
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        AnimatedContent(text, transitionSpec = Motion.fadeThrough(), label = "pillText") {
            Text(it, color = fgColor, fontSize = 16.sp, fontWeight = FontWeight.Bold)
        }
    }
}

/** 기다리는 중임을 알리는 빛 띠. 왼쪽에서 오른쪽으로 천천히 지나가며, 켜고 끌 때 서서히 나타나고 사라진다. */
@Composable
fun Modifier.sheen(active: Boolean, color: Color): Modifier {
    val strength = animateFloatAsState(if (active) 1f else 0f, Motion.standard(), label = "sheen")
    if (!active && strength.value == 0f) return this
    val sweep = rememberInfiniteTransition(label = "sheen")
        .animateFloat(-0.3f, 1.3f, infiniteRepeatable(tween(1600, easing = LinearEasing)), label = "sheenX")
    return drawBehind {
        val band = size.width * 0.45f
        val center = size.width * sweep.value
        drawRect(
            Brush.horizontalGradient(
                listOf(Color.Transparent, color, Color.Transparent),
                startX = center - band / 2, endX = center + band / 2,
            ),
            alpha = strength.value,
        )
    }
}
