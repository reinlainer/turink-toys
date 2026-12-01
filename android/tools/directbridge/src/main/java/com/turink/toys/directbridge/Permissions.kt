package com.turink.toys.directbridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.wifi.WifiManager
import android.os.Build
import androidx.core.content.ContextCompat

/** 권한 안내 뒤에 한꺼번에 요청하는 권한. */
internal fun requiredPermissions(): Array<String> =
    if (Build.VERSION.SDK_INT >= 33) {
        arrayOf(Manifest.permission.NEARBY_WIFI_DEVICES, Manifest.permission.POST_NOTIFICATIONS)
    } else {
        arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
    }

/** 공유를 여는 데 꼭 필요한 권한. 알림 권한은 함께 요청하지만 없어도 공유는 된다. */
private fun sharingPermission(): String =
    if (Build.VERSION.SDK_INT >= 33) Manifest.permission.NEARBY_WIFI_DEVICES else Manifest.permission.ACCESS_FINE_LOCATION

internal fun canShare(context: Context) =
    ContextCompat.checkSelfPermission(context, sharingPermission()) == PackageManager.PERMISSION_GRANTED

internal fun wifiEnabled(context: Context) =
    context.getSystemService(WifiManager::class.java)?.isWifiEnabled == true
