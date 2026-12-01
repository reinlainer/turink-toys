package com.turink.toys.neuroreson

import android.content.Context
import androidx.annotation.StringRes

private class PresetRes(@StringRes val title: Int, @StringRes val sub: Int)

private val PRESET_RES: Map<String, PresetRes> = mapOf(
    "binaural-delta-3" to PresetRes(R.string.nr_preset_delta_3_title, R.string.nr_preset_delta_3_sub),
    "binaural-theta-6" to PresetRes(R.string.nr_preset_theta_6_title, R.string.nr_preset_theta_6_sub),
    "binaural-alpha-8" to PresetRes(R.string.nr_preset_alpha_8_title, R.string.nr_preset_alpha_8_sub),
    "binaural-alpha-10" to PresetRes(R.string.nr_preset_alpha_10_title, R.string.nr_preset_alpha_10_sub),
    "binaural-beta-18" to PresetRes(R.string.nr_preset_beta_18_title, R.string.nr_preset_beta_18_sub),
    "binaural-gamma-40" to PresetRes(R.string.nr_preset_gamma_40_title, R.string.nr_preset_gamma_40_sub),
)

private fun Preset.res(): PresetRes = checkNotNull(PRESET_RES[id]) { "no strings for preset $id" }

fun Preset.title(context: Context): String = context.getString(res().title)

fun Preset.description(context: Context): String = context.getString(res().sub)

/** 대역 이름과 비트 주파수. 예: `Alpha 10Hz`. */
fun Preset.bandText(): String = "${band.label} ${beatHz}Hz"
