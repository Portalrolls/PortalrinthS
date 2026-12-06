pluginManagement {
    // Aliyun first: Maven Central and the Gradle Plugin Portal answer 429 to
    // GitHub runners (and to Russian networks) often enough to break whole
    // builds; the mirror carries the very same artifacts and is tried first.
    repositories {
        maven("https://maven.aliyun.com/repository/gradle-plugin")
        maven("https://maven.aliyun.com/repository/public")
        gradlePluginPortal()
        mavenCentral()
    }
}

plugins {
    // Apply the foojay-resolver plugin to allow automatic download of JDKs
    id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"
}

rootProject.name = "theseus"
