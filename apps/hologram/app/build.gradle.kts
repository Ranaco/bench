import java.net.URI
import java.security.MessageDigest
import javax.inject.Inject

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

/**
 * Bench's hologram page (apps/web/hologram.html), built by Vite into the app's files: the 3D is Bench's own code,
 * drawn in a web view.
 */
abstract class BuildViewer : DefaultTask() {
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val sources: ConfigurableFileCollection

    @get:Internal
    abstract val web: DirectoryProperty

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @get:Inject
    abstract val exec: ExecOperations

    @TaskAction
    fun build() {
        val pnpm = if (System.getProperty("os.name").startsWith("Windows")) listOf("cmd", "/c", "pnpm") else listOf("pnpm")
        val out = outputDir.get().dir("viewer").asFile
        exec.exec {
            workingDir = web.get().asFile
            environment("HOLOGRAM_OUT", out.absolutePath)
            commandLine(pnpm + listOf("exec", "vite", "build", "--config", "vite.hologram.config.mjs", "--logLevel", "warn"))
        }
    }
}

/** MediaPipe's face landmarker model, fetched once and checked against its known SHA-256. */
abstract class FetchModel : DefaultTask() {
    @get:Input
    abstract val url: Property<String>

    @get:Input
    abstract val sha256: Property<String>

    @get:Input
    abstract val fileName: Property<String>

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun fetch() {
        val bytes = URI(url.get()).toURL().openStream().use { it.readBytes() }
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        check(digest == sha256.get()) { "${fileName.get()} isn't the file expected: its SHA-256 is $digest." }
        outputDir.get().file(fileName.get()).asFile.writeBytes(bytes)
    }
}

val webApp = rootProject.layout.projectDirectory.dir("../web")

val buildViewer = tasks.register<BuildViewer>("buildViewer") {
    sources.from(webApp.dir("src"), webApp.file("hologram.html"), webApp.file("vite.hologram.config.mjs"))
    web.set(webApp)
    outputDir.set(layout.buildDirectory.dir("generated/viewer"))
}

val fetchModel = tasks.register<FetchModel>("fetchModel") {
    // Version 1 of the float16 face landmarker (Apache 2.0), from Google's MediaPipe model storage.
    url.set("https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task")
    sha256.set("64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff")
    fileName.set("face_landmarker.task")
    outputDir.set(layout.buildDirectory.dir("generated/model"))
}

android {
    namespace = "com.ranaco.hologram"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.ranaco.hologram"
        minSdk = 31
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
        // MediaPipe carries native code for four kinds of processor: phones are arm64, emulators x86_64.
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
    }

    buildFeatures {
        buildConfig = true
        compose = true
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    androidResources {
        // The model is read straight from the app's files, so it mustn't be compressed.
        noCompress += "task"
    }

    lint {
        warningsAsErrors = true
        abortOnError = true
        // Newer releases are adopted deliberately; one coming out shouldn't fail the build.
        disable += setOf("AndroidGradlePluginVersion", "GradleDependency", "NewerVersionAvailable")
    }
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(buildViewer, BuildViewer::outputDir)
        variant.sources.assets?.addGeneratedSourceDirectory(fetchModel, FetchModel::outputDir)
    }
}

kotlin {
    compilerOptions {
        allWarningsAsErrors.set(true)
    }
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.foundation)
    implementation(libs.androidx.core)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.camerax.core)
    implementation(libs.camerax.camera2)
    implementation(libs.camerax.lifecycle)
    implementation(libs.mediapipe.tasks.vision)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.window)
    implementation(libs.kotlinx.coroutines.android)

    testImplementation(libs.junit)
}
