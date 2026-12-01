package com.turink.toys.neuroreson

import androidx.compose.animation.animateColorAsState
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
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.turink.toys.core.Fold
import com.turink.toys.core.LocalShellColors
import com.turink.toys.core.Motion
import com.turink.toys.core.Panel
import com.turink.toys.core.ShellIcons
import com.turink.toys.core.SmallIcon
import com.turink.toys.core.ToolHost
import com.turink.toys.neuroreson.player.NeuroPlayer
import com.turink.toys.neuroreson.player.SoundFlavor

/** 설정 > 도구 > NeuroReson. 기본 프리셋, 기본 타이머, 사운드 스타일, 이용 약관. */
@Composable
fun NeuroSettingsScreen(host: ToolHost) {
    val context = LocalContext.current
    val shell = LocalShellColors.current
    val store = remember { NeuroSettingsStore.of(context) }
    val settings by store.settings.collectAsStateWithLifecycle()
    var presetOpen by remember { mutableStateOf(false) }
    var timerOpen by remember { mutableStateOf(false) }
    val currentPreset = checkNotNull(presetById(settings.defaultPresetId)) { "unknown preset" }

    ScrollPage(Modifier.padding(horizontal = 16.dp)) {
        GroupLabel(stringResource(R.string.nr_settings_group_playback))
        Panel {
            ExpandRow(
                caption = stringResource(R.string.nr_settings_default_preset),
                title = currentPreset.title(context),
                sub = "${currentPreset.bandText()} · ${currentPreset.description(context)}",
                open = presetOpen,
                onClick = { timerOpen = false; presetOpen = !presetOpen },
            )
            Fold(if (presetOpen) true else null) {
                Column(Modifier.padding(horizontal = 8.dp, vertical = 4.dp)) {
                    PRESETS.forEach { p ->
                        ChoiceRow(
                            selected = p.id == settings.defaultPresetId,
                            onClick = { store.setDefaultPreset(p.id); presetOpen = false },
                        ) {
                            Text(p.title(context), color = shell.ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                            Text("${p.bandText()} · ${p.description(context)}", color = shell.ink2, fontSize = 12.5.sp)
                        }
                    }
                }
            }
            Divider()
            ExpandRow(
                caption = stringResource(R.string.nr_settings_default_timer),
                title = timerLabel(context, settings.defaultTimerMinutes),
                sub = null,
                open = timerOpen,
                onClick = { presetOpen = false; timerOpen = !timerOpen },
            )
            Fold(if (timerOpen) true else null) {
                Column(Modifier.padding(horizontal = 8.dp, vertical = 4.dp)) {
                    TIMER_OPTIONS.forEach { m ->
                        ChoiceRow(
                            selected = m == settings.defaultTimerMinutes,
                            onClick = { store.setDefaultTimer(m); timerOpen = false },
                        ) {
                            Text(timerLabel(context, m), color = shell.ink, fontSize = 15.sp)
                        }
                    }
                }
            }
            Divider()
            Column(Modifier.padding(horizontal = 16.dp, vertical = 14.dp)) {
                Text(stringResource(R.string.nr_settings_sound_flavor), color = shell.ink3, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.height(8.dp))
                FlavorSegments(
                    selected = settings.soundFlavor,
                    onSelect = {
                        store.setSoundFlavor(it)
                        NeuroPlayer.setFlavor(context, it)
                    },
                )
                Spacer(Modifier.height(8.dp))
                Text(stringResource(flavorDesc(settings.soundFlavor)), color = shell.ink2, fontSize = 12.5.sp, lineHeight = 18.sp)
            }
        }

        GroupLabel(stringResource(R.string.nr_settings_group_info))
        Panel {
            Row(
                Modifier.fillMaxWidth().clickable(role = Role.Button) {
                    host.openPage(R.string.nr_terms_title) { TermsContent() }
                }.padding(horizontal = 16.dp, vertical = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(stringResource(R.string.nr_terms_title), color = shell.ink, fontSize = 15.sp, modifier = Modifier.weight(1f))
                SmallIcon(ShellIcons.ChevronRight, shell.ink3)
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

private fun flavorLabel(f: SoundFlavor): Int = when (f) {
    SoundFlavor.PURE -> R.string.nr_flavor_pure
    SoundFlavor.BALANCED -> R.string.nr_flavor_balanced
    SoundFlavor.RICH -> R.string.nr_flavor_rich
}

private fun flavorDesc(f: SoundFlavor): Int = when (f) {
    SoundFlavor.PURE -> R.string.nr_flavor_pure_desc
    SoundFlavor.BALANCED -> R.string.nr_flavor_balanced_desc
    SoundFlavor.RICH -> R.string.nr_flavor_rich_desc
}

@Composable
private fun GroupLabel(text: String) {
    Text(
        text, color = LocalShellColors.current.ink3, fontSize = 12.5.sp, fontWeight = FontWeight.Bold,
        modifier = Modifier.padding(start = 4.dp, top = 14.dp, bottom = 8.dp),
    )
}

@Composable
private fun Divider() {
    Box(Modifier.fillMaxWidth().height(1.dp).background(LocalShellColors.current.line))
}

@Composable
private fun ExpandRow(caption: String, title: String, sub: String?, open: Boolean, onClick: () -> Unit) {
    val shell = LocalShellColors.current
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(caption, color = shell.ink3, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            Text(title, color = shell.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            if (sub != null) Text(sub, color = shell.ink2, fontSize = 12.5.sp, maxLines = 2)
        }
        SmallIcon(if (open) ShellIcons.Up else ShellIcons.ChevronDown, shell.ink3)
    }
}

@Composable
private fun ChoiceRow(selected: Boolean, onClick: () -> Unit, content: @Composable () -> Unit) {
    val shell = LocalShellColors.current
    val accent = NeuroResonTool.accent.of(shell.dark)
    val bg by animateColorAsState(if (selected) accent.tint else Color.Transparent, Motion.standard(), label = "choiceBg")
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(bg)
            .selectable(selected, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        RadioDot(selected, accent.onTint, shell.ink3)
        Column(Modifier.weight(1f)) { content() }
    }
}

@Composable
private fun FlavorSegments(selected: SoundFlavor, onSelect: (SoundFlavor) -> Unit) {
    val shell = LocalShellColors.current
    val accent = NeuroResonTool.accent.of(shell.dark)
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(shell.surface2).padding(3.dp),
        horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        SoundFlavor.entries.forEach { f ->
            val on = f == selected
            val bg by animateColorAsState(if (on) accent.tint else Color.Transparent, Motion.standard(), label = "segBg")
            Box(
                Modifier.weight(1f).height(40.dp).clip(RoundedCornerShape(11.dp)).background(bg)
                    .selectable(on, role = Role.RadioButton) { onSelect(f) },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    stringResource(flavorLabel(f)),
                    color = if (on) accent.onTint else shell.ink2,
                    fontSize = 14.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Medium,
                )
            }
        }
    }
}
