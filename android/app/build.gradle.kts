import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

// 출시용 서명 정보는 저장소 밖의 keystore.properties(storeFile, storePassword, keyAlias, keyPassword)에 둔다.
// 그 파일의 경로는 환경변수 TURINK_TOYS_SIGNING_PROPERTIES나 android/local.properties의
// turinkToys.signingProperties로 받는다. 둘 다 없으면 release는 서명 없이 빌드된다.
val releaseSigning: Properties? = run {
    val localProperties = Properties().apply {
        val file = rootProject.file("local.properties")
        if (file.isFile) file.reader(Charsets.UTF_8).use { load(it) }
    }
    val path = System.getenv("TURINK_TOYS_SIGNING_PROPERTIES")?.takeIf { it.isNotBlank() }
        ?: localProperties.getProperty("turinkToys.signingProperties")?.takeIf { it.isNotBlank() }
        ?: return@run null
    val file = File(path)
    if (!file.isFile) throw GradleException("서명 설정 파일이 없습니다: $path")
    val properties = Properties().apply { file.reader(Charsets.UTF_8).use { load(it) } }
    val missing = listOf("storeFile", "storePassword", "keyAlias", "keyPassword")
        .filter { properties.getProperty(it).isNullOrBlank() }
    if (missing.isNotEmpty()) throw GradleException("서명 설정 파일 $path 에 값이 없습니다: ${missing.joinToString()}")
    val storeFile = File(properties.getProperty("storeFile")).let { if (it.isAbsolute) it else File(file.parentFile, it.path) }
    if (!storeFile.isFile) throw GradleException("키 저장소 파일이 없습니다: $storeFile")
    properties.setProperty("storeFile", storeFile.absolutePath)
    properties
}

android {
    namespace = "com.turink.toys"
    compileSdk {
        version = release(37) {
            minorApiLevel = 2
        }
    }

    defaultConfig {
        applicationId = "com.turink.toys"
        minSdk = 29
        targetSdk = 36
        // 안드로이드 앱은 맥 앱과 따로 버전을 매기고 android-v* 태그로 표시한다.
        versionCode = 3
        versionName = "0.3.0"
    }

    signingConfigs {
        if (releaseSigning != null) {
            create("release") {
                storeFile = file(releaseSigning.getProperty("storeFile"))
                storePassword = releaseSigning.getProperty("storePassword")
                keyAlias = releaseSigning.getProperty("keyAlias")
                keyPassword = releaseSigning.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (releaseSigning != null) {
                signingConfig = signingConfigs.getByName("release")
            } else {
                logger.warn("turink-toys: 서명 설정이 없어 release APK를 서명 없이 빌드합니다.")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
    }

    androidResources {
        generateLocaleConfig = true
    }
}

dependencies {
    implementation(project(":core"))
    implementation(project(":tools:directbridge"))
    implementation(project(":tools:neuroreson"))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    testImplementation(libs.junit)
    // 단위 시험의 android.jar에는 org.json이 빈 껍데기로만 있다.
    testImplementation(libs.json)
}
