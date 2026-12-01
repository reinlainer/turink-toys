package com.turink.toys.directbridge

import android.content.ClipData
import android.content.ClipboardManager
import android.os.Build
import android.text.format.Formatter
import android.widget.Toast
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.turink.toys.core.Fold
import com.turink.toys.core.Motion
import com.turink.toys.core.PillButton
import com.turink.toys.core.ShellIcons
import com.turink.toys.core.SmallIcon
import com.turink.toys.core.fill

@Composable
internal fun HeroCard(state: BridgeUiState, onStart: () -> Unit, onStop: () -> Unit, onErrorAction: (BridgeError) -> Unit) {
    val c = LocalBridgeColors.current
    val context = LocalContext.current
    val on = state.phase == Phase.RUNNING
    val starting = state.phase == Phase.STARTING
    val shape = RoundedCornerShape(28.dp)
    // 공유 중이면 카드 바탕이 테마 그라데이션으로 서서히 물든다.
    val glow = animateFloatAsState(if (on) 1f else 0f, Motion.surface(), label = "heroGlow")
    val titleColor by animateColorAsState(if (on) Color.White else c.text, Motion.surface(), label = "heroTitle")
    val bodyColor by animateColorAsState(if (on) Color.White.copy(alpha = 0.86f) else c.sub, Motion.surface(), label = "heroBody")
    val glyphColor by animateColorAsState(
        when {
            on -> Color.White
            starting -> c.b1
            else -> c.glyphOff
        },
        Motion.surface(), label = "heroGlyph",
    )
    Column(
        Modifier.fillMaxWidth().clip(shape)
            .drawBehind {
                // 투명도로 겹치면 옅은 단계에서도 색이 진하게 보여 튀므로, 카드 색에서 테마 색으로 눈에 고르게 섞는다.
                val t = glow.value
                drawRect(Brush.linearGradient(listOf(c.b1, c.b2, c.b3).map { lerp(c.card, it, t) }))
            }
            .padding(start = 20.dp, end = 20.dp, top = 22.dp, bottom = 20.dp)
    ) {
        BridgeGlyph(
            Modifier.fillMaxWidth().height(92.dp),
            color = glyphColor,
            viewport = Rect(20f, 31f, 88f, 80f),
            pulse = on || starting,
        )
        Spacer(Modifier.height(14.dp))
        val (title, body) = when (state.phase) {
            Phase.OFF, Phase.ERROR -> stringResource(R.string.db_hero_off_title) to stringResource(R.string.db_hero_off_body)
            Phase.STARTING -> stringResource(R.string.db_hero_starting_title) to stringResource(R.string.db_hero_starting_body)
            Phase.RUNNING -> stringResource(R.string.db_hero_on_title) to
                if (state.clients > 0) stringResource(R.string.db_hero_on_body_some).fill("n" to state.clients)
                else stringResource(R.string.db_hero_on_body_none)
        }
        AnimatedContent(title, transitionSpec = Motion.fadeThrough(), label = "heroTitle") {
            Text(it, color = titleColor, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(6.dp))
        AnimatedContent(body, Modifier.fillMaxWidth(), transitionSpec = Motion.fadeThrough(), label = "heroBody") {
            Text(it, color = bodyColor, fontSize = 14.5.sp, lineHeight = 21.sp)
        }

        AnimatedVisibility(on, enter = Motion.foldEnter, exit = Motion.foldExit) {
            Column {
                Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val internet = when (state.internet) {
                        InternetSource.CELLULAR -> R.string.db_hero_meta_internet_cellular
                        InternetSource.WIFI -> R.string.db_hero_meta_internet_wifi
                        InternetSource.OTHER -> R.string.db_hero_meta_internet_other
                        InternetSource.NONE -> R.string.db_hero_meta_internet_none
                    }
                    Chip(stringResource(R.string.db_hero_meta_internet), stringResource(internet))
                    Chip(stringResource(R.string.db_hero_meta_usage), Formatter.formatShortFileSize(context, state.bytes))
                }
                val hint = when (state.internet) {
                    InternetSource.WIFI -> R.string.db_hero_hint_wifi
                    InternetSource.NONE -> R.string.db_hero_hint_none
                    else -> null
                }
                Fold(hint) { res ->
                    Text(stringResource(res), color = Color.White.copy(alpha = 0.92f), fontSize = 12.5.sp, lineHeight = 18.sp,
                        modifier = Modifier.padding(top = 12.dp).fillMaxWidth().clip(RoundedCornerShape(14.dp))
                            .background(Color.White.copy(alpha = 0.14f)).padding(horizontal = 12.dp, vertical = 10.dp))
                }
            }
        }
        Fold(state.error.takeIf { state.phase == Phase.ERROR }) { ErrorBanner(it, onErrorAction) }

        Spacer(Modifier.height(18.dp))
        when {
            on -> PillButton(stringResource(R.string.db_hero_on_button), Color.White.copy(alpha = 0.2f), Color.White, onClick = onStop)
            starting -> PillButton(stringResource(R.string.db_hero_starting_button), c.disabled, c.onDisabled, enabled = false, busy = true, sheen = c.b1.copy(alpha = 0.3f)) {}
            else -> PillButton(stringResource(R.string.db_hero_off_button), c.b2, Color.White, onClick = onStart)
        }
    }
}

@Composable
private fun Chip(label: String, value: String) {
    Row(
        Modifier.clip(RoundedCornerShape(50)).background(Color.White.copy(alpha = 0.18f)).padding(horizontal = 11.dp, vertical = 7.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(label, color = Color.White.copy(alpha = 0.8f), fontSize = 12.5.sp)
        Text(value, color = Color.White, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun ErrorBanner(error: BridgeError, onAction: (BridgeError) -> Unit) {
    val c = LocalBridgeColors.current
    val (title, body, action) = when (error) {
        BridgeError.WIFI_OFF -> Triple(R.string.db_err_wifi_off_title, R.string.db_err_wifi_off_body, R.string.db_err_wifi_off_action)
        BridgeError.BUSY -> Triple(R.string.db_err_busy_title, R.string.db_err_busy_body, R.string.db_err_busy_action)
        BridgeError.UNSUPPORTED -> Triple(R.string.db_err_unsupported_title, R.string.db_err_unsupported_body, null)
        BridgeError.FAILED -> Triple(R.string.db_err_failed_title, R.string.db_err_failed_body, R.string.db_err_failed_action)
        BridgeError.LOST -> Triple(R.string.db_err_lost_title, R.string.db_err_lost_body, R.string.db_err_lost_action)
        BridgeError.PORT -> Triple(R.string.db_err_port_title, R.string.db_err_port_body, null)
        BridgeError.PERMISSION -> Triple(R.string.db_err_permission_title, R.string.db_err_permission_body, R.string.db_err_permission_action)
    }
    Row(
        Modifier.padding(top = 14.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(c.errBg)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.padding(top = 1.dp)) { SmallIcon(BridgeIcons.Warn, c.errIcon, 22.dp) }
        Column {
            Text(stringResource(title), color = c.errTitle, fontSize = 14.5.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(3.dp))
            Text(stringResource(body).fill("port" to BridgeConfig.DEFAULT_PORT), color = c.errBody, fontSize = 13.sp, lineHeight = 19.sp)
            if (action != null) {
                Text(stringResource(action), color = c.errAction, fontSize = 13.5.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(top = 4.dp).clip(RoundedCornerShape(8.dp)).clickable { onAction(error) }
                        .padding(vertical = 6.dp))
            }
        }
    }
}

@Composable
internal fun InfoCard(ssid: String, server: String, port: Int, onEdit: () -> Unit) {
    BridgeCard {
        SectionHeader(stringResource(R.string.db_info_title), stringResource(R.string.db_info_edit), onEdit)
        val rows = listOf(
            R.string.db_info_ssid to ssid, R.string.db_info_server to server, R.string.db_info_port to port.toString(),
        )
        rows.forEachIndexed { i, (label, value) ->
            if (i > 0) RowDivider()
            CopyRow(stringResource(label), value)
        }
    }
}

@Composable
internal fun CopyRow(label: String, value: String) {
    val c = LocalBridgeColors.current
    val context = LocalContext.current
    val copied = stringResource(R.string.db_info_copied)
    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(label, color = c.sub, fontSize = 12.5.sp)
            Text(value, color = c.text, fontWeight = FontWeight.SemiBold, maxLines = 1,
                autoSize = TextAutoSize.StepBased(minFontSize = 12.sp, maxFontSize = 17.sp))
        }
        IconButton(onClick = {
            context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(label, value))
            // Android 13부터는 시스템이 복사를 알려 주므로 그 전 버전에서만 알린다.
            if (Build.VERSION.SDK_INT < 33) Toast.makeText(context, copied, Toast.LENGTH_SHORT).show()
        }) {
            Icon(BridgeIcons.Copy, contentDescription = stringResource(R.string.db_info_copy).fill("item" to label), tint = c.onTint, modifier = Modifier.size(20.dp))
        }
    }
}

@Composable
private fun FoldHeader(title: String, open: Boolean, onToggle: () -> Unit) {
    val c = LocalBridgeColors.current
    Row(Modifier.fillMaxWidth().clickable(onClick = onToggle).padding(horizontal = 20.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(title, color = c.text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
        val turn by animateFloatAsState(if (open) 180f else 0f, Motion.standard(), label = "chevron")
        Box(Modifier.rotate(turn)) { SmallIcon(ShellIcons.ChevronDown, c.sub) }
    }
}

@Composable
internal fun GuideCard(open: Boolean, ssid: String, server: String, port: Int) {
    val c = LocalBridgeColors.current
    // 연결된 기기가 없을 때 기본으로 펼친다. 사용자가 접거나 펼치면 그 선택을 따른다.
    var expanded by remember(open) { mutableStateOf(open) }
    var tab by remember { mutableStateOf(0) }
    val values = mapOf("ssid" to ssid, "server" to server, "port" to port.toString())
    BridgeCard {
        FoldHeader(stringResource(R.string.db_guide_title), expanded) { expanded = !expanded }
        AnimatedVisibility(expanded, enter = Motion.foldEnter, exit = Motion.foldExit) {
            Column {
                Row(Modifier.padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 8.dp).fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp)).background(c.segment).padding(4.dp)) {
                    listOf(R.string.db_guide_tab_ipad, R.string.db_guide_tab_mac).forEachIndexed { i, label ->
                        val sel = tab == i
                        Box(Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(if (sel) c.card else Color.Transparent)
                            .clickable { tab = i }.padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
                            Text(stringResource(label), color = if (sel) c.text else c.sub, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
                val steps = if (tab == 0) listOf(R.string.db_guide_ipad_1, R.string.db_guide_ipad_2, R.string.db_guide_ipad_3)
                else listOf(R.string.db_guide_mac_1, R.string.db_guide_mac_2, R.string.db_guide_mac_3, R.string.db_guide_mac_4)
                steps.forEachIndexed { i, res -> GuideStep(i + 1, stringResource(res), values) }
                NoteBox(
                    richText(stringResource(if (tab == 0) R.string.db_guide_ipad_note else R.string.db_guide_mac_note)),
                    c.noteBg, c.sub, Modifier.padding(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 10.dp),
                )
            }
        }
    }
}

/** 안내 한 단계. 문구의 첫 줄은 제목, '- '로 시작하는 줄은 글머리표, 그 밖의 줄은 들여쓴 이어지는 줄이다. */
@Composable
private fun GuideStep(n: Int, raw: String, values: Map<String, String>) {
    val c = LocalBridgeColors.current
    val lines = raw.split("\n")
    Row(Modifier.padding(horizontal = 20.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        NumberDot(n)
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(richText(lines.first(), values), color = c.text, fontSize = 14.5.sp, lineHeight = 22.sp, fontWeight = FontWeight.Medium)
            lines.drop(1).forEach { line ->
                if (line.startsWith("- ")) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(Modifier.padding(top = 9.dp).size(4.dp).clip(RoundedCornerShape(50)).background(c.sub.copy(alpha = 0.6f)))
                        Text(richText(line.removePrefix("- "), values), color = c.text, fontSize = 14.sp, lineHeight = 22.sp)
                    }
                } else {
                    Text(richText(line, values), color = c.sub, fontSize = 13.5.sp, lineHeight = 20.sp)
                }
            }
        }
    }
}

@Composable
internal fun NotesCard() {
    val c = LocalBridgeColors.current
    var expanded by remember { mutableStateOf(false) }
    BridgeCard {
        FoldHeader(stringResource(R.string.db_notes_title), expanded) { expanded = !expanded }
        AnimatedVisibility(expanded, enter = Motion.foldEnter, exit = Motion.foldExit) {
            Column(Modifier.padding(bottom = 10.dp)) {
                listOf(R.string.db_notes_1, R.string.db_notes_2, R.string.db_notes_3, R.string.db_notes_4).forEach { res ->
                    Row(Modifier.padding(horizontal = 20.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Box(Modifier.padding(top = 8.dp).size(5.dp).clip(RoundedCornerShape(50)).background(c.sub.copy(alpha = 0.5f)))
                        Text(richText(stringResource(res)), color = c.text.copy(alpha = 0.85f), fontSize = 13.5.sp, lineHeight = 20.sp)
                    }
                }
            }
        }
    }
}
