plugins {
    id("com.android.application")
}

android {
    namespace = "com.bonglag.memolove"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.bonglag.memolove"
        minSdk = 24
        targetSdk = 34
        versionCode = 5
        versionName = "1.1.3"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.core:core:1.13.1")
    implementation("androidx.webkit:webkit:1.11.0")
}

// 저장소 루트의 index.html(MEMOLOVE)을 항상 최신 상태로 assets에 복사한다.
// (워크플로에서도 같은 복사를 수행하지만, android/ 변경만으로 빌드해도 최신 index.html이 들어가도록 보강)
val copyRootIndexHtml by tasks.registering(Copy::class) {
    from(rootProject.projectDir.parentFile.resolve("index.html"))
    into(layout.projectDirectory.dir("src/main/assets"))
}

tasks.matching { it.name == "preBuild" }.configureEach {
    dependsOn(copyRootIndexHtml)
}
