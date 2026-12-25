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
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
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

/** 여럿 가운데 하나를 고르는 알약 모양 단추. */
@Composable
internal fun ChoiceChip(text: String, selected: Boolean, modifier: Modifier = Modifier, background: Color = LocalBridgeColors.current.segment, onClick: () -> Unit) {
    val c = LocalBridgeColors.current
    Text(
        text, color = if (selected) Color.White else c.sub, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
        modifier = modifier.clip(CircleShape).background(if (selected) c.b2 else background)
            .selectable(selected, role = Role.RadioButton, onClick = onClick).padding(horizontal = 14.dp, vertical = 9.dp),
    )
}

/** 보기를 바꾸는 나란한 단추. [track]은 단추를 담은 홈의 색이다. */
@Composable
internal fun Segmented(options: List<String>, selected: Int, track: Color, modifier: Modifier = Modifier, onSelect: (Int) -> Unit) {
    val c = LocalBridgeColors.current
    Row(modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(track).padding(4.dp)) {
        options.forEachIndexed { i, label ->
            val on = selected == i
            Box(
                Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(if (on) c.card else Color.Transparent)
                    .selectable(on, role = Role.Tab) { onSelect(i) }.padding(vertical = 8.dp),
                contentAlignment = Alignment.Center,
            ) { Text(label, color = if (on) c.text else c.sub, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
        }
    }
}

/** 지금 상태를 알리고 되돌리는 글자 단추를 함께 둔 상자. */
@Composable
internal fun ActionBanner(title: String, body: String, action: String, bg: Color, titleColor: Color, bodyColor: Color, actionColor: Color, onAction: () -> Unit) {
    Column(
        Modifier.padding(vertical = 8.dp).fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(bg)
            .padding(start = 14.dp, end = 14.dp, top = 12.dp, bottom = 6.dp),
    ) {
        Text(title, color = titleColor, fontSize = 14.5.sp, fontWeight = FontWeight.Bold)
        Text(body, color = bodyColor, fontSize = 13.sp, lineHeight = 19.sp, modifier = Modifier.padding(top = 2.dp))
        Text(
            action, color = actionColor, fontSize = 13.5.sp, fontWeight = FontWeight.Bold,
            modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable(role = Role.Button, onClick = onAction).padding(vertical = 9.dp),
        )
    }
}

/** 기기 창의 설정 한 줄: 이름, 지금 값, 오른쪽의 글자 단추. */
@Composable
internal fun SettingRow(label: String, value: String, action: String, onAction: () -> Unit) {
    val c = LocalBridgeColors.current
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(vertical = 6.dp)) {
            Text(label, color = c.sub, fontSize = 12.5.sp)
            Text(value, color = c.text, fontWeight = FontWeight.SemiBold)
        }
        Text(
            action, color = c.onTint, fontSize = 13.5.sp, fontWeight = FontWeight.Bold,
            modifier = Modifier.clip(RoundedCornerShape(10.dp)).clickable(role = Role.Button, onClick = onAction).padding(horizontal = 12.dp, vertical = 10.dp),
        )
    }
}

/** 여럿 가운데 하나를 고르는 줄. */
@Composable
internal fun Option(title: String, detail: String?, selected: Boolean, onClick: () -> Unit) {
    val c = LocalBridgeColors.current
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).selectable(selected, role = Role.RadioButton, onClick = onClick).padding(vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        RadioButton(selected, onClick = null, colors = RadioButtonDefaults.colors(selectedColor = c.usageCellular, unselectedColor = c.sub))
        Column {
            Text(title, color = c.text, fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold)
            if (detail != null) Text(detail, color = c.sub, fontSize = 12.5.sp)
        }
    }
}
