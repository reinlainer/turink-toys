package com.turink.toys.directbridge

import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.MacAddress
import android.net.wifi.p2p.WifiP2pConfig
import android.net.wifi.p2p.WifiP2pGroup
import android.net.wifi.p2p.WifiP2pInfo
import android.net.wifi.p2p.WifiP2pManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat

/** 이름과 비밀번호를 고정한 Wi-Fi Direct 그룹을 열고 닫는다. 폰이 그룹 소유자(핫스팟)가 된다. */
class WifiDirectGroup(
    private val context: Context,
    private val listener: Listener,
) {
    interface Listener {
        fun onGroupReady(ownerAddress: String)
        fun onClientsChanged(clients: List<GroupClient>)
        fun onGroupLost()
        fun onError(error: BridgeError)
    }

    private val manager = context.getSystemService(WifiP2pManager::class.java)
    private val handler = Handler(Looper.getMainLooper())
    private var channel: WifiP2pManager.Channel? = null
    private var receiverRegistered = false
    private var ready = false
    // 수신기를 등록하면 이전 실행에서 남은 그룹의 방송(sticky)이 바로 온다. 우리 그룹을 연 뒤에만 반영한다.
    private var created = false
    private var name = ""
    private var pass = ""

    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
            when (intent.action) {
                WifiP2pManager.WIFI_P2P_STATE_CHANGED_ACTION -> {
                    val state = intent.getIntExtra(WifiP2pManager.EXTRA_WIFI_STATE, -1)
                    if (state == WifiP2pManager.WIFI_P2P_STATE_DISABLED) {
                        ready = false
                        listener.onError(BridgeError.WIFI_OFF)
                    }
                }
                WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION -> {
                    val info = IntentCompat.getParcelableExtra(
                        intent, WifiP2pManager.EXTRA_WIFI_P2P_INFO, WifiP2pInfo::class.java)
                    val group = IntentCompat.getParcelableExtra(
                        intent, WifiP2pManager.EXTRA_WIFI_P2P_GROUP, WifiP2pGroup::class.java)
                    onConnectionChanged(info, group)
                }
            }
        }
    }

    fun start(networkName: String, passphrase: String) {
        name = networkName
        pass = passphrase
        created = false
        if (manager == null) {
            listener.onError(BridgeError.UNSUPPORTED)
            return
        }
        // 일부러 닫은 이전 채널의 끊김 알림은 무시하고, 지금 쓰는 채널이 끊긴 경우만 오류로 본다.
        lateinit var ch: WifiP2pManager.Channel
        ch = manager.initialize(context, Looper.getMainLooper()) {
            if (channel === ch) {
                ready = false
                listener.onError(BridgeError.LOST)
            }
        }
        channel = ch
        if (!receiverRegistered) {
            val filter = IntentFilter().apply {
                addAction(WifiP2pManager.WIFI_P2P_STATE_CHANGED_ACTION)
                addAction(WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION)
            }
            ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
            receiverRegistered = true
        }
        // 이전에 남은 그룹이 있으면 지우고 새 설정으로 연다.
        manager.removeGroup(ch, object : WifiP2pManager.ActionListener {
            override fun onSuccess() {
                handler.postDelayed({ create(0) }, 500)
            }
            override fun onFailure(reason: Int) {
                create(0)
            }
        })
    }

    @SuppressLint("MissingPermission") // 권한은 화면에서 켜기 전에 확인한다.
    private fun create(attempt: Int) {
        val ch = channel ?: return
        val config = WifiP2pConfig.Builder()
            .setNetworkName(name)
            .setPassphrase(pass)
            .setGroupOperatingBand(WifiP2pConfig.GROUP_OWNER_BAND_AUTO)
            .enablePersistentMode(false)
            .build()
        try {
            manager!!.createGroup(ch, config, object : WifiP2pManager.ActionListener {
                override fun onSuccess() {
                    // 그룹이 실제로 열리면 연결 변경 방송으로 알려 온다.
                    created = true
                }

                override fun onFailure(reason: Int) {
                    if (reason == WifiP2pManager.BUSY && attempt < 3) {
                        handler.postDelayed({ create(attempt + 1) }, 1000L * (attempt + 1))
                    } else {
                        listener.onError(reasonError(reason))
                    }
                }
            })
        } catch (e: SecurityException) {
            listener.onError(BridgeError.PERMISSION)
        }
    }

    private fun onConnectionChanged(info: WifiP2pInfo?, group: WifiP2pGroup?) {
        if (!created) return
        if (info?.groupFormed == true && info.isGroupOwner) {
            val address = info.groupOwnerAddress?.hostAddress ?: BridgeConfig.DEFAULT_OWNER_ADDRESS
            if (!ready) {
                ready = true
                listener.onGroupReady(address)
            }
            listener.onClientsChanged(clientsOf(group))
        } else if (ready) {
            ready = false
            listener.onGroupLost()
        }
    }

    /** 그룹 정보를 다시 읽어 기기 목록을 알린다. 기기가 연결된 뒤에 받은 IP를 얻으려고 쓴다. */
    @SuppressLint("MissingPermission")
    fun refresh() {
        val ch = channel ?: return
        if (!ready) return
        try {
            manager?.requestGroupInfo(ch) { group ->
                if (ready && channel === ch && group != null && group.isGroupOwner) listener.onClientsChanged(clientsOf(group))
            }
        } catch (e: SecurityException) {
        }
    }

    /**
     * 기기를 그룹에서 내보낸다. 시스템은 일반 Wi-Fi로 붙은 기기(Mac, iPad)를 내보내지 않고도 성공으로 답할 수 있으므로,
     * 결과를 믿지 않고 인터넷은 프록시에서 따로 끊는다.
     */
    fun remove(address: String) {
        val ch = channel ?: return
        if (!ready || Build.VERSION.SDK_INT < 33 || manager?.isGroupClientRemovalSupported != true) return
        manager.removeClient(ch, MacAddress.fromString(address), null)
    }

    private fun clientsOf(group: WifiP2pGroup?): List<GroupClient> =
        group?.clientList.orEmpty().map { d ->
            GroupClient(
                address = d.deviceAddress,
                name = d.deviceName,
                // 그룹이 기기별 IP를 알려 주는 것은 Android 15부터다.
                ip = if (Build.VERSION.SDK_INT >= 35) d.ipAddress?.hostAddress else null,
                kind = Devices.kindOfWps(d.primaryDeviceType),
            )
        }

    fun stop() {
        handler.removeCallbacksAndMessages(null)
        if (receiverRegistered) {
            try { context.unregisterReceiver(receiver) } catch (e: IllegalArgumentException) { }
            receiverRegistered = false
        }
        val ch = channel
        channel = null
        created = false
        if (ch != null) {
            manager?.removeGroup(ch, null)
            ch.close()
        }
        ready = false
    }

    private fun reasonError(reason: Int) = when (reason) {
        WifiP2pManager.P2P_UNSUPPORTED -> BridgeError.UNSUPPORTED
        WifiP2pManager.BUSY -> BridgeError.BUSY
        else -> BridgeError.FAILED
    }
}
