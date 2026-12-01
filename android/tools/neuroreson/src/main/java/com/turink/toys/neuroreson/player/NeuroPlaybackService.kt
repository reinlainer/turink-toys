package com.turink.toys.neuroreson.player

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.graphics.drawable.Icon
import android.widget.Toast
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.turink.toys.core.ToolNotifications
import com.turink.toys.neuroreson.NeuroResonTool
import com.turink.toys.neuroreson.Preset
import com.turink.toys.neuroreson.R
import com.turink.toys.neuroreson.bandText
import com.turink.toys.neuroreson.presetById
import com.turink.toys.neuroreson.title

/**
 * 재생 세션의 유일한 원본. 소리·타이머·오디오 포커스·이어폰 분리·MediaSession·알림을 모두 여기서 결정하고
 * 바뀔 때마다 [NeuroPlayer.state]로 내놓는다. 화면은 명령을 보내고 받은 상태를 그리기만 한다.
 *
 * 타이머를 화면이 아니라 여기 두는 이유: 화면을 끈 채 쓰는 앱이라 만료·페이드·이어폰 분리 감지가
 * 화면 쪽에 있으면 정작 필요한 때 동작하지 않는다.
 *
 * 알림의 남은 시간은 Chronometer가 스스로 센다. 매초 알림과 MediaSession을 갱신하면
 * 그때마다 블루투스 기기로 AVRCP 메시지가 나가므로 상태가 바뀔 때만 갱신한다.
 *
 * 모든 상태 변경은 메인 스레드에서 일어난다(onStartCommand·MediaSession 콜백·포커스 리스너·수신기).
 */
class NeuroPlaybackService : Service() {

    private val main = Handler(Looper.getMainLooper())
    private lateinit var audioManager: AudioManager

    private var engine: ToneEngine? = null
    private var session: MediaSession? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var focusRequest: AudioFocusRequest? = null
    private var focusRequested = false
    private var resumeOnFocusGain = false
    private var noisyRegistered = false
    private var lastStartId = 0

    private var status = PlayerStatus.IDLE
    private var preset: Preset? = null
    private var timerTotalMs: Long? = null
    private var segmentStartRealtime = 0L
    private var elapsedAtSegmentMs = 0L
    private var remainingAtSegmentMs = 0L

    private val expiryCheck = Runnable { checkExpiry() }

    private val noisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) pause(Reason.NOISY)
        }
    }

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_LOSS -> {
                resumeOnFocusGain = false
                // 잠시 뺏겨 멈춰 있던 중에 완전히 잃으면 되찾을 일이 없으니 요청만 거둔다.
                if (status == PlayerStatus.PLAYING) pause(Reason.FOCUS) else abandonFocus()
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> if (status == PlayerStatus.PLAYING) {
                resumeOnFocusGain = true
                pause(Reason.FOCUS_TRANSIENT)
            }
            AudioManager.AUDIOFOCUS_GAIN -> if (resumeOnFocusGain && status == PlayerStatus.PAUSED) {
                resumeOnFocusGain = false
                resume(Reason.FOCUS_GAIN)
            }
            // LOSS_TRANSIENT_CAN_DUCK: 시스템이 알아서 줄인다.
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        audioManager = getSystemService(AudioManager::class.java)
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        lastStartId = startId
        when (intent?.action) {
            ACTION_PLAY -> play(intent)
            ACTION_PAUSE -> pause(Reason.USER)
            ACTION_RESUME -> resume(Reason.USER)
            ACTION_STOP -> stop(reasonOf(intent))
            ACTION_UPDATE -> update(intent)
        }
        // 세션 없이 명령만 받은 경우. startId를 넘겨 뒤이어 들어온 재생 명령까지 끊지 않는다.
        if (status == PlayerStatus.IDLE) stopSelf(startId)
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // 재생 중이면 계속 들려주고, 멈춰 있던 세션은 되살릴 화면이 없으니 닫는다.
        if (status != PlayerStatus.PLAYING) stop(Reason.TASK_REMOVED)
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        if (status != PlayerStatus.IDLE) teardown()
        publishIdleIfNeeded()
        super.onDestroy()
    }

    // region 명령

    private fun play(intent: Intent) {
        val spec = readTone(intent) ?: throw IllegalArgumentException("play without tone")
        val next = presetById(intent.getStringExtra(EXTRA_PRESET_ID))
            ?: throw IllegalArgumentException("play with unknown preset")

        engine?.stop()
        engine = null
        resumeOnFocusGain = false
        preset = next
        timerTotalMs = readTimer(intent)
        elapsedAtSegmentMs = 0L
        remainingAtSegmentMs = timerTotalMs ?: 0L
        segmentStartRealtime = SystemClock.elapsedRealtime()
        status = PlayerStatus.PLAYING

        // startForegroundService로 시작했으므로 실패하더라도 먼저 전면 알림을 올린다(5초 계약).
        startForegroundCompat(buildNotification())

        if (!requestFocus()) {
            stop(Reason.FOCUS_DENIED)
            return
        }
        engine = ToneEngine(::onEngineFailure).also {
            it.start(spec)
            it.fadeOutEndRealtime = fadeEnd()
        }
        enterPlaying()
        refresh(Reason.USER)
    }

    private fun pause(reason: Reason) {
        if (status != PlayerStatus.PLAYING) return
        rebaseClock()
        status = PlayerStatus.PAUSED
        engine?.pause()
        leavePlaying()
        if (reason != Reason.FOCUS_TRANSIENT) abandonFocus()
        refresh(reason)
    }

    private fun resume(reason: Reason) {
        if (status != PlayerStatus.PAUSED) return
        if (!AudioOutputs.hasHeadphones(this)) {
            Toast.makeText(this, R.string.nr_toast_headphones_required, Toast.LENGTH_SHORT).show()
            publish(Reason.HEADPHONES)
            return
        }
        if (!requestFocus()) {
            publish(Reason.FOCUS_DENIED)
            return
        }
        resumeOnFocusGain = false
        segmentStartRealtime = SystemClock.elapsedRealtime()
        status = PlayerStatus.PLAYING
        engine?.let {
            it.fadeOutEndRealtime = fadeEnd()
            it.resume()
        }
        enterPlaying()
        refresh(reason)
    }

    private fun stop(reason: Reason) {
        if (status == PlayerStatus.IDLE) return
        teardown()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        publish(reason)
        stopSelf(lastStartId)
    }

    /** 세션 중 프리셋·사운드 스타일·타이머 변경. 세션이 없으면 무시한다. */
    private fun update(intent: Intent) {
        if (status == PlayerStatus.IDLE) return
        readTone(intent)?.let { spec ->
            preset = presetById(intent.getStringExtra(EXTRA_PRESET_ID))
                ?: throw IllegalArgumentException("update with unknown preset")
            engine?.setSpec(spec)
        }
        if (intent.hasExtra(EXTRA_TIMER_MS)) {
            // 타이머를 새로 고르면 지금부터 그 시간만큼 남는다. 경과 시간은 이어간다.
            rebaseClock()
            timerTotalMs = readTimer(intent)
            remainingAtSegmentMs = timerTotalMs ?: 0L
            engine?.fadeOutEndRealtime = if (status == PlayerStatus.PLAYING) fadeEnd() else ToneEngine.NO_FADE
            if (status == PlayerStatus.PLAYING) {
                scheduleExpiry()
                acquireWakeLock()
            }
        }
        refresh(Reason.USER)
    }

    // endregion

    // region 시계

    private fun isTimed(): Boolean = timerTotalMs != null

    private fun segmentMs(): Long =
        if (status == PlayerStatus.PLAYING) SystemClock.elapsedRealtime() - segmentStartRealtime else 0L

    private fun elapsedNow(): Long = elapsedAtSegmentMs + segmentMs()

    private fun remainingNow(): Long? =
        if (isTimed()) (remainingAtSegmentMs - segmentMs()).coerceAtLeast(0L) else null

    /** 지금까지 흐른 시간을 확정하고 새 구간을 시작한다. */
    private fun rebaseClock() {
        elapsedAtSegmentMs = elapsedNow()
        remainingNow()?.let { remainingAtSegmentMs = it }
        segmentStartRealtime = SystemClock.elapsedRealtime()
    }

    private fun fadeEnd(): Long =
        remainingNow()?.let { SystemClock.elapsedRealtime() + it } ?: ToneEngine.NO_FADE

    private fun scheduleExpiry() {
        main.removeCallbacks(expiryCheck)
        val left = remainingNow() ?: return
        main.postDelayed(expiryCheck, left)
    }

    private fun checkExpiry() {
        if (status != PlayerStatus.PLAYING) return
        val left = remainingNow() ?: return
        if (left <= 0L) stop(Reason.TIMER) else main.postDelayed(expiryCheck, left)
    }

    // endregion

    // region 재생 중에만 필요한 자원

    private fun enterPlaying() {
        scheduleExpiry()
        acquireWakeLock()
        if (!noisyRegistered) {
            ContextCompat.registerReceiver(
                this,
                noisyReceiver,
                IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                ContextCompat.RECEIVER_NOT_EXPORTED,
            )
            noisyRegistered = true
        }
    }

    private fun leavePlaying() {
        main.removeCallbacks(expiryCheck)
        releaseWakeLock()
        if (noisyRegistered) {
            unregisterReceiver(noisyReceiver)
            noisyRegistered = false
        }
    }

    private fun teardown() {
        leavePlaying()
        engine?.stop()
        engine = null
        abandonFocus()
        resumeOnFocusGain = false
        session?.run {
            isActive = false
            release()
        }
        session = null
        status = PlayerStatus.IDLE
        preset = null
        timerTotalMs = null
    }

    private fun acquireWakeLock() {
        releaseWakeLock()
        val pm = getSystemService(PowerManager::class.java)
        // 타이머가 있으면 끝난 뒤 조금 더, 무제한이면 넉넉히 잡되 영구 점유는 피한다.
        val timeout = (remainingNow() ?: UNLIMITED_WAKE_MS) + WAKE_MARGIN_MS
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "NeuroReson::Playback").apply {
            setReferenceCounted(false)
            acquire(timeout)
        }
    }

    private fun releaseWakeLock() {
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
    }

    private fun requestFocus(): Boolean {
        val request = focusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(ToneEngine.AUDIO_ATTRIBUTES)
            .setOnAudioFocusChangeListener(focusListener, main)
            .build()
            .also { focusRequest = it }
        focusRequested = audioManager.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        return focusRequested
    }

    private fun abandonFocus() {
        if (!focusRequested) return
        focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
        focusRequested = false
    }

    private fun onEngineFailure(error: Throwable) {
        Log.e(LOG_TAG, "tone engine failed", error)
        main.post { stop(Reason.ERROR) }
    }

    // endregion

    // region 발행

    private fun refresh(reason: Reason) {
        updateSession()
        postNotification()
        publish(reason)
    }

    private fun publish(reason: Reason) {
        NeuroPlayer.publish { seq ->
            PlayerSnapshot(
                status = status,
                presetId = preset?.id,
                timerTotalMs = timerTotalMs,
                remainingMs = remainingNow(),
                elapsedMs = elapsedNow(),
                atWallMs = System.currentTimeMillis(),
                reason = reason,
                seq = seq,
            )
        }
    }

    /** 시스템이 서비스를 거둬 간 경우에도 화면이 재생 중으로 남지 않게 한다. */
    private fun publishIdleIfNeeded() {
        if (NeuroPlayer.state.value.status != PlayerStatus.IDLE) publish(Reason.ERROR)
    }

    /** 미디어 세션. 시스템 미디어 조작부와 알림이 이 세션의 상태를 그린다. */
    private fun ensureSession(): MediaSession = session ?: MediaSession(this, "NeuroReson").also {
        it.setCallback(
            object : MediaSession.Callback() {
                override fun onPlay() = resume(Reason.USER)
                override fun onPause() = pause(Reason.USER)
                override fun onStop() = stop(Reason.USER)
                override fun onCustomAction(action: String, extras: Bundle?) {
                    if (action == CUSTOM_STOP) stop(Reason.USER)
                }
            },
            main,
        )
        it.isActive = true
        session = it
    }

    /**
     * 시간 제한이 있으면 길이를 타이머 전체로, 위치를 흐른 시간으로 알려 시스템 조작부가 남은 시간을 스스로 센다.
     * 되감기는 허용하지 않으므로 진행 막대는 표시만 한다.
     */
    private fun updateSession() {
        val current = preset ?: return
        val s = ensureSession()
        s.setMetadata(
            MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, current.title(this))
                .putString(MediaMetadata.METADATA_KEY_ARTIST, current.bandText())
                .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, current.bandText())
                .apply { timerTotalMs?.let { putLong(MediaMetadata.METADATA_KEY_DURATION, it) } }
                .build(),
        )
        val playing = status == PlayerStatus.PLAYING
        val toggle = if (playing) PlaybackState.ACTION_PAUSE else PlaybackState.ACTION_PLAY
        s.setPlaybackState(
            PlaybackState.Builder()
                .setActions(toggle or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_STOP)
                // 시스템 미디어 조작부는 정지 버튼을 따로 두지 않으므로 정지를 사용자 동작으로 더한다.
                .addCustomAction(
                    PlaybackState.CustomAction.Builder(CUSTOM_STOP, getString(R.string.nr_stop), R.drawable.nr_notif_stop).build(),
                )
                .setState(
                    if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
                    elapsedNow(),
                    if (playing) 1f else 0f,
                )
                .build(),
        )
    }

    private fun postNotification() {
        if (status == PlayerStatus.IDLE) return
        try {
            NotificationManagerCompat.from(this).notify(NOTIFICATION_ID, buildNotification())
        } catch (e: SecurityException) {
            // 알림 권한이 없으면 표시만 생략된다. 재생은 전면 서비스로 계속된다.
            Log.w(LOG_TAG, "notification not permitted", e)
        }
    }

    private fun startForegroundCompat(notification: Notification) {
        ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    }

    private fun buildNotification(): Notification {
        val current = checkNotNull(preset) { "preset not set" }
        val playing = status == PlayerStatus.PLAYING
        val toggle = if (playing) {
            Notification.Action.Builder(
                Icon.createWithResource(this, R.drawable.nr_notif_pause), getString(R.string.nr_pause),
                servicePendingIntent(ACTION_PAUSE, 20),
            ).build()
        } else {
            Notification.Action.Builder(
                Icon.createWithResource(this, R.drawable.nr_notif_play), getString(R.string.nr_play),
                servicePendingIntent(ACTION_RESUME, 21),
            ).build()
        }
        val stopAction = Notification.Action.Builder(
            Icon.createWithResource(this, R.drawable.nr_notif_stop), getString(R.string.nr_stop),
            servicePendingIntent(ACTION_STOP, 22),
        ).build()
        val line = if (playing) current.bandText() else "${getString(R.string.nr_notif_paused)} · ${current.bandText()}"

        return ToolNotifications.platformBuilder(this, NeuroResonTool, CHANNEL_ID)
            .setContentTitle(current.title(this))
            .setContentText(line)
            .addAction(toggle)
            .addAction(stopAction)
            .setStyle(Notification.MediaStyle().setMediaSession(ensureSession().sessionToken).setShowActionsInCompactView(0, 1))
            // 재생 중에는 밀어서 지울 수 없고, 일시정지 중에 지우면 세션을 끝낸다.
            .setOngoing(playing)
            .setDeleteIntent(stopPendingIntent(Reason.DISMISS, 23))
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            // 안드로이드 12부터는 전면 서비스 알림을 늦게 띄우므로 바로 보이게 한다. 그 전 버전은 원래 바로 띄운다.
            .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE) }
            .build()
    }

    private fun servicePendingIntent(action: String, requestCode: Int): PendingIntent =
        PendingIntent.getService(
            this,
            requestCode,
            intent(this, action),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    private fun stopPendingIntent(reason: Reason, requestCode: Int): PendingIntent =
        PendingIntent.getService(
            this,
            requestCode,
            intent(this, ACTION_STOP).putExtra(EXTRA_REASON, reason.name),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    private fun ensureNotificationChannel() {
        ToolNotifications.ensureChannel(
            this,
            NeuroResonTool,
            CHANNEL_ID,
            R.string.nr_channel_name,
            NotificationManager.IMPORTANCE_LOW,
        ) {
            setShowBadge(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            description = getString(R.string.nr_channel_desc)
        }
    }

    // endregion

    private fun readTone(intent: Intent): ToneSpec? {
        if (!intent.hasExtra(EXTRA_CARRIER_HZ)) return null
        val flavor = SoundFlavor.fromKey(intent.getStringExtra(EXTRA_FLAVOR))
            ?: throw IllegalArgumentException("unknown sound flavor")
        return ToneSpec(
            carrierHz = intent.getDoubleExtra(EXTRA_CARRIER_HZ, 0.0),
            beatHz = intent.getDoubleExtra(EXTRA_BEAT_HZ, 0.0),
            flavor = flavor,
        )
    }

    private fun readTimer(intent: Intent): Long? = timerMsOrNull(intent.getLongExtra(EXTRA_TIMER_MS, -1L))

    private fun reasonOf(intent: Intent): Reason =
        intent.getStringExtra(EXTRA_REASON)?.let { name -> Reason.entries.firstOrNull { it.name == name } } ?: Reason.USER

    companion object {
        const val ACTION_PLAY = "com.turink.toys.neuroreson.player.PLAY"
        const val ACTION_PAUSE = "com.turink.toys.neuroreson.player.PAUSE"
        const val ACTION_RESUME = "com.turink.toys.neuroreson.player.RESUME"
        const val ACTION_STOP = "com.turink.toys.neuroreson.player.STOP"
        const val ACTION_UPDATE = "com.turink.toys.neuroreson.player.UPDATE"
        private const val CUSTOM_STOP = "stop"

        const val EXTRA_PRESET_ID = "presetId"
        const val EXTRA_CARRIER_HZ = "carrierHz"
        const val EXTRA_BEAT_HZ = "beatHz"
        const val EXTRA_FLAVOR = "flavor"
        const val EXTRA_TIMER_MS = "timerMs"
        const val EXTRA_REASON = "reason"

        const val LOG_TAG = "NeuroPlayer"
        private const val CHANNEL_ID = "neuroreson.playback"
        private const val NOTIFICATION_ID = 4101
        private const val UNLIMITED_WAKE_MS = 8 * 60 * 60 * 1000L
        private const val WAKE_MARGIN_MS = 60 * 1000L

        fun intent(context: Context, action: String): Intent =
            Intent(context, NeuroPlaybackService::class.java).setAction(action)
    }
}
