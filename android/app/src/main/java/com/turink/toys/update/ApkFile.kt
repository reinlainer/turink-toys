package com.turink.toys.update

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest

/** 받은 APK의 보관과 확인. 체크섬이 맞은 파일만 정식 이름을 갖는다. */
class ApkFile(private val context: Context, private val info: UpdateInfo) {
    private val folder = folder(context)
    val file = File(folder, "${info.sha256}.apk")

    /** 이미 받아 둔 것이 있으면 다시 받지 않는다. */
    val downloaded: Boolean get() = file.length() == info.size

    /** @param onProgress 0~1. 취소는 이 안에서 예외를 던져 알린다. */
    fun download(onProgress: (Float) -> Unit) {
        folder.deleteRecursively()
        if (!folder.mkdirs()) throw IOException("받을 폴더를 만들 수 없다")
        // 받은 파일과 설치되는 앱이 함께 자리를 차지한다.
        if (folder.usableSpace < info.size * 2) throw UpdateException(InstallState.Reason.STORAGE, "남은 공간 ${folder.usableSpace}")
        val part = File(folder, "part")
        val sha256 = UpdateSource.open(info.url) { connection ->
            connection.inputStream.use { input ->
                part.outputStream().use { output -> copyExactly(input, output, info.size, onProgress) }
            }
        }
        if (sha256 != info.sha256) throw UpdateException(InstallState.Reason.DAMAGED, "체크섬이 다르다: $sha256")
        if (!part.renameTo(file)) throw IOException("받은 파일을 옮길 수 없다")
    }

    /** 이 앱의 더 높은 버전이고 서명이 같은지. 안드로이드도 설치할 때 확인하지만, 설치를 시작하기 전에 이유를 알 수 있다. */
    fun verify() {
        val packages = context.packageManager
        val apk = packages.getPackageArchiveInfo(file.path, PackageManager.GET_SIGNING_CERTIFICATES)
            ?: throw UpdateException(InstallState.Reason.DAMAGED, "APK를 읽을 수 없다")
        val current = packages.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
        if (apk.packageName != current.packageName || apk.longVersionCode != info.versionCode || apk.longVersionCode <= current.longVersionCode) {
            throw UpdateException(InstallState.Reason.DAMAGED, "다른 앱이나 버전이다: ${apk.packageName} ${apk.longVersionCode}")
        }
        val signers = apk.signers()
        if (signers.isEmpty() || signers != current.signers()) throw UpdateException(InstallState.Reason.SIGNATURE, "서명이 다르다")
    }

    private fun PackageInfo.signers(): Set<String> =
        signingInfo?.apkContentsSigners.orEmpty().map { it.toCharsString() }.toSet()

    companion object {
        private fun folder(context: Context) = File(context.cacheDir, "updates")

        fun clear(context: Context) {
            folder(context).deleteRecursively()
        }

        /** [size]바이트를 옮기고 SHA-256을 돌려준다. 양이 다르면 실패한다. */
        fun copyExactly(input: InputStream, output: OutputStream, size: Long, onProgress: (Float) -> Unit): String {
            val digest = MessageDigest.getInstance("SHA-256")
            val buffer = ByteArray(64 * 1024)
            var total = 0L
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                total += read
                if (total > size) throw UpdateException(InstallState.Reason.DAMAGED, "알려진 크기보다 크다")
                output.write(buffer, 0, read)
                digest.update(buffer, 0, read)
                onProgress(total.toFloat() / size)
            }
            if (total < size) throw IOException("끝까지 받지 못했다: $total/$size")
            return digest.digest().joinToString("") { "%02x".format(it) }
        }
    }
}
