import java.util.Properties

plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }

// Signatur aus keystore.properties (nicht im Git); der Schlüssel liegt in ~/Developer/_keystores.
val releaseKeys = Properties().apply {
    rootProject.file("keystore.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}

// Die Web-App (index.html, css, js, icons) aus dem Hauptordner wird bei jedem Bau unverändert mitkopiert.
val webRoot = rootProject.file("../..")
val webAssets = layout.buildDirectory.dir("webassets")
val copyWeb = tasks.register<Sync>("copyWeb") {
    from(webRoot) {
        include("index.html", "manifest.webmanifest", "css/**", "js/**", "icons/**")
    }
    into(webAssets)
}

android {
    namespace = "com.michelpicker.zeutrie"
    compileSdk = 35
    defaultConfig {
        applicationId = "com.michelpicker.zeutrie"
        minSdk = 26; targetSdk = 35
        versionCode = 1; versionName = "1.0"
    }
    sourceSets["main"].assets.srcDir(webAssets)
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    if (releaseKeys.isNotEmpty()) {
        signingConfigs.create("release") {
            storeFile = file(requireNotNull(releaseKeys.getProperty("storeFile")))
            storePassword = requireNotNull(releaseKeys.getProperty("storePassword"))
            keyAlias = requireNotNull(releaseKeys.getProperty("keyAlias"))
            keyPassword = requireNotNull(releaseKeys.getProperty("keyPassword"))
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (releaseKeys.isNotEmpty()) signingConfig = signingConfigs.getByName("release")
        }
    }
}
kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }
tasks.named("preBuild") { dependsOn(copyWeb) }

dependencies {
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.webkit:webkit:1.12.1")
}
