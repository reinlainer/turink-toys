package com.turink.toys.neuroreson.player

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Process
import android.os.SystemClock
import android.util.Log
import kotlin.math.max
import kotlin.math.min

/**
 * AudioTrack 에 [ToneSynth] 출력을 흘려보내는 전용 스레드.
 *
 * 소리 크기는 전부 샘플 단위 램프로 바꾼다. 시작·재개는 서서히 올리고 일시정지·정지는 짧게 내린다.
 * 볼륨을 한 번에 바꾸면 파형이 끊겨 '틱' 소리가 난다.
 * 프리셋·사운드 스타일 변경은 두 합성기를 겹쳐 [CROSSFADE_S] 동안 섞는다.
 *
 * 제어 메서드는 어느 스레드에서 불러도 된다. 오디오 스레드는 [lock] 으로 명령을 받는다.
 */
internal class ToneEngine(private val onFailure: (Throwable) -> Unit) {
    @Suppress("PLATFORM_CLASS_MAPPED_TO_KOTLIN") // wait/notify에 쓰는 모니터
    private val lock = Object()
    private var thread: Thread? = null

    // lock 보호
    private var wantPlaying = false
    private var stopRequested = false
    private var pendingSpec: ToneSpec? = null

    /** 이 시각(elapsedRealtime)에 소리가 0 이 되도록 [TIMER_FADE_MS] 동안 줄인다. 무제한이면 [NO_FADE]. */
    @Volatile
    var fadeOutEndRealtime: Long = NO_FADE

    fun start(spec: ToneSpec) {
        check(thread == null) { "engine already started" }
        synchronized(lock) {
            wantPlaying = true
            stopRequested = false
            pendingSpec = null
        }
        thread = Thread({ run(spec) }, "NeuroToneEngine").also { it.start() }
    }

    fun setSpec(spec: ToneSpec) = synchronized(lock) {
        pendingSpec = spec
        lock.notifyAll()
    }

    fun pause() = synchronized(lock) {
        wantPlaying = false
        lock.notifyAll()
    }

    fun resume() = synchronized(lock) {
        wantPlaying = true
        lock.notifyAll()
    }

    /** 램프를 내린 뒤 스레드가 스스로 트랙을 해제하고 끝난다. 호출 스레드를 막지 않는다. */
    fun stop() {
        synchronized(lock) {
            stopRequested = true
            lock.notifyAll()
        }
        thread = null
    }

    private fun run(initial: ToneSpec) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
        var track: AudioTrack? = null
        try {
            val sampleRate = AudioTrack.getNativeOutputSampleRate(AudioManager.STREAM_MUSIC)
            track = createTrack(sampleRate)
            track.play()

            val chunkMs = CHUNK_FRAMES * 1000L / sampleRate
            val upStep = 1f / (FADE_IN_S * sampleRate)
            val downStep = 1f / (RAMP_DOWN_S * sampleRate)
            val crossStep = 1f / (CROSSFADE_S * sampleRate)
            val bufA = FloatArray(CHUNK_FRAMES * 2)
            val bufB = FloatArray(CHUNK_FRAMES * 2)

            var current = ToneSynth(initial, sampleRate)
            var next: ToneSynth? = null
            var cross = 0f
            var gain = 0f

            while (true) {
                val target: Float
                synchronized(lock) {
                    pendingSpec?.let { spec ->
                        // 겹치는 중에 또 바뀌면 진행 중인 쪽을 확정하고 새로 겹친다.
                        next?.let { current = it }
                        next = ToneSynth(spec, sampleRate, current)
                        cross = 0f
                        pendingSpec = null
                        logSwitch(spec, "crossfade")
                    }
                    if (gain == 0f && stopRequested) return
                    if (gain == 0f && !wantPlaying) {
                        track.pause()
                        track.flush()
                        while (!wantPlaying && !stopRequested) lock.wait()
                        if (stopRequested) return
                        // 멈춰 있는 동안 받은 변경은 겹칠 소리가 없으니 곧바로 바꾼다.
                        // 겹치던 쪽을 먼저 확정해야 그 뒤에 받은 변경이 덮이지 않는다.
                        next?.let { current = it }
                        next = null
                        pendingSpec?.let {
                            current = ToneSynth(it, sampleRate, current)
                            logSwitch(it, "resume")
                        }
                        pendingSpec = null
                        track.play()
                    }
                    target = if (wantPlaying && !stopRequested) 1f else 0f
                }

                current.render(bufA, CHUNK_FRAMES)
                val incoming = next
                incoming?.render(bufB, CHUNK_FRAMES)

                val now = SystemClock.elapsedRealtime()
                val fadeFrom = timerGain(now)
                val fadeTo = timerGain(now + chunkMs)
                for (i in 0 until CHUNK_FRAMES) {
                    gain = if (gain < target) min(target, gain + upStep) else max(target, gain - downStep)
                    var left = bufA[2 * i]
                    var right = bufA[2 * i + 1]
                    if (incoming != null) {
                        cross = min(1f, cross + crossStep)
                        left = left * (1f - cross) + bufB[2 * i] * cross
                        right = right * (1f - cross) + bufB[2 * i + 1] * cross
                    }
                    val g = gain * (fadeFrom + (fadeTo - fadeFrom) * i / CHUNK_FRAMES)
                    bufA[2 * i] = left * g
                    bufA[2 * i + 1] = right * g
                }
                if (incoming != null && cross >= 1f) {
                    current = incoming
                    next = null
                }

                val written = track.write(bufA, 0, bufA.size, AudioTrack.WRITE_BLOCKING)
                if (written < 0) throw IllegalStateException("AudioTrack.write failed: $written")
            }
        } catch (t: Throwable) {
            onFailure(t)
        } finally {
            track?.let {
                try {
                    it.stop()
                } catch (_: IllegalStateException) {
                }
                it.release()
            }
        }
    }

    /** 세션 중 소리 변경이 실제로 엔진에 닿았는지 확인하는 유일한 근거다. */
    private fun logSwitch(spec: ToneSpec, how: String) {
        Log.i(NeuroPlaybackService.LOG_TAG, "tone ${spec.carrierHz}+${spec.beatHz}Hz ${spec.flavor} ($how)")
    }

    private fun timerGain(atRealtime: Long): Float {
        val end = fadeOutEndRealtime
        if (end == NO_FADE) return 1f
        return ((end - atRealtime).toFloat() / TIMER_FADE_MS).coerceIn(0f, 1f)
    }

    private fun createTrack(sampleRate: Int): AudioTrack {
        val minBytes = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_STEREO,
            AudioFormat.ENCODING_PCM_FLOAT,
        )
        return AudioTrack.Builder()
            .setAudioAttributes(AUDIO_ATTRIBUTES)
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                    .build(),
            )
            .setTransferMode(AudioTrack.MODE_STREAM)
            .setBufferSizeInBytes(max(minBytes * 2, CHUNK_FRAMES * 2 * 4 * 4))
            .build()
    }

    companion object {
        const val NO_FADE = Long.MAX_VALUE
        const val TIMER_FADE_MS = 10_000L

        val AUDIO_ATTRIBUTES: AudioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build()

        private const val CHUNK_FRAMES = 1024
        private const val FADE_IN_S = 0.8f
        private const val RAMP_DOWN_S = 0.08f
        private const val CROSSFADE_S = 0.4f
    }
}
