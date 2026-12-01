package com.turink.toys.neuroreson.player

import kotlin.math.PI
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * 사운드 스타일. 저장과 인텐트에는 [key]를 쓴다.
 *
 * 세 스타일은 들어서 구분되도록 서로 다른 요소를 더한다. 수치는 기본음 대비 dB 다.
 * - 순수: 사인파만
 * - 균형: 잔잔한 핑크 노이즈(-18dB)와 옅은 2배음(-18dB)
 * - 풍부: 더 큰 핑크 노이즈(-10dB), 2·3배음(-12·-20dB), 비트 주기의 음량 변조(깊이 35%)
 *
 * 스타일을 바꿔도 전체 음량(RMS)은 같게 맞춘다. 요소를 더하는 만큼 소리가 커지면
 * 듣는 사람은 음색이 아니라 크기 차이로 고르게 된다.
 */
enum class SoundFlavor(
    val key: String,
    harmonic2Db: Double?,
    harmonic3Db: Double?,
    noiseDb: Double?,
    /** 비트 주파수로 두 귀에 같이 거는 음량 변조 깊이(0~1). 아이소크로닉 방식과 같은 원리다. */
    val pulseDepth: Double,
) {
    PURE("pure", null, null, null, 0.0),
    BALANCED("balanced", -18.0, null, -18.0, 0.0),
    RICH("rich", -12.0, -20.0, -10.0, 0.35);

    val harmonic2 = linear(harmonic2Db)
    val harmonic3 = linear(harmonic3Db)
    /** 기본음 RMS 대비 노이즈 RMS 비. */
    val noise = linear(noiseDb)

    /** 순수 톤과 RMS 를 같게 만드는 배율. */
    val loudnessGain: Double = run {
        val pulseMeanSquare = (1 - pulseDepth / 2).pow(2) + pulseDepth.pow(2) / 8
        val toneMeanSquare = (1 + harmonic2.pow(2) + harmonic3.pow(2)) * pulseMeanSquare
        1 / sqrt(toneMeanSquare + noise.pow(2))
    }

    companion object {
        /** 저장값처럼 믿을 수 없는 문자열용. 모르는 키는 null. */
        fun fromKey(value: String?): SoundFlavor? = entries.firstOrNull { it.key == value }
    }
}

/**
 * dB → 진폭 비. companion 이 아니라 최상위에 둔다. enum 항목은 companion 보다 먼저 만들어지므로
 * 항목 생성자에서 companion 함수를 부르면 초기화 전이라 NullPointerException 으로 앱이 죽는다.
 */
private fun linear(db: Double?): Double = if (db == null) 0.0 else 10.0.pow(db / 20)

/** 왼쪽 귀는 반송파, 오른쪽 귀는 반송파 + 비트 주파수. */
data class ToneSpec(val carrierHz: Double, val beatHz: Double, val flavor: SoundFlavor)

/**
 * 바이노럴 톤을 위상 누적으로 실시간 합성한다. 버퍼를 반복하지 않으므로 이음새가 없다.
 *
 * 배음도 좌우 차이를 [ToneSpec.beatHz] 로 맞춘다. 배음을 단순히 정수배로 올리면
 * 좌우 차이도 정수배가 되어 프리셋과 다른 비트(예: 10Hz 프리셋에 20Hz)가 섞인다.
 *
 * [continueFrom] 이 있으면 위상과 노이즈 상태를 이어받는다. 재생 중 스타일·프리셋을 바꾸면
 * 두 합성기를 겹쳐 섞는데, 새 합성기가 위상 0 에서 시작하면 같은 주파수의 사인파 둘이
 * 어긋난 위상으로 더해져 겹치는 동안 소리가 줄거나 순간 비어 버린다.
 */
internal class ToneSynth(spec: ToneSpec, sampleRate: Int, continueFrom: ToneSynth? = null) {
    private val flavor = spec.flavor
    private val incL = TWO_PI * spec.carrierHz / sampleRate
    private val incR = TWO_PI * (spec.carrierHz + spec.beatHz) / sampleRate
    private val incH2L = TWO_PI * 2 * spec.carrierHz / sampleRate
    private val incH2R = TWO_PI * (2 * spec.carrierHz + spec.beatHz) / sampleRate
    private val incH3L = TWO_PI * 3 * spec.carrierHz / sampleRate
    private val incH3R = TWO_PI * (3 * spec.carrierHz + spec.beatHz) / sampleRate
    private val incPulse = TWO_PI * spec.beatHz / sampleRate

    private val toneAmp = BASE_AMP * flavor.loudnessGain
    /** 노이즈 RMS 가 (기본음 RMS × [SoundFlavor.noise]) 가 되게 하는 배율. */
    private val noiseAmp = BASE_AMP / sqrt(2.0) * flavor.noise * flavor.loudnessGain / PinkNoise.RMS

    private var phaseL: Double = continueFrom?.phaseL ?: 0.0
    private var phaseR: Double = continueFrom?.phaseR ?: 0.0
    private var phaseH2L: Double = continueFrom?.phaseH2L ?: 0.0
    private var phaseH2R: Double = continueFrom?.phaseH2R ?: 0.0
    private var phaseH3L: Double = continueFrom?.phaseH3L ?: 0.0
    private var phaseH3R: Double = continueFrom?.phaseH3R ?: 0.0
    private var phasePulse: Double = continueFrom?.phasePulse ?: 0.0

    // 좌우 노이즈는 따로 만든다. 같으면 머리 한가운데 한 점으로 모여 들리고 공간감이 없다.
    // 이어받을 때는 상태를 복사한다. 객체를 함께 쓰면 겹치는 동안 두 합성기가 번갈아 진행시켜
    // 노이즈 성질이 바뀌고, 서로 다른 노이즈가 섞여 음량도 줄어든다.
    private val noiseL: PinkNoise = continueFrom?.noiseL?.copy() ?: PinkNoise(System.nanoTime().toInt())
    private val noiseR: PinkNoise = continueFrom?.noiseR?.copy() ?: PinkNoise(System.nanoTime().toInt() xor 0x5bd1e995)

    /** [out] 에 스테레오 인터리브 샘플 [frames] 개를 덮어쓴다. */
    fun render(out: FloatArray, frames: Int) {
        val f = flavor
        val h2 = f.harmonic2
        val h3 = f.harmonic3
        val depth = f.pulseDepth
        val withNoise = f.noise > 0
        for (i in 0 until frames) {
            var left = sin(phaseL)
            var right = sin(phaseR)
            if (h2 > 0) {
                left += h2 * sin(phaseH2L)
                right += h2 * sin(phaseH2R)
            }
            if (h3 > 0) {
                left += h3 * sin(phaseH3L)
                right += h3 * sin(phaseH3R)
            }
            if (depth > 0) {
                val envelope = 1 - depth / 2 + depth / 2 * sin(phasePulse)
                left *= envelope
                right *= envelope
            }
            left *= toneAmp
            right *= toneAmp
            // 노이즈 상태는 늘 진행시킨다. 노이즈 없는 스타일에서 넘어갈 때도 이어받을 수 있게 한다.
            val nl = noiseL.next()
            val nr = noiseR.next()
            if (withNoise) {
                left += nl * noiseAmp
                right += nr * noiseAmp
            }
            out[2 * i] = left.toFloat()
            out[2 * i + 1] = right.toFloat()
            advance()
        }
    }

    private fun advance() {
        phaseL = wrap(phaseL + incL)
        phaseR = wrap(phaseR + incR)
        phaseH2L = wrap(phaseH2L + incH2L)
        phaseH2R = wrap(phaseH2R + incH2R)
        phaseH3L = wrap(phaseH3L + incH3L)
        phaseH3R = wrap(phaseH3R + incH3R)
        phasePulse = wrap(phasePulse + incPulse)
    }

    private companion object {
        const val TWO_PI = 2 * PI
        /** 순수 톤의 진폭. 스타일과 무관하게 RMS 기준이 된다. */
        const val BASE_AMP = 0.15

        fun wrap(phase: Double): Double = if (phase >= TWO_PI) phase - TWO_PI else phase
    }
}

/**
 * 핑크 노이즈(옥타브마다 -3dB). 흰 노이즈보다 고역이 덜 쏘아 배경음으로 오래 들을 만하다.
 * Paul Kellet 의 근사 필터(세 단 저역 통과 합)를 쓴다.
 */
internal class PinkNoise(seed: Int) {
    private var rng = seed or 1
    private var b0 = 0.0
    private var b1 = 0.0
    private var b2 = 0.0

    fun copy(): PinkNoise = PinkNoise(rng).also {
        it.b0 = b0
        it.b1 = b1
        it.b2 = b2
    }

    fun next(): Double {
        val white = white()
        b0 = 0.99765 * b0 + white * 0.0990460
        b1 = 0.96300 * b1 + white * 0.2965164
        b2 = 0.57000 * b2 + white * 1.0526913
        return b0 + b1 + b2 + white * 0.1848
    }

    /** xorshift32. -1 ~ 1 균등 분포. */
    private fun white(): Double {
        var x = rng
        x = x xor (x shl 13)
        x = x xor (x ushr 17)
        x = x xor (x shl 5)
        rng = x
        return x / 2147483648.0
    }

    companion object {
        /**
         * 출력 RMS. 필터 계수로 정해지는 값이라 한 번 재서 쓴다.
         * 손으로 계산한 상수를 두면 계수를 고칠 때 함께 고치는 것을 놓친다.
         */
        val RMS: Double = run {
            val gen = PinkNoise(0x2545F491)
            repeat(8192) { gen.next() }
            var sum = 0.0
            val n = 1 shl 17
            repeat(n) {
                val v = gen.next()
                sum += v * v
            }
            sqrt(sum / n)
        }
    }
}
