package com.turink.toys.update

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** 새 버전을 받는 곳: GitHub 릴리즈. `android-latest` 릴리즈가 늘 최신 버전의 정보를 담는다. */
object UpdateSource {
    private const val REPOSITORY = "https://github.com/reinlainer/turink-toys"
    const val DOWNLOAD_BASE = "$REPOSITORY/releases/download/"
    const val INFO_URL = "${DOWNLOAD_BASE}android-latest/turink-toys-android.json"
    const val RELEASE_PAGE = "$REPOSITORY/releases/tag/android-latest"

    private const val TIMEOUT_MS = 15_000
    private const val INFO_LIMIT = 64 * 1024

    fun fetchInfo(): UpdateInfo = open(INFO_URL) { connection ->
        val bytes = connection.inputStream.use { input ->
            val buffer = ByteArray(INFO_LIMIT + 1)
            var length = 0
            while (length < buffer.size) {
                val read = input.read(buffer, length, buffer.size - length)
                if (read < 0) break
                length += read
            }
            if (length > INFO_LIMIT) throw IOException("버전 정보가 너무 크다")
            buffer.copyOf(length)
        }
        UpdateInfo.parse(bytes.decodeToString(), DOWNLOAD_BASE)
    }

    fun <T> open(url: String, block: (HttpURLConnection) -> T): T {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            connection.useCaches = false
            if (connection.responseCode != HttpURLConnection.HTTP_OK) throw IOException("응답 ${connection.responseCode}")
            return block(connection)
        } finally {
            connection.disconnect()
        }
    }
}
