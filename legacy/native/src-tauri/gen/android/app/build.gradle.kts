/*
 * Hand-edited, and `tauri android init` overwrites it: the signing config, its v1 and v2 pair, the verifier's repository and its
 * dependency are this repository's. native-packaging.md has the recipe that survives an `init`; `nativecheck` asserts each.
 */
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

android {
    compileSdk = 36
    namespace = "com.reemoat.app"
    defaultConfig {
        applicationId = "com.reemoat.app"
        minSdk = 24
        targetSdk = 36
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    /* From the environment alone: no keystore, path or password is in this repository, and `ci-release.sh` refuses without all four. */
    signingConfigs {
        create("release") {
            val store = System.getenv("ANDROID_KEYSTORE_PATH")
            if (store != null) {
                storeFile = file(store)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
                /*
                 * AGP signs v2 alone at this `minSdk`, and a OnePlus installer refused such an APK (docs/NATIVE.md). v3 stays off: a current phone
                 * would check it in place of v2. `ci-release.sh` refuses an APK that does not verify under both.
                 */
                enableV1Signing = true
                enableV2Signing = true
            }
        }
    }
    buildTypes {
        getByName("debug") {
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
            packaging {                jniLibs.keepDebugSymbols.add("*/arm64-v8a/*.so")
                jniLibs.keepDebugSymbols.add("*/armeabi-v7a/*.so")
                jniLibs.keepDebugSymbols.add("*/x86/*.so")
                jniLibs.keepDebugSymbols.add("*/x86_64/*.so")
            }
        }
        getByName("release") {
            /* Conditional, or `tauri android build` fails on every machine without the four variables. */
            if (System.getenv("ANDROID_KEYSTORE_PATH") != null) {
                signingConfig = signingConfigs.getByName("release")
            }
            isMinifyEnabled = true
            proguardFiles(
                *fileTree(".") { include("**/*.pro") }
                    .plus(getDefaultProguardFile("proguard-android-optimize.txt"))
                    .toList().toTypedArray()
            )
        }
    }
    kotlinOptions {
        jvmTarget = "1.8"
    }
    buildFeatures {
        buildConfig = true
    }
}

rust {
    rootDirRel = "../../../"
}

/*
 * The Kotlin half of `rustls-platform-verifier`, from the crate's own directory, which cargo names: without it every TLS connection
 * fails at run time. Both `exclusiveContent` and the pin, since either alone lets Maven Central answer for the group (Q4.136).
 */
@Suppress("UnstableApiUsage")
val rustlsAndroid: Map<*, *> =
    providers.exec {
        workingDir = File(rootDir, "../../")
        commandLine(
            "cargo", "metadata", "--format-version", "1",
            "--filter-platform", "aarch64-linux-android",
        )
    }.standardOutput.asText.get()
        .let { groovy.json.JsonSlurper().parseText(it) as Map<*, *> }
        .let { it["packages"] as List<*> }
        .map { it as Map<*, *> }
        .first { it["name"] == "rustls-platform-verifier-android" }

val rustlsMaven: String = File(File(rustlsAndroid["manifest_path"] as String).parentFile, "maven").path
val rustlsVersion: String = rustlsAndroid["version"] as String

repositories {
    exclusiveContent {
        forRepository {
            maven {
                url = uri(rustlsMaven)
                metadataSources.artifact()
            }
        }
        filter { includeGroup("rustls") }
    }
}

dependencies {
    implementation("rustls:rustls-platform-verifier:$rustlsVersion")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = "tauri.build.gradle.kts")