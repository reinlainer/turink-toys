package com.turink.toys.update

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * 릴리즈에 APK와 함께 올리는 버전 정보. 항목이 하나라도 없거나 맞지 않으면 [parse]가 거절한다.
 * @param notes 언어별 달라진 점. 앱이 지원하는 [LANGUAGES]가 모두 있어야 한다.
 */
data class UpdateInfo(
    val versionCode: Long,
    val versionName: String,
    val minSdk: Int,
    val url: String,
    val size: Long,
    val sha256: String,
    val notes: Map<String, List<String>>,
) {
    /** 앱의 기본 언어가 한국어이므로, 지원하지 않는 언어에서는 화면의 다른 글과 같이 한국어를 보인다. */
    fun notesFor(language: String): List<String> = notes[language] ?: notes.getValue(LANGUAGES.first())

    fun isUpdateFor(currentVersionCode: Long, sdk: Int): Boolean = versionCode > currentVersionCode && sdk >= minSdk

    companion object {
        val LANGUAGES = listOf("ko", "en")
        private val SHA256 = Regex("[0-9a-f]{64}")

        /** @param downloadBase APK 주소가 이 주소로 시작해야 한다. */
        fun parse(text: String, downloadBase: String): UpdateInfo {
            try {
                val json = JSONObject(text)
                val notes = json.getJSONObject("notes")
                val info = UpdateInfo(
                    versionCode = json.getLong("versionCode"),
                    versionName = json.getString("versionName"),
                    minSdk = json.getInt("minSdk"),
                    url = json.getString("url"),
                    size = json.getLong("size"),
                    sha256 = json.getString("sha256"),
                    notes = LANGUAGES.associateWith { notes.getJSONArray(it).strings() },
                )
                require(info.versionCode > 0 && info.versionName.isNotBlank() && info.size > 0) { "버전이나 크기가 잘못되었다" }
                require(info.url.startsWith(downloadBase)) { "받을 주소가 릴리즈가 아니다" }
                require(SHA256.matches(info.sha256)) { "체크섬 형식이 아니다" }
                return info
            } catch (e: JSONException) {
                throw IllegalArgumentException("버전 정보를 읽을 수 없다", e)
            }
        }

        private fun JSONArray.strings(): List<String> = List(length()) { getString(it) }
    }
}
