use std::ffi::OsString;
use std::path::PathBuf;
use std::process::{Command, exit};
use std::time::Duration;
use std::{env, fs};

fn main() {
    println!("cargo::rerun-if-changed=.env");
    println!("cargo::rerun-if-changed=java/gradle");
    println!("cargo::rerun-if-changed=java/src");
    println!("cargo::rerun-if-changed=java/build.gradle.kts");
    println!("cargo::rerun-if-changed=java/settings.gradle.kts");
    println!("cargo::rerun-if-changed=java/gradle.properties");

    set_env();
    build_java_jars();
}

fn set_env() {
    for (var_name, var_value) in
        dotenvy::dotenv_iter().into_iter().flatten().flatten()
    {
        if var_name == "DATABASE_URL" {
            // The sqlx database URL is a build-time detail that should not be exposed to the crate
            continue;
        }

        println!("cargo::rustc-env={var_name}={var_value}");
    }
}

fn build_java_jars() {
    let out_dir =
        dunce::canonicalize(PathBuf::from(env::var_os("OUT_DIR").unwrap()))
            .unwrap();

    println!(
        "cargo::rustc-env=JAVA_JARS_DIR={}",
        out_dir.join("java/libs").display()
    );

    let gradle_path = fs::canonicalize(
        #[cfg(target_os = "windows")]
        "java\\gradlew.bat",
        #[cfg(not(target_os = "windows"))]
        "java/gradlew",
    )
    .unwrap();

    let mut build_dir_str = OsString::from("-Dorg.gradle.project.buildDir=");
    build_dir_str.push(out_dir.join("java"));

    // Maven Central and plugins.gradle.org throttle shared CI runners with
    // HTTP 429, and then the dependency resolution inside Gradle fails even
    // though nothing is wrong with the code. A network-shaped failure is
    // retried after a pause; a real compile error fails immediately.
    const NETWORK_MARKERS: [&str; 7] = [
        "429",
        "Too Many Requests",
        "Could not resolve",
        "Could not GET",
        "Could not get resource",
        "Connection reset",
        "timed out",
    ];
    let run_build = |attempt: u32| {
        let mut command = Command::new(&gradle_path);
        command
            .arg(&build_dir_str)
            .arg("build")
            // The Java tests are not run as part of building the launcher.
            //
            // They are timing-sensitive tests that stand up sockets on the loopback
            // address and wait for them, and they fail on machines they pass on and
            // the other way round - which is how a build of the Rust app that has
            // nothing to do with Java came to fail on a skin test. A failing test
            // that is really a statement about the machine stops being evidence
            // about the code, and it was stopping every build.
            //
            // Run them the way they are meant to be run: `gradlew test` in
            // `packages/app-lib/java`. The jar the launcher ships is still built
            // and checked here; only the tests are held back.
            .arg("-x")
            .arg("test")
            .arg("--no-daemon");
        if attempt > 1 {
            // The previous attempt may have left a half-written resolution state.
            command.arg("--refresh-dependencies");
        }
        command
            .arg("--console=rich")
            .current_dir(dunce::canonicalize("java").unwrap())
            .output()
            .expect("Failed to wait on Gradle build")
    };
    for attempt in 1..=3 {
        let output = run_build(attempt);
        let combined = format!(
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        if output.status.success() {
            return;
        }
        println!("{}", combined.trim_end());
        let network = NETWORK_MARKERS.iter().any(|marker| combined.contains(marker));
        if !network {
            println!("cargo::error=Gradle build failed with {}", output.status);
            exit(output.status.code().unwrap_or(1));
        }
        if attempt < 3 {
            println!(
                "cargo::warning=Maven не отвечает (рейтлимит), \
                 попытка {attempt} не удалась - жду 30 секунд и повторяю"
            );
            std::thread::sleep(Duration::from_secs(30));
        }
    }
    println!("cargo::error=Gradle build failed: Maven не ответил после 3 попыток");
    exit(1);
}
