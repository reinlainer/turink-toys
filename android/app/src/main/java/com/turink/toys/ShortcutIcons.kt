package com.turink.toys

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import androidx.core.content.ContextCompat
import androidx.core.graphics.createBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.core.graphics.drawable.IconCompat
import com.turink.toys.core.Tool

/** 도구 아이콘(단색)을 도구 색 위에 흰색으로 얹어 적응형 아이콘으로 만든다. 런처가 모양을 마음대로 잘라도 어울린다. */
object ShortcutIcons {
    private const val CANVAS_DP = 108f
    private const val GLYPH_DP = 46f

    fun adaptive(context: Context, tool: Tool): IconCompat {
        val density = context.resources.displayMetrics.density
        val size = (CANVAS_DP * density).toInt()
        val bitmap = createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(tool.accent.light.solid.toArgb())
        val glyph = checkNotNull(ContextCompat.getDrawable(context, tool.icon)) { "도구 아이콘이 없다: ${tool.id}" }.mutate()
        glyph.setTint(Color.WHITE)
        val inset = ((CANVAS_DP - GLYPH_DP) / 2 * density).toInt()
        glyph.setBounds(inset, inset, size - inset, size - inset)
        glyph.draw(canvas)
        return IconCompat.createWithAdaptiveBitmap(bitmap)
    }
}
