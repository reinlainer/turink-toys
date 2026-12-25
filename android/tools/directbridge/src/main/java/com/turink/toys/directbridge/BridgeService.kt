package com.turink.toys.directbridge

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.turink.toys.core.ToolNotifications
import com.turink.toys.core.fill
import java.time.LocalDate

/** Wi-Fi Direct 그룹과 프록시를 함께 켜고 끄는 앞단 서비스. */
class BridgeService : Service(), WifiDirectGroup.Listener {

    private lateinit var config: BridgeConfig
    private lateinit var group: WifiDirectGroup
    private lateinit var tracker: DeviceTracker
    private lateinit var limits: UsageLimits
    private lateinit var limitNotifications: LimitNotifications
    @Volatile private var proxy: BridgeServer? = null
    @Volatile private var usage: UsageWorker? = null
    private var running = false
    private var lastNotified: Pair<Phase, Int>? = null
    private val handler = Handler(Looper.getMainLooper())

    private val connectivity by lazy { getSystemService(ConnectivityManager::class.java) }
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
            val source = sourceOf(caps)
            BridgeState.update { it.copy(internet = source) }
        }

        override fun onLost(network: Network) {
            BridgeState.update { it.copy(internet = InternetSource.NONE) }
        }
    }

    override fun onCreate() {
        super.onCreate()
        config = BridgeConfig(this)
        group = WifiDirectGroup(this, this)
        tracker = DeviceTracker(
            DeviceNames.get(this),
            activeIps = { proxy?.links?.addresses.orEmpty() },
            refreshGroup = { handler.post { group.refresh() } },
            publish = { devices ->
                BridgeState.update { it.copy(devices = devices) }
                usage?.update(devices)
            },
        )
        limits = UsageLimits.get(this)
        limitNotifications = LimitNotifications(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> stopBridge()
            ACTION_RESTART -> restartGroup()
            ACTION_SHOW_NOTIFICATION -> showNotificationAgain()
            ACTION_LIFT -> liftLimit(intent)
            ACTION_DISCONNECT -> disconnect(intent)
            else -> startBridge()
        }
        return START_NOT_STICKY
    }

    private fun startBridge() {
        if (running) return
        running = true
        lastNotified = null
        limitNotifications.clear()
        BridgeState.update { it.copy(phase = Phase.STARTING, error = null, clients = 0, devices = emptyList()) }
        ServiceCompat.startForeground(
            this, NOTIFICATION_ID, buildNotification(Phase.STARTING, 0),
            ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE,
        )
        // 첫 연결부터 인터넷 종류를 맞게 세도록, 알림이 오기 전에 지금 상태를 먼저 읽는다.
        val now = connectivity.getNetworkCapabilities(connectivity.activeNetwork)?.let(::sourceOf) ?: InternetSource.NONE
        BridgeState.update { it.copy(internet = now) }
        connectivity.registerDefaultNetworkCallback(networkCallback)
        try {
            // iPad 등의 HTTP 프록시와 Mac 프록시 터널의 SOCKS5를 한 포트에서 받는다.
            val limitPage = ProxyPage(getString(R.string.db_limit_page_title), getString(R.string.db_limit_page_body))
            val holdPage = ProxyPage(getString(R.string.db_hold_page_title), getString(R.string.db_hold_page_body))
            val pages = ProxyPages(ProxyPage(getString(R.string.db_page_title), getString(R.string.db_page_body))) {
                when (it) {
                    Refusal.LIMIT -> limitPage
                    Refusal.HOLD -> holdPage
                }
            }
            val server = BridgeServer(config.port, pages).also { it.start() }
            proxy = server
            usage = UsageWorker(
                server, UsageBook.get(this), { limits.rules.value },
                held = { BridgeState.heldDevices(SystemClock.elapsedRealtime()) },
            ) { blocked -> handler.post { showLimits(blocked) } }.also { it.start() }
        } catch (e: Exception) {
            onError(BridgeError.PORT)
            return
        }
        group.start(config.networkName, config.passphrase)
    }

    /** Wi-Fi 이름이나 비밀번호를 바꾼 뒤 새 설정으로 그룹만 다시 연다. 프록시는 그대로 둔다. */
    private fun restartGroup() {
        if (!running) {
            stopSelf()
            return
        }
        tracker.stop()
        BridgeState.update { it.copy(phase = Phase.STARTING, clients = 0) }
        notifyState()
        group.stop()
        group.start(config.networkName, config.passphrase)
    }

    /** 공유 중에는 알림이 늘 보이도록, 사용자가 닫았거나 앱을 열었을 때 현재 상태로 다시 올린다. */
    private fun showNotificationAgain() {
        if (!running) {
            stopSelf()
            return
        }
        lastNotified = null
        notifyState()
    }

    /** 막은 기기의 알림을 띄우고, 풀린 기기의 알림을 내린다. */
    private fun showLimits(blocked: Set<String>) {
        val today = UsageBook.get(this).today.value ?: return
        if (!running) return
        val names = Devices.displayNames(
            BridgeState.state.value.devices, DeviceNames.get(this).aliases.value,
            getString(R.string.db_devices_new), getString(R.string.db_devices_new_n),
        )
        limitNotifications.update(blocked, today, limits.rules.value) { names[it] ?: getString(R.string.db_devices_new) }
    }

    /** 알림의 「오늘만 해제」. 자정이 지난 뒤 누른 묵은 알림은 새 날의 한도를 풀지 않고 내리기만 한다. */
    private fun liftLimit(intent: Intent) {
        val key = intent.getStringExtra(EXTRA_DEVICE)
        if (key != null) {
            val today = LocalDate.now()
            if (intent.getStringExtra(EXTRA_DATE) == today.toString()) limits.lift(key, today)
            LimitNotifications.cancel(this, key)
        }
        if (!running) stopSelf()
    }

    /** 고른 기기의 접속을 끊는다. 고른 시간 동안은 다시 접속하지 못한다. */
    private fun disconnect(intent: Intent) {
        if (!running) {
            stopSelf()
            return
        }
        val device = BridgeState.state.value.devices.firstOrNull { it.key == intent.getStringExtra(EXTRA_DEVICE) } ?: return
        val time = HoldTime.entries.first { it.name == intent.getStringExtra(EXTRA_HOLD_TIME) }
        time.hold(device, SystemClock.elapsedRealtime())?.let { hold ->
            BridgeState.update { it.copy(holds = it.holds + (device.key to hold)) }
        }
        usage?.disconnect(device.key)
        device.address?.let(group::remove)
    }

    private fun sourceOf(caps: NetworkCapabilities) = when {
        caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> InternetSource.CELLULAR
        caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> InternetSource.WIFI
        else -> InternetSource.OTHER
    }

    private fun stopBridge() {
        if (running) {
            running = false
            tracker.stop()
            group.stop()
            proxy?.stop()
            proxy = null
            usage?.stop()
            usage = null
            limitNotifications.clear()
            try { connectivity.unregisterNetworkCallback(networkCallback) } catch (e: Exception) { }
        }
        BridgeState.update { it.copy(phase = Phase.OFF, clients = 0, error = null, holds = emptyMap()) }
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onGroupReady(ownerAddress: String) {
        BridgeState.update { it.copy(phase = Phase.RUNNING, ownerAddress = ownerAddress, error = null) }
        tracker.start(ownerAddress)
        notifyState()
    }

    override fun onClientsChanged(clients: List<GroupClient>) {
        BridgeState.update { it.copy(clients = clients.size) }
        tracker.update(clients)
        notifyState()
    }

    override fun onGroupLost() {
        if (!running) return
        tracker.stop()
        BridgeState.update { it.copy(phase = Phase.STARTING, clients = 0) }
        notifyState()
    }

    override fun onError(error: BridgeError) {
        if (!running) return
        // 오류가 나면 모두 정리하고 원인을 화면에 남긴다.
        stopBridge()
        BridgeState.showError(error)
    }

    private fun notifyState() {
        val s = BridgeState.state.value
        val key = s.phase to s.clients
        if (key == lastNotified || !running) return
        lastNotified = key
        getSystemService(NotificationManager::class.java)
            .notify(NOTIFICATION_ID, buildNotification(s.phase, s.clients))
    }

    private fun buildNotification(phase: Phase, clients: Int): Notification {
        // 공유 중 알림은 늘 떠 있으므로 앱 아이콘 배지는 아무것도 알려 주지 않는다.
        ToolNotifications.ensureChannel(
            this, DirectBridgeTool, CHANNEL_ID, R.string.db_noti_channel, NotificationManager.IMPORTANCE_LOW,
        ) { setShowBadge(false) }
        val stop = PendingIntent.getService(
            this, 1, Intent(this, BridgeService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE)
        // 앱이 알림을 내릴 때(공유 중지)는 오지 않고, 사용자가 밀어서 닫을 때만 온다.
        val dismissed = PendingIntent.getService(
            this, 2, Intent(this, BridgeService::class.java).setAction(ACTION_SHOW_NOTIFICATION),
            PendingIntent.FLAG_IMMUTABLE)
        val text = when {
            phase != Phase.RUNNING -> getString(R.string.db_noti_starting)
            clients > 0 -> getString(R.string.db_noti_some).fill("n" to clients)
            else -> getString(R.string.db_noti_waiting)
        }
        return ToolNotifications.builder(this, DirectBridgeTool, CHANNEL_ID)
            .setContentTitle(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setDeleteIntent(dismissed)
            .addAction(0, getString(R.string.db_noti_stop), stop)
            .build()
    }

    override fun onDestroy() {
        if (running) stopBridge()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private const val CHANNEL_ID = "directbridge.sharing"
        private const val NOTIFICATION_ID = 1
        const val ACTION_START = "com.turink.toys.directbridge.START"
        const val ACTION_STOP = "com.turink.toys.directbridge.STOP"
        const val ACTION_RESTART = "com.turink.toys.directbridge.RESTART"
        const val ACTION_SHOW_NOTIFICATION = "com.turink.toys.directbridge.SHOW_NOTIFICATION"
        const val ACTION_LIFT = "com.turink.toys.directbridge.LIFT_LIMIT"
        const val ACTION_DISCONNECT = "com.turink.toys.directbridge.DISCONNECT"
        const val EXTRA_DEVICE = "device"
        const val EXTRA_HOLD_TIME = "holdTime"
        const val EXTRA_DATE = "date"

        fun start(context: Context) = ContextCompat.startForegroundService(
            context, Intent(context, BridgeService::class.java).setAction(ACTION_START))

        fun stop(context: Context) = context.startService(
            Intent(context, BridgeService::class.java).setAction(ACTION_STOP))

        fun restart(context: Context) = context.startService(
            Intent(context, BridgeService::class.java).setAction(ACTION_RESTART))

        fun disconnect(context: Context, device: String, time: HoldTime) = context.startService(
            Intent(context, BridgeService::class.java).setAction(ACTION_DISCONNECT)
                .putExtra(EXTRA_DEVICE, device).putExtra(EXTRA_HOLD_TIME, time.name))

        fun showNotification(context: Context) = context.startService(
            Intent(context, BridgeService::class.java).setAction(ACTION_SHOW_NOTIFICATION))
    }
}
