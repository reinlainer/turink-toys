package com.turink.toys.directbridge

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.turink.toys.core.Panel
import com.turink.toys.core.ShellIcons
import com.turink.toys.core.SmallIcon

// 안내 문구마다 여러 번 쓰이므로 한 번만 만든다.
private val RICH_MARKUP = Regex("\\[([^\\]]+)\\]|「([^」]+)」|\\{(\\w+)\\}")

/** [메뉴 이름]은 대괄호째 굵게, 「강조어」는 괄호 없이 굵게, {값} 자리는 강조색 칩처럼 보여 준다. */
@Composable
fun richText(raw: String, values: Map<String, String> = emptyMap()): AnnotatedString {
    val c = LocalBridgeColors.current
    return buildAnnotatedString {
        var last = 0
        for (m in RICH_MARKUP.findAll(raw)) {
            append(raw.substring(last, m.range.first))
            if (m.groups[1] != null) {
                withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("[${m.groupValues[1]}]") }
            } else if (m.groups[2] != null) {
                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(m.groupValues[2]) }
            } else {
                val v = values[m.groupValues[3]] ?: m.value
                withStyle(SpanStyle(background = c.tint, color = c.onTint, fontWeight = FontWeight.SemiBold)) {
                    append(" $v ")
                }
            }
            last = m.range.last + 1
        }
        append(raw.substring(last))
    }
}

/** 셸의 카드 위에 위아래 여백을 더한 화면용 카드. */
@Composable
fun BridgeCard(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Panel(modifier, LocalBridgeColors.current.card) {
        Column(Modifier.padding(vertical = 6.dp)) { content() }
    }
}

/** 도구 화면과 설정 페이지의 본문. 카드를 세로로 쌓고 내비게이션 막대 위까지 스크롤한다. */
@Composable
internal fun BridgePage(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        content = content,
    )
}

/** 카드의 제목 줄. [action]이 있으면 오른쪽에 글자 버튼을 둔다. */
@Composable
internal fun SectionHeader(title: String, action: String? = null, onAction: () -> Unit = {}) {
    val c = LocalBridgeColors.current
    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, color = c.sub, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f).padding(vertical = 10.dp))
        if (action != null) {
            Text(
                action, color = c.onTint, fontSize = 13.5.sp, fontWeight = FontWeight.Bold,
                modifier = Modifier.clip(RoundedCornerShape(10.dp)).clickable(onClick = onAction).padding(horizontal = 12.dp, vertical = 10.dp),
            )
        }
    }
}

/** 카드 안 줄 사이의 구분선. 왼쪽은 [start]만큼 비운다. */
@Composable
internal fun RowDivider(start: Dp = 20.dp) {
    Box(Modifier.padding(start = start).fillMaxWidth().height(1.dp).background(LocalBridgeColors.current.divider))
}

/** 안내 상자(정보 아이콘 + 문장). */
@Composable
fun NoteBox(text: AnnotatedString, bg: Color, fg: Color, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(bg).padding(horizontal = 12.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(Modifier.padding(top = 1.dp)) { SmallIcon(ShellIcons.Info, fg, 16.dp) }
        Text(text, color = fg, fontSize = 12.5.sp, lineHeight = 18.sp)
    }
}

@Composable
fun NumberDot(n: Int) {
    val c = LocalBridgeColors.current
    Box(Modifier.size(24.dp).clip(CircleShape).background(c.tint), contentAlignment = Alignment.Center) {
        Text("$n", color = c.onTint, fontSize = 12.5.sp, fontWeight = FontWeight.Bold)
    }
}
