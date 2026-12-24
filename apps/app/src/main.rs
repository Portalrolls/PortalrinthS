#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]
#![recursion_limit = "256"]

use anyhow::Context;
use native_dialog::{DialogBuilder, MessageLevel};
use std::env;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Listener, Manager};
use tauri_plugin_fs::FsExt;
use theseus::prelude::*;

mod api;

/// How long the exit path may spend landing a debounced skin change before it
/// gives up. `app.run`'s callback runs on the window event-loop thread, so this
/// is the longest the window can stop responding on the way out.
const EXIT_SKIN_FLUSH_TIMEOUT: std::time::Duration =
    std::time::Duration::from_secs(5);

/// The whole window of time the exit path may spend stopping hosted servers.
/// Each live server gets `EXIT_HOSTED_SERVER_GRACE` to leave on its own
/// ("stop" command) before being killed; the outer bound keeps a slow disk or
/// a wedged child from hanging the quit.
const EXIT_HOSTED_SHUTDOWN_TIMEOUT: std::time::Duration =
    std::time::Duration::from_secs(10);
const EXIT_HOSTED_SERVER_GRACE: std::time::Duration = std::time::Duration::from_secs(6);

/// Routes panics into the session log before the process goes away.
///
/// Release builds are `panic = "abort"`, so a panic on any thread — including a
/// background task nobody is awaiting — takes the whole app down immediately.
/// The default hook prints to stderr, and the Windows release binary is built
/// with `windows_subsystem = "windows"`, so it has no stderr to print to. The
/// result is an app that vanishes leaving nothing in the log but whatever line
/// happened to be written just before, which says nothing about the cause.
///
/// The log layer writes straight to the file with no buffering in front of it,
/// so a line emitted here reaches disk before `abort`.
fn install_panic_logger() {
    let previous_hook = std::panic::take_hook();

    std::panic::set_hook(Box::new(move |info| {
        let location = info.location().map_or_else(
            || "an unknown location".to_string(),
            |location| location.to_string(),
        );

        // `&str` for `panic!("literal")`, `String` for a formatted message.
        let payload = info.payload();
        let message = payload
            .downcast_ref::<&str>()
            .copied()
            .or_else(|| payload.downcast_ref::<String>().map(String::as_str))
            .unwrap_or("<non-string panic payload>");

        // `strip = true` leaves release backtraces symbol-less, and this only
        // captures at all when RUST_BACKTRACE is set, but the panic message and
        // its file:line come from the binary either way.
        tracing::error!(
            "Panicked at {location}: {message}\n{}",
            std::backtrace::Backtrace::capture()
        );

        previous_hook(info);
    }));
}

#[cfg(target_os = "macos")]
mod macos;

#[cfg(feature = "updater")]
mod updater_impl;
#[cfg(not(feature = "updater"))]
mod updater_impl_noop;

// Should be called in launcher initialization
#[tracing::instrument(skip_all)]
#[tauri::command]
async fn initialize_state(
    app: tauri::AppHandle,
    events: tauri::ipc::Channel<tauri::ipc::InvokeResponseBody>,
) -> api::Result<()> {
    tracing::info!("Initializing app event state...");
    theseus::EventState::init(app.clone(), events).await?;

    tracing::info!("Initializing app state...");
    State::init(app.config().identifier.clone()).await?;

    let state = State::get().await?;
    app.asset_protocol_scope()
        .allow_directory(state.directories.caches_dir(), true)?;
    app.asset_protocol_scope()
        .allow_directory(state.directories.caches_dir().join("icons"), true)?;
    app.asset_protocol_scope()
        .allow_directory(state.directories.icon_dir(), true)?;
    app.fs_scope()
        .allow_directory(state.directories.instances_dir(), true)?;

    Ok(())
}

// Should be call once Vue has mounted the app
#[tracing::instrument(skip_all)]
#[tauri::command]
fn show_window(app: tauri::AppHandle, background: Option<[u8; 3]>) {
    // Painted in the theme's own background first, so the frame before the
    // page's first paint is not WebView2's default black on a light theme.
    if let (Some([r, g, b]), Some(webview)) =
        (background, app.get_webview_window("main"))
        && let Err(error) = webview
            .set_background_color(Some(tauri::window::Color(r, g, b, 255)))
    {
        tracing::warn!("Cannot set the window background: {error}");
    }

    // The frontend fires this from `onMounted` while its `initialize_state`
    // call is still in flight, so the two race. Panicking here aborts the whole
    // process (release builds are `panic = "abort"`) partway through init, and
    // the resulting log just stops mid-startup with no reason recorded — so
    // every failure below is reported rather than thrown.
    let Some(win) = app.get_window("main") else {
        tracing::error!(
            "Cannot display application window: there is no window labelled `main`"
        );
        return;
    };

    if let Err(error) = win.show() {
        tracing::error!("Cannot display application window: {error}");

        if let Err(dialog_error) = DialogBuilder::message()
            .set_level(MessageLevel::Error)
            .set_title("Initialization error")
            .set_text(format!(
                "Cannot display application window due to an error:\n{error}"
            ))
            .alert()
            .show()
        {
            tracing::error!(
                "Failed to show the initialization error dialog: {dialog_error}"
            );
        }

        // The window is what the app is, so there is nothing left to do — but
        // leave through the normal exit path instead of aborting.
        app.exit(1);
    } else {
        let _ = win.set_focus();
    }
}

/// Calls and voice notes ask WebView2 for the microphone, and its own prompt
/// names the page origin (`tauri.localhost`). The launcher is the only thing
/// running in this window, so the request is answered here instead.
#[cfg(windows)]
fn allow_microphone(window: &tauri::WebviewWindow) {
    let result = window.with_webview(|webview| {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY,
            COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
            COREWEBVIEW2_PERMISSION_STATE_ALLOW,
        };
        use webview2_com::PermissionRequestedEventHandler;

        let Ok(core) = (unsafe { webview.controller().CoreWebView2() }) else {
            return;
        };
        let handler =
            PermissionRequestedEventHandler::create(Box::new(|_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                unsafe { args.PermissionKind(&mut kind)? };
                if kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE
                    || kind == COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY
                {
                    unsafe {
                        args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?
                    };
                }
                Ok(())
            }));
        let mut token = 0i64;
        if let Err(error) =
            unsafe { core.add_PermissionRequested(&handler, &mut token) }
        {
            tracing::warn!(
                ?error,
                "Failed to hook WebView2 permission requests"
            );
        }
    });
    if let Err(e) = result {
        tracing::warn!("Failed to reach the main webview: {e}");
    }
}

#[tauri::command]
fn is_dev() -> bool {
    cfg!(debug_assertions)
}

#[tauri::command]
fn are_updates_enabled() -> bool {
    cfg!(feature = "updater")
        && env::var("MODRINTH_EXTERNAL_UPDATE_PROVIDER").is_err()
}

#[cfg(feature = "updater")]
pub use updater_impl::*;

#[cfg(not(feature = "updater"))]
pub use updater_impl_noop::*;

/// Opens a plain web window - the built-in DuckDuckGo search and friends.
/// Built on the Rust side, the way the sign-in window is: the JS
/// `WebviewWindow` constructor was showing players a window that shut
/// itself the moment it appeared. A repeated call with the same label
/// just brings the existing window forward instead of failing.
#[tauri::command]
async fn open_web_window(
    app: tauri::AppHandle,
    label: String,
    url: String,
    title: String,
) -> api::Result<()> {
    let parsed: tauri::Url = url
        .parse()
        .map_err(|error| anyhow::anyhow!("bad web window url {url}: {error}"))?;

    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.unminimize();
        let _ = existing.set_focus();
        return Ok(());
    }

    tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::External(parsed))
        .title(title)
        .inner_size(1100.0, 760.0)
        .min_inner_size(500.0, 400.0)
        .center()
        .additional_browser_args(api::WEBVIEW_BROWSER_ARGS)
        .build()
        .context("failed to open web window")?;
    Ok(())
}

/// Windows dresses undecorated windows in an invisible resize frame, and
/// entering or leaving fullscreen makes that frame come back - it shows up
/// as black bars around the webview. This is the same SWP_FRAMECHANGED
/// refresh the `window-frame` plugin does at startup, on demand.
#[tauri::command]
fn refresh_window_frame(window: tauri::WebviewWindow) -> api::Result<()> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
            SWP_NOZORDER,
        };

        let hwnd = window.hwnd().context("no window handle")?;
        unsafe {
            SetWindowPos(
                hwnd,
                None,
                0,
                0,
                0,
                0,
                SWP_FRAMECHANGED
                    | SWP_NOACTIVATE
                    | SWP_NOMOVE
                    | SWP_NOSIZE
                    | SWP_NOZORDER,
            )
        }
        .map_err(|error| anyhow::anyhow!("failed to refresh window frame: {error}"))?;
    }
    #[cfg(not(target_os = "windows"))]
    let _ = window;
    Ok(())
}

// Toggles decorations
#[tauri::command]
async fn toggle_decorations(b: bool, window: tauri::Window) -> api::Result<()> {
    window
        .set_decorations(b)
        .context("failed to toggle decorations")?;
    Ok(())
}

#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    app.restart();
}

#[derive(Default)]
struct RestartAfterPendingUpdate(AtomicBool);

#[tauri::command]
async fn set_restart_after_pending_update(
    should_restart: bool,
    restart: tauri::State<'_, RestartAfterPendingUpdate>,
) -> api::Result<()> {
    restart.0.store(should_restart, Ordering::Relaxed);
    Ok(())
}

// if Tauri app is called with arguments, then those arguments will be treated as commands
// ie: deep links or filepaths for .mrpacks
/// Which build of this version this is, baked in at compile time.
///
/// It comes from the build number VERSION carries after a `+`, as semver build
/// metadata: zero for a version as it first went out, and one more for every
/// rebuild published under that same number.
#[cfg(feature = "updater")]
fn portalrinth_patch() -> u32 {
    env!("PORTALRINTH_PATCH").trim().parse().unwrap_or(0)
}

/// The same number, as the updater manifest gives it.
///
/// It rides in the manifest's notes, which the app itself never shows — the
/// changelog it displays is the one it shipped with. Anything else, including
/// a manifest from before this existed, counts as the version's first build.
#[cfg(feature = "updater")]
fn manifest_patch(notes: Option<&str>) -> u32 {
    const MARKER: &str = "portalrinth-patch:";

    notes
        .and_then(|notes| notes.split(MARKER).nth(1))
        .map(|rest| rest.trim_start())
        .and_then(|rest| {
            let digits: String =
                rest.chars().take_while(char::is_ascii_digit).collect();
            digits.parse().ok()
        })
        .unwrap_or(0)
}

/// Stack each async worker gets, in place of Rust's 2 MiB default for a thread
/// it spawns itself.
///
/// Tauri builds its own tokio runtime with `Runtime::new()`, which leaves the
/// worker threads on that default. The install path polls several large
/// futures together — `download_minecraft` joins the client, the log config,
/// the assets and the libraries in one `try_join!` — and an unoptimised build
/// lays every nested future out inline, so a big enough version runs that off
/// the end of the stack: a `cargo tauri dev` run dies with
/// STATUS_STACK_OVERFLOW on `tokio-rt-worker` where a release build survives.
///
/// The `/STACK` link flag in `.cargo/config.toml` does not cover this. That
/// sets the PE header's default, which Windows applies only to threads created
/// without a size of their own, and Rust always passes one explicitly — so it
/// raises the main thread and nothing else.
const ASYNC_WORKER_STACK_SIZE: usize = 16 * 1024 * 1024;

/// Hands Tauri a runtime whose workers have room to poll the install futures.
///
/// Must run before anything touches `tauri::async_runtime`, which builds the
/// default runtime on first use and then refuses to be replaced.
fn install_async_runtime() {
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .thread_stack_size(ASYNC_WORKER_STACK_SIZE)
        .build()
        .expect("the app's async runtime should be buildable");

    // Tauri keeps the handle and not the runtime, so this one has to outlive
    // the call. It lives as long as the process either way.
    let runtime: &'static tokio::runtime::Runtime =
        Box::leak(Box::new(runtime));
    tauri::async_runtime::set(runtime.handle().clone());
}

fn main() {
    theseus::install_crypto_provider();
    install_async_runtime();

    #[cfg(feature = "export-app-events")]
    theseus::export_app_event_bindings(
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../app-frontend/src/generated/app-events"),
    )
    .expect("failed to export app event TypeScript bindings");

    /*
        tracing is set basd on the environment variable RUST_LOG=xxx, depending on the amount of logs to show
            ERROR > WARN > INFO > DEBUG > TRACE
        eg. RUST_LOG=info will show info, warn, and error logs
            RUST_LOG="theseus=trace" will show *all* messages but from theseus only (and not dependencies using similar crates)
            RUST_LOG="theseus=trace" will show *all* messages but from theseus only (and not dependencies using similar crates)

        Error messages returned to Tauri will display as traced error logs if they return an error.
        This will also include an attached span trace if the error is from a tracing error, and the level is set to info, debug, or trace

        on unix:
            RUST_LOG="theseus=trace" {run command}

    */

    let tauri_context = tauri::generate_context!();

    let _log_guard = theseus::start_logger(&tauri_context.config().identifier);

    // Directly after the logger, so the hook has somewhere to write.
    install_panic_logger();

    tracing::info!("Initialized tracing subscriber. Loading Modrinth App!");

    let mut builder = tauri::Builder::default();

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .menu(macos::menu::create)
            .on_menu_event(macos::menu::handle_event);
    }

    #[cfg(feature = "updater")]
    {
        use tauri_plugin_http::reqwest::header::{HeaderValue, USER_AGENT};
        use theseus::launcher_user_agent;
        builder = builder.plugin(
            tauri_plugin_updater::Builder::new()
                .header(
                    USER_AGENT,
                    HeaderValue::from_str(&launcher_user_agent()).unwrap(),
                )
                .unwrap()
                .default_version_comparator(|current, release| {
                    if release.version != current {
                        return release.version > current;
                    }

                    // The same version, rebuilt: a micropatch. Which of the two
                    // is newer is the number the release carries, not its date
                    // — a manifest is written minutes after the binaries it
                    // describes, and a build must never offer itself an update.
                    manifest_patch(release.notes.as_deref()) > portalrinth_patch()
                })
                .build(),
        );
    }

    builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(payload) = args.get(1) {
                tracing::info!("Handling command-line deep link");
                let payload = payload.clone();
                tauri::async_runtime::spawn(api::utils::handle_command(
                    payload,
                ));
            }

            if let Some(win) = app.get_window("main") {
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init());

    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{
            SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
            SWP_NOZORDER, SetWindowPos,
        };

        // Refresh the hidden window's frame before window-state measures its client area.
        builder = builder.plugin(
            tauri::plugin::Builder::<_, ()>::new("window-frame")
                .on_window_ready(|window| {
                    if window.label() != "main" {
                        return;
                    }

                    let hwnd = match window.hwnd() {
                        Ok(hwnd) => hwnd,
                        Err(e) => {
                            tracing::warn!("Failed to get window handle: {e}");
                            return;
                        }
                    };

                    if let Err(e) = unsafe {
                        SetWindowPos(
                            hwnd,
                            None,
                            0,
                            0,
                            0,
                            0,
                            SWP_FRAMECHANGED
                                | SWP_NOACTIVATE
                                | SWP_NOMOVE
                                | SWP_NOSIZE
                                | SWP_NOZORDER,
                        )
                    } {
                        tracing::warn!("Failed to refresh window frame: {e}");
                    }
                })
                .build(),
        );
    }

    let window_state_flags = tauri_plugin_window_state::StateFlags::POSITION
        | tauri_plugin_window_state::StateFlags::SIZE
        | tauri_plugin_window_state::StateFlags::MAXIMIZED;
    #[cfg(target_os = "windows")]
    let window_state_flags =
        window_state_flags | tauri_plugin_window_state::StateFlags::DECORATIONS;

    builder = builder
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_filename("app-window-state.json")
                .with_denylist(&["signin"])
                // Restoring VISIBLE would override the hidden startup window.
                .with_state_flags(window_state_flags)
                .build(),
        )
        .setup(|app| {
            tracing::info!("[boot] setup hook enter");
            // Claim the configured URL schemes on every launch. The installer
            // registers them once, which leaves two gaps: an existing install
            // never picks up a scheme added in a later version, and `modrinth://`
            // is shared with Modrinth App, where whoever registered last wins.
            // Doing it here means launching Portalrinth is enough to take the
            // schemes back. macOS registers them from the bundle's Info.plist
            // and rejects this call, so it is skipped there.
            #[cfg(not(target_os = "macos"))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;

                if let Err(e) = app.deep_link().register_all() {
                    tracing::warn!("Failed to register deep link schemes: {e}");
                }
            }

            #[cfg(target_os = "macos")]
            {
                let payload = macos::deep_link::get_or_init_payload(app);

                let mtx_copy = payload.payload;
                app.listen("deep-link://new-url", move |url| {
                    let mtx_copy_copy = mtx_copy.clone();
                    let request = url.payload().to_owned();

                    let actual_request =
                        serde_json::from_str::<Vec<String>>(&request)
                            .ok()
                            .map(|mut x| x.remove(0))
                            .unwrap_or(request);

                    tauri::async_runtime::spawn(async move {
                        tracing::info!("Handling macOS deep link");

                        let mut payload = mtx_copy_copy.lock().await;
                        if payload.is_none() {
                            *payload = Some(actual_request.clone());
                        }

                        let _ =
                            api::utils::handle_command(actual_request).await;
                    });
                });
            };

            #[cfg(not(target_os = "macos"))]
            app.listen("deep-link://new-url", |url| {
                let payload = url.payload().to_owned();
                tracing::info!("Handling deep link");
                tauri::async_runtime::spawn(api::utils::handle_command(
                    payload,
                ));
            });

            #[cfg(not(target_os = "linux"))]
            if let Some(window) = app.get_window("main")
                && let Err(e) = window.set_shadow(true)
            {
                tracing::warn!("Failed to set window shadow: {e}");
            }

            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                allow_microphone(&window);
            }

            tracing::info!("[boot] setup hook done");
            Ok(())
        });

    // Record whether the main WebView actually starts and finishes navigation.
    builder = builder.on_page_load(|webview, payload| {
        if webview.label() == "main" {
            tracing::info!(
                target: "portalrinth::startup",
                "Main WebView page load {:?}: {}",
                payload.event(),
                payload.url()
            );
        }
    });

    builder = builder
        .plugin(api::auth::init())
        .plugin(api::ely_auth::init())
        .plugin(api::mr_auth::init())
        .plugin(api::onboarding_checklist::init())
        .plugin(api::import::init())
        .plugin(api::install::init())
        .plugin(api::instance::init())
        .plugin(api::logs::init())
        .plugin(api::portalrinth_background::init())
        .plugin(api::noctrinth_plugins::init())
        .plugin(api::noctrinth_local_server::init())
        .plugin(api::yggdrasil_auth::init())
        .plugin(api::portalrinth_music::init())
        .plugin(api::portalrinth_clipboard::init())
        .plugin(api::portalrinth_crash::init())
        .plugin(api::portalrinth_curseforge::init())
        .plugin(api::portalrinth_lan::init())
        .plugin(api::portalrinth_hosting::init())
        .plugin(api::portalrinth_bedrock::init())
        .plugin(api::portalrinth_fonts::init())
        .plugin(api::portalrinth_offline_auth::init())
        .plugin(api::portalrinth_archive::init())
        .plugin(api::portalrinth_gradle::init())
        .plugin(api::portalrinth_bridge::init())
        .plugin(api::portalrinth_net::init())
        .plugin(api::portalrinth_recovery::init())
        .plugin(api::jre::init())
        .plugin(api::metadata::init())
        .plugin(api::minecraft_skins::init())
        .plugin(api::process::init())
        .plugin(api::reports::init())
        .plugin(api::settings::init())
        .plugin(api::shortcuts::init())
        .plugin(api::tags::init())
        .plugin(api::users::init())
        .plugin(api::utils::init())
        .plugin(api::window_icon::init())
        .plugin(api::cache::init())
        .plugin(api::files::init())
        .plugin(api::ads::init())
        .plugin(api::friends::init())
        .plugin(api::worlds::init())
        .manage(PendingUpdateData::default())
        .manage(RestartAfterPendingUpdate::default())
        .invoke_handler(tauri::generate_handler![
            initialize_state,
            is_dev,
            are_updates_enabled,
            get_update_size,
            enqueue_update_for_installation,
            remove_enqueued_update,
            set_restart_after_pending_update,
            toggle_decorations,
            open_web_window,
            refresh_window_frame,
            show_window,
            restart_app,
        ]);

    tracing::info!("Initializing app...");

    let app = builder.build(tauri_context);
    tracing::info!("[boot] builder.build() returned");

    match app {
        Ok(app) => {
            app.run(|app, event| {
                if matches!(&event, tauri::RunEvent::Ready) {
                    tracing::info!(target: "portalrinth::startup", "RunEvent::Ready; scheduling 10-second main-thread heartbeat");
                    let ready_app = app.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_secs(10));
                        tracing::info!(target: "portalrinth::startup", "10-second heartbeat: dispatching to Tauri main thread");
                        let main_thread_app = ready_app.clone();
                        if let Err(error) = ready_app.run_on_main_thread(move || {
                            tracing::info!(target: "portalrinth::startup", "10-second heartbeat reached Tauri main thread");
                            let Some(window) = main_thread_app.get_webview_window("main") else {
                                tracing::error!(target: "portalrinth::startup", "Heartbeat: main WebView window not found");
                                return;
                            };

                            match window.is_visible() {
                                Ok(visible) => tracing::info!(target: "portalrinth::startup", "Heartbeat: main window is_visible={visible}"),
                                Err(error) => tracing::error!(target: "portalrinth::startup", "Heartbeat: is_visible failed: {error}"),
                            }

                            match window.show() {
                                Ok(()) => tracing::info!(target: "portalrinth::startup", "Heartbeat: window.show() succeeded"),
                                Err(error) => tracing::error!(target: "portalrinth::startup", "Heartbeat: window.show() failed: {error}"),
                            }
                        }) {
                            tracing::error!(target: "portalrinth::startup", "Heartbeat: run_on_main_thread failed: {error}");
                        }
                    });
                }
                if matches!(&event, tauri::RunEvent::ExitRequested { .. }) {
                    tracing::info!("[boot] RunEvent::ExitRequested");
                }
                if matches!(&event, tauri::RunEvent::Exit) {
                    tracing::info!("[boot] RunEvent::Exit");
                }
                #[cfg(not(any(feature = "updater", target_os = "macos")))]
                let _ = app;

                // Blocking here blocks the window event loop, so the flush is
                // given a deadline: an unreachable skin server used to be able
                // to park this thread for the rest of the process's life, which
                // Windows shows as a window that never repaints or closes.
                if matches!(
                    &event,
                    tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
                ) {
                    tauri::async_runtime::block_on(
                        api::noctrinth_plugins::stop_all_plugin_hosts(),
                    );
                }

                if matches!(&event, tauri::RunEvent::ExitRequested { .. }) {
                    tauri::async_runtime::block_on(
                        api::noctrinth_local_server::shutdown(),
                    );
                }

                if matches!(&event, tauri::RunEvent::ExitRequested { .. }) {
                    // The timeout is built inside the block rather than passed
                    // into it: a Tokio timer can only be created from within a
                    // runtime, and this event arrives on the window event loop,
                    // which is not one. Built outside, closing the app panicked
                    // with "there is no reactor running".
                    match tauri::async_runtime::block_on(async {
                        tokio::time::timeout(
                            EXIT_SKIN_FLUSH_TIMEOUT,
                            theseus::minecraft_skins::flush_pending_skin_change(),
                        )
                        .await
                    }) {
                        Ok(Ok(())) => {}
                        Ok(Err(error)) => tracing::warn!(
                            "Failed to flush pending Minecraft skin change before exit: {error}"
                        ),
                        Err(_) => tracing::warn!(
                            "Timed out after {EXIT_SKIN_FLUSH_TIMEOUT:?} flushing the pending Minecraft skin change before exit"
                        ),
                    }

                    // A quit must not leave a Java server behind in the task
                    // manager: the window going away never stopped the actual
                    // process, so the world (and its files) stayed alive after
                    // the launcher was gone. Live servers are asked to stop and
                    // are killed if they ignore the ask — unless the player
                    // turned the setting off to keep them running in the
                    // background. Bounded the same way as the skin flush:
                    // blocking here blocks the window event loop.
                    match tauri::async_runtime::block_on(async {
                        let stop_on_exit = theseus::settings::get().await
                            .map(|settings| settings.hosted_stop_on_exit)
                            .unwrap_or(true);
                        if !stop_on_exit {
                            // The servers outlive the launcher: hand their
                            // processes over to plain std handles, so the
                            // runtime's teardown cannot kill them on the way
                            // out. Bounded like the shutdown below.
                            return tokio::time::timeout(
                                EXIT_HOSTED_SHUTDOWN_TIMEOUT,
                                theseus::hosted_servers::detach_all_for_exit(),
                            )
                            .await;
                        }
                        tokio::time::timeout(
                            EXIT_HOSTED_SHUTDOWN_TIMEOUT,
                            theseus::hosted_servers::shutdown_all_for_exit(
                                EXIT_HOSTED_SERVER_GRACE,
                            ),
                        )
                        .await
                    }) {
                        Ok(0) => {}
                        Ok(count) => {
                            tracing::info!("Stopped {count} hosted server(s) before exit")
                        }
                        Err(_) => tracing::warn!(
                            "Timed out after {EXIT_HOSTED_SHUTDOWN_TIMEOUT:?} stopping hosted servers before exit"
                        ),
                    }
                }

                #[cfg(feature = "updater")]
                if matches!(&event, tauri::RunEvent::Exit) {
                    let update_data = app.state::<PendingUpdateData>().inner();
                    let should_restart = app
                        .state::<RestartAfterPendingUpdate>()
                        .0
                        .load(Ordering::Relaxed);
                    if let Some((update, data)) = &*update_data.0.lock().unwrap()
                    {
                        fn set_changelog_toast(version: Option<String>) {
                            let toast_result: theseus::Result<()> = tauri::async_runtime::block_on(async move {
                                let mut settings = settings::get().await?;
                                settings.pending_update_toast_for_version = version;
                                settings::set(settings).await?;
                                Ok(())
                            });
                            if let Err(e) = toast_result {
                                tracing::warn!(
                                    "Failed to set pending_update_toast: {e}"
                                )
                            }
                        }

                                                let current_version = &app.package_info().version;
                                                let mut version_parts = update.version.split('.');
                                                let major = version_parts.next().and_then(|part| part.parse::<u64>().ok());
                                                let minor = version_parts.next().and_then(|part| part.parse::<u64>().ok());
                                                let is_major_update = major.zip(minor).is_some_and(|version| {
                                                        version > (current_version.major, current_version.minor)
                                                });
                                                set_changelog_toast(is_major_update.then(|| update.version.clone()));
                        let update = if should_restart {
                            (**update).clone()
                        } else {
                            (**update).clone().restart_after_install(false)
                        };
                        match update.install(data) {
                            Ok(()) => {
                                if should_restart {
                                    tracing::info!(
                                        "Pending update installed successfully (version {}); restarting because user requested reload",
                                        update.version
                                    );
                                    app.restart();
                                } else {
                                    tracing::info!(
                                        "Pending update installed successfully (version {}); exiting without relaunch (user did not request reload)",
                                        update.version
                                    );
                                }
                            }
                            Err(e) => {
                                tracing::error!(
                                    "Pending update install failed (version {}): {e}",
                                    update.version
                                );
                                set_changelog_toast(None);

                                // A bare "Permission denied (os error 13)" tells
                                // nobody what to do about it — the install
                                // location is what actually matters here.
                                let text = match self_update_blocker() {
                                    Some(reason) => format!("Failed to install update.\n\n{reason}"),
                                    None => format!("Failed to install update due to an error:\n{e}"),
                                };

                                DialogBuilder::message()
                                    .set_level(MessageLevel::Error)
                                    .set_title("Update error")
                                    .set_text(text)
                                    .alert()
                                    .show()
                                    .unwrap();
                            }
                        }
                    }
                }
                #[cfg(target_os = "macos")]
                if let tauri::RunEvent::Opened { urls } = event {
                    tracing::info!("Handling webview open {urls:?}");

                    let file = urls
                        .into_iter()
                        .find_map(|url| url.to_file_path().ok());

                    if let Some(file) = file {
                        let payload =
                            macos::deep_link::get_or_init_payload(app);

                        let mtx_copy = payload.payload;
                        let request = file.to_string_lossy().to_string();
                        tauri::async_runtime::spawn(async move {
                            let mut payload = mtx_copy.lock().await;
                            if payload.is_none() {
                                *payload = Some(request.clone());
                            }

                            let _ = api::utils::handle_command(request).await;
                        });
                    }
                }
            });
        }
        Err(e) => {
            tracing::error!("Error while running tauri application: {:?}", e);

            #[cfg(target_os = "windows")]
            {
                // tauri doesn't expose runtime errors, so matching a string representation seems like the only solution
                if format!("{e:?}").contains(
                    "Runtime(CreateWebview(WebView2Error(WindowsError",
                ) {
                    DialogBuilder::message()
                        .set_level(MessageLevel::Error)
                        .set_title("Initialization error")
                        .set_text("Your Microsoft Edge WebView2 installation is corrupt.\n\nMicrosoft Edge WebView2 is required to run Modrinth App.\n\nLearn how to repair it at https://support.modrinth.com/en/articles/8797765-corrupted-microsoft-edge-webview2-installation")
                        .alert()
                        .show()
                        .unwrap();

                    panic!("webview2 initialization failed")
                }
            }

            DialogBuilder::message()
                .set_level(MessageLevel::Error)
                .set_title("Initialization error")
                .set_text(format!(
                    "Cannot initialize application due to an error:\n{e:?}"
                ))
                .alert()
                .show()
                .unwrap();

            panic!("{1}: {:?}", e, "error while running tauri application")
        }
    }
}

#[cfg(test)]
mod tests {
    /// Builds a TLS config the way crates relying on rustls's process-level
    /// provider do (e.g. async-tungstenite for the friends socket), with the
    /// app's full dependency graph.
    ///
    /// The fork keeps rustls's default features on, so both `ring` and
    /// `aws-lc-rs` are in the graph and rustls refuses to pick one by itself —
    /// that is exactly why `main` calls `install_crypto_provider` first. The
    /// test mirrors that order: with the ring provider installed, the builder
    /// must resolve instead of panicking on the ambiguous choice.
    #[test]
    fn rustls_process_provider_is_resolvable() {
        let _ = rustls::crypto::ring::default_provider().install_default();
        let _ = rustls::ClientConfig::builder();
    }
}
