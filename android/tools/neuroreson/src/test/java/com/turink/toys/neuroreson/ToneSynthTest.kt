package com.turink.toys.neuroreson

import com.turink.toys.neuroreson.player.SoundFlavor
import com.turink.toys.neuroreson.player.ToneSpec
import com.turink.toys.neuroreson.player.ToneSynth
import com.turink.toys.neuroreson.player.timerMs
import com.turink.toys.neuroreson.player.timerMsOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.sqrt

class ToneSynthTest {
    private val rate = 48_000

    private fun render(spec: ToneSpec, frames: Int, from: ToneSynth? = null): Pair<FloatArray, ToneSynth> {
        val synth = ToneSynth(spec, rate, from)
        val out = FloatArray(frames * 2)
        synth.render(out, frames)
        return out to synth
    }

    private fun channel(buf: FloatArray, ch: Int) = FloatArray(buf.size / 2) { buf[2 * it + ch] }

    /** 0을 위로 지나는 횟수가 곧 1초당 주파수다. */
    private fun risingCrossings(x: FloatArray): Int =
        (1 until x.size).count { x[it - 1] < 0f && x[it] >= 0f }

    private fun rms(x: FloatArray) = sqrt(x.map { it.toDouble() * it }.average())

    @Test
    fun pureToneHasCarrierLeftAndCarrierPlusBeatRight() {
        val (buf, _) = render(ToneSpec(400.0, 6.0, SoundFlavor.PURE), rate)
        assertEquals(400.0, risingCrossings(channel(buf, 0)).toDouble(), 1.0)
        assertEquals(406.0, risingCrossings(channel(buf, 1)).toDouble(), 1.0)
    }

    @Test
    fun amplitudeStaysInRange() {
        SoundFlavor.entries.forEach { f ->
            val (buf, _) = render(ToneSpec(400.0, 10.0, f), rate)
            assertTrue("$f clips", buf.all { abs(it) < 1f })
        }
    }

    @Test
    fun flavorsShareTheSameLoudness() {
        val pure = rms(channel(render(ToneSpec(400.0, 10.0, SoundFlavor.PURE), rate * 4).first, 0))
        SoundFlavor.entries.forEach { f ->
            val level = rms(channel(render(ToneSpec(400.0, 10.0, f), rate * 4).first, 0))
            assertEquals("$f", pure, level, pure * 0.06)
        }
    }

    @Test
    fun loudnessGainCompensatesAddedElements() {
        assertEquals(1.0, SoundFlavor.PURE.loudnessGain, 1e-9)
        assertTrue(SoundFlavor.BALANCED.loudnessGain < 1.0)
    }

    @Test
    fun continuingKeepsThePhase() {
        val spec = ToneSpec(400.0, 6.0, SoundFlavor.PURE)
        val whole = render(spec, 2048).first
        val (firstHalf, synth) = render(spec, 1024)
        val second = render(spec, 1024, from = synth).first
        val joined = firstHalf + second
        for (i in whole.indices) assertEquals(whole[i], joined[i], 1e-5f)
    }

    @Test
    fun richFlavorPulsesAtTheBeat() {
        // 비트 3Hz의 한 주기(16000 샘플)를 100 샘플 창으로 나눠 창별 최대 진폭의 변화를 본다.
        val (buf, _) = render(ToneSpec(400.0, 3.0, SoundFlavor.RICH), rate / 3)
        val left = channel(buf, 0)
        val peaks = left.toList().chunked(480).map { c -> c.maxOf { abs(it) } }
        assertTrue(peaks.max() / peaks.min() > 1.3)
    }

    @Test
    fun flavorKeysRoundTrip() {
        SoundFlavor.entries.forEach { assertEquals(it, SoundFlavor.fromKey(it.key)) }
        assertNull(SoundFlavor.fromKey("loud"))
        assertNull(SoundFlavor.fromKey(null))
    }

    @Test
    fun timerExtraUsesNegativeForUnlimited() {
        assertEquals(-1L, timerMs(null))
        assertEquals(1_800_000L, timerMs(30))
        assertNull(timerMsOrNull(-1L))
        assertEquals(0L, timerMsOrNull(0L))
        assertEquals(60_000L, timerMsOrNull(timerMs(1)))
    }
}
