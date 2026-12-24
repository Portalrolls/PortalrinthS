use crate::api::Result;
use tauri::plugin::TauriPlugin;
use tauri::{Emitter, Manager, Runtime};
use theseus::ely_auth;
use theseus::prelude::ElyCredentials;

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::<R>::new("ely-auth")
    .setup(|_app, _api| {
        tracing::info!("[boot] plugin ely-auth setup enter");
        Ok(())
    })
        .invoke_handler(tauri::generate_handler![
            ely_login,
            ely_oauth_login,
            ely_device_login,
            ely_logout,
            ely_get_users,
            ely_get_default_user,
            ely_set_default_user,
            ely_get_skin_texture,
            ely_open_skin_window,
            ely_list_skins,
            ely_current_skin_url,
            ely_get_texture,
            ely_wear_skin,
            ely_upload_skin,
            ely_remove_skin,
            ely_edit_skin,
            ely_site_session_user,
        ])
        .build()
}

#[tauri::command]
pub async fn ely_login(
    username: String,
    password: String,
) -> Result<ElyCredentials> {
    Ok(ely_auth::login(&username, &password).await?)
}

/// Label of the window the player signs in to Ely.by in.
const ELY_SIGN_IN_WINDOW_LABEL: &str = "ely-sign-in";

/// How long the window is left open before the sign-in is given up on.
const ELY_SIGN_IN_TIMEOUT_MINUTES: i64 = 10;

/// Signs in on Ely.by's code page, in a window like the Microsoft one.
///
/// The device flow, as AstralRinth does it: the page opens with the code
/// already in it, the player signs in and confirms, and the launcher asks the
/// token endpoint every few seconds whether they have. Nothing has to be read
/// out of the window, which is why this works where [`ely_oauth_login`]'s
/// redirect page would not finish loading.
///
/// `Ok(None)` is the player closing the window, declining, or letting the code
/// run out.
#[tauri::command]
pub async fn ely_device_login<R: Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<Option<ElyCredentials>> {
    use theseus::ely_auth::ElyDevicePoll;

    let flow = ely_auth::begin_device().await?;
    let start = chrono::Utc::now();
    let mut interval = flow.interval;

    if let Some(stale) = app.get_webview_window(ELY_SIGN_IN_WINDOW_LABEL) {
        stale.close()?;
    }

    let (browser_args, signin_data_dir) = crate::api::signin_webview(&app)?;

    // The builder is not Send: it must not live across the awaits below.
    let window = {
        let mut builder = tauri::WebviewWindowBuilder::new(
            &app,
            ELY_SIGN_IN_WINDOW_LABEL,
            tauri::WebviewUrl::External(flow.verification_url.parse().map_err(
                |_| {
                    anyhow::anyhow!(
                        "Could not build the Ely.by sign-in address".to_string(),
                    )
                },
            )?),
        )
        .title("Sign in with Ely.by")
        .always_on_top(true)
        .min_inner_size(500.0, 500.0)
        .inner_size(1000.0, 700.0)
        .focused(true)
        .center()
        .additional_browser_args(&browser_args);
        if let Some(dir) = signin_data_dir {
            builder = builder.data_directory(dir);
        }
        builder.build()?
    };

    window.request_user_attention(Some(tauri::UserAttentionType::Critical))?;

    let deadline = chrono::Duration::seconds(flow.expires_in);
    while chrono::Utc::now() - start < deadline {
        // Checked twice a second, so closing the window ends the wait at once
        // rather than at the next poll.
        for _ in 0..interval * 2 {
            if window.title().is_err() {
                return Ok(None);
            }
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        }

        match ely_auth::poll_device(&flow.device_code).await {
            Ok(Ok(credentials)) => {
                window.close()?;
                return Ok(Some(credentials));
            }
            Ok(Err(ElyDevicePoll::SlowDown)) => interval += 5,
            Ok(Err(ElyDevicePoll::Denied | ElyDevicePoll::Expired)) => {
                window.close()?;
                return Ok(None);
            }
            Ok(Err(_)) => {}
            Err(error) => {
                window.close()?;
                return Err(error.into());
            }
        }
    }

    window.close()?;
    Ok(None)
}

/// Signs in by sending the player to Ely.by's own page.
///
/// Built the same way as the Microsoft sign-in next door, deliberately. That
/// one watches where the window has arrived, fifty milliseconds at a time,
/// rather than asking to be told when it moves — and the difference is not
/// stylistic. A navigation callback is not called for every way a page can
/// send a browser somewhere, and when it is missed the window simply follows
/// the redirect and sits there, signed in, with the launcher still waiting.
/// Reading the address the window is actually at cannot miss it.
///
/// `Ok(None)` is the player closing the window: a decision, not a failure, and
/// nothing for the interface to apologise about.
///
/// What identifies the redirect is the `state`, not the address — see
/// [`theseus::ely_auth::read_redirect`]. The password is typed on Ely.by's page
/// and never passes through here; the code that comes back is worthless without
/// the PKCE verifier held in this call, which is why the window is opened and
/// awaited in one place.
#[tauri::command]
pub async fn ely_oauth_login<R: Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<Option<ElyCredentials>> {
    use theseus::ely_auth::{ElyRedirect, read_redirect};

    let request = ely_auth::begin_oauth();
    let start = chrono::Utc::now();

    // A window left over from a sign-in that did not finish is precisely what a
    // player who has just failed will try again from. Refusing to open a second
    // one would make every attempt after the first fail too, until the launcher
    // was restarted.
    if let Some(stale) = app.get_webview_window(ELY_SIGN_IN_WINDOW_LABEL) {
        stale.close()?;
    }

    let (browser_args, signin_data_dir) = crate::api::signin_webview(&app)?;

    // The builder is not Send: it must not live across the awaits below.
    let window = {
        let mut builder = tauri::WebviewWindowBuilder::new(
            &app,
            ELY_SIGN_IN_WINDOW_LABEL,
            tauri::WebviewUrl::External(request.url.parse().map_err(|_| {
                anyhow::anyhow!(
                    "Could not build the Ely.by sign-in address".to_string(),
                )
            })?),
        )
        .title("Sign in with Ely.by")
        .always_on_top(true)
        .min_inner_size(500.0, 500.0)
        .inner_size(1000.0, 700.0)
        .focused(true)
        .center()
        .additional_browser_args(&browser_args);
        if let Some(dir) = signin_data_dir {
            builder = builder.data_directory(dir);
        }
        builder.build()?
    };

    window.request_user_attention(Some(tauri::UserAttentionType::Critical))?;

    let mut last_seen = String::new();
    while (chrono::Utc::now() - start)
        < chrono::Duration::minutes(ELY_SIGN_IN_TIMEOUT_MINUTES)
    {
        if window.title().is_err() {
            // The window is gone: the player closed it.
            return Ok(None);
        }

        let url = window.url()?;

        // Recorded once per address rather than twenty times a second, and at
        // info because the default filter is info: a sign-in that goes wrong
        // here goes wrong invisibly, and a diagnostic nobody can see is not one.
        // A whole sign-in is a handful of lines.
        if url.as_str() != last_seen {
            last_seen = url.as_str().to_string();
            tracing::info!("Ely.by sign-in window is at {last_seen}");
        }

        match read_redirect(url.as_str(), &request.state) {
            Some(ElyRedirect::Code(code)) => {
                window.close()?;
                tracing::info!("Ely.by sign-in returned a code");
                return Ok(Some(
                    ely_auth::finish_oauth(&code, request.pkce.verifier())
                        .await?,
                ));
            }
            Some(ElyRedirect::Denied(reason)) => {
                window.close()?;
                return Err(anyhow::anyhow!(format!(
                    "Ely.by did not allow the sign-in: {reason}"
                ))
                .into());
            }
            None => {}
        }

        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }

    window.close()?;
    Ok(None)
}

#[tauri::command]
pub async fn ely_logout(user: uuid::Uuid) -> Result<()> {
    Ok(ely_auth::logout(user).await?)
}

#[tauri::command]
pub async fn ely_get_users() -> Result<Vec<ElyCredentials>> {
    Ok(ely_auth::users().await?)
}

#[tauri::command]
pub async fn ely_get_default_user() -> Result<Option<uuid::Uuid>> {
    Ok(ely_auth::get_default_user().await?)
}

#[tauri::command]
pub async fn ely_set_default_user(user: uuid::Uuid) -> Result<()> {
    Ok(ely_auth::set_default_user(user).await?)
}

#[tauri::command]
pub async fn ely_get_skin_texture(username: String) -> Result<Vec<u8>> {
    Ok(ely_auth::get_skin_texture(&username).await?)
}

/// Label of the embedded Ely.by skin-management window. The frontend listens
/// for `ELY_SKIN_WINDOW_CLOSED_EVENT` to know when to refresh the skin preview.
const ELY_SKIN_WINDOW_LABEL: &str = "ely-skin-manager";
const ELY_SKIN_WINDOW_CLOSED_EVENT: &str = "ely-skin-window-closed";

/// Opens (or focuses) an embedded webview window with the Ely.by skin upload
/// page. Ely.by has no public skin-upload API, so the website is the only
/// supported way to change a skin — embedding it keeps the flow inside the
/// app. When the window is closed, an event is emitted so the Skins page can
/// drop its texture cache and re-render the preview.
///
/// Closing hides the window instead of destroying it. Ely.by cannot be logged
/// in from the launcher's own credentials — its OAuth2 scopes cover account
/// info and Minecraft sessions, not the website session, and no skin API
/// exists — so the sign-in inside this webview is the only one there is.
/// Keeping the webview alive keeps that sign-in, which means the page is
/// reached logged in on every subsequent open rather than only the first.
/// Lists the skins the given Ely.by user has uploaded to the public catalogue.
#[tauri::command]
pub async fn ely_list_skins(
    username: &str,
) -> Result<Vec<theseus::ely_auth::ElyUploadedSkin>> {
    Ok(theseus::ely_auth::list_uploaded_skins(username).await?)
}

/// Fetches an Ely.by texture as raw bytes, for textures the frontend cannot
/// reach itself.
#[tauri::command]
pub async fn ely_get_texture(url: &str) -> Result<Vec<u8>> {
    Ok(theseus::ely_auth::get_texture_bytes(url).await?)
}

/// The storage URL of the skin the account currently wears, used to mark the
/// active entry in the grid.
#[tauri::command]
pub async fn ely_current_skin_url(username: &str) -> Result<Option<String>> {
    Ok(theseus::ely_auth::get_current_skin_url(username).await?)
}

/// The website call that puts a catalogue skin on the signed-in account.
///
/// `PUT /api/legacy/users/skin` wants nothing but the skin ID and the website
/// session cookie — there is no CSRF token — so it can be driven from inside
/// the embedded webview, which is the only place that session exists.
fn wear_skin_script(skin_id: u64) -> String {
    format!(
        "fetch('https://ely.by/api/legacy/users/skin', {{             method: 'PUT',             credentials: 'same-origin',             headers: {{                 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',                 'X-Requested-With': 'XMLHttpRequest'             }},             body: 'skinId={skin_id}'         }}).catch(function () {{}});"
    )
}

/// Deletes one of the account's skins from the Ely.by catalogue.
///
/// `DELETE /api/legacy/skins/<id>` with an empty body and the site session;
/// nothing else is required.
#[tauri::command]
pub async fn ely_remove_skin<R: Runtime>(
    app: tauri::AppHandle<R>,
    username: String,
    skin_id: u64,
) -> Result<()> {
    run_as_account(
        app,
        &username,
        format!(
            "fetch('https://ely.by/api/legacy/skins/{skin_id}', {{                 method: 'DELETE',                 credentials: 'same-origin',                 headers: {{ 'X-Requested-With': 'XMLHttpRequest' }}             }}).catch(function () {{}});"
        ),
    )
    .await
}

/// Uploads a PNG to the account's Ely.by catalogue and wears it.
///
/// Two website calls in sequence, both needing the site session.
/// `POST /api/legacy/skins` takes a multipart body with a `file` field and
/// answers with the new skin's edit URL, which is where its ID comes from;
/// `PUT /api/legacy/users/skin` then puts it on.
/// Chaining them inside one injected script avoids needing a channel back out
/// of the webview between the two.
fn upload_skin_script(data_url: &str) -> String {
    format!(
        "(async function () {{             try {{                 const blob = await (await fetch('{data_url}')).blob();                 const form = new FormData();                 form.append('file', new File([blob], 'skin.png', {{ type: 'image/png' }}));                 const uploaded = await fetch('https://ely.by/api/legacy/skins', {{                     method: 'POST',                     credentials: 'same-origin',                     headers: {{ 'X-Requested-With': 'XMLHttpRequest' }},                     body: form                 }}).then(function (r) {{ return r.json(); }});                 const marker = '/skins/s';                 const at = String(uploaded.url || '').indexOf(marker);                 if (at < 0) return;                 const id = parseInt(String(uploaded.url).slice(at + marker.length), 10);                 if (!id) return;                 await fetch('https://ely.by/api/legacy/users/skin', {{                     method: 'PUT',                     credentials: 'same-origin',                     headers: {{                         'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',                         'X-Requested-With': 'XMLHttpRequest'                     }},                     body: 'skinId=' + id                 }});             }} catch (e) {{}}         }})();"
    )
}

/// Uploads a skin file to Ely.by and wears it.
///
/// `data_url` is the PNG as a `data:` URL, which is what the injected script
/// can turn back into a file without touching the filesystem from the webview.
#[tauri::command]
pub async fn ely_upload_skin<R: Runtime>(
    app: tauri::AppHandle<R>,
    username: String,
    data_url: &str,
) -> Result<()> {
    run_as_account(app, &username, upload_skin_script(data_url)).await
}

/// Rewrites a skin's details on Ely.by.
///
/// The edit form's own endpoint takes the whole form every time: posting only the changed field blanks the name, the
/// description, the tags and the rest. There is nowhere public to read those
/// from — the catalogue listing carries neither name nor description — so the
/// script reads the edit page first and sends everything back, changing only
/// what the caller asked to change.
///
/// `name` and `description` of `None` mean "leave as it is".
fn edit_skin_script(
    skin_id: u64,
    is_slim: bool,
    name: Option<&str>,
    description: Option<&str>,
) -> String {
    // serde_json writes a JS string literal, or `null`, with the quoting and
    // escaping a nickname or a description might need.
    let name = serde_json::to_string(&name).unwrap_or_else(|_| "null".into());
    let description =
        serde_json::to_string(&description).unwrap_or_else(|_| "null".into());
    let is_slim = if is_slim { "1" } else { "0" };

    format!(
        r#"(async function () {{
    try {{
        const page = await fetch('https://ely.by/skins/s{skin_id}/edit', {{
            credentials: 'same-origin'
        }}).then(function (r) {{ return r.text(); }});

        const found = page.match(/alight\.service\.skin\s*=\s*(\{{[\s\S]*?\}});/);
        if (!found) return;

        const skin = JSON.parse(found[1]);
        const name = {name};
        const description = {description};

        // The site moves this endpoint around, so it is read off the form itself:
        // its action, its method, and any field it carries that is not set below.
        const form = new DOMParser()
            .parseFromString(page, 'text/html')
            .getElementById('formEditSkin');
        const body = form ? new URLSearchParams(new FormData(form)) : new URLSearchParams();
        const action = (form && form.getAttribute('action')) || '/api/legacy/skins/{skin_id}';
        const method = form ? (form.dataset.method === 'PUT' ? 'PUT' : 'POST') : 'PUT';

        body.set('name', name === null ? (skin.name || '') : name);
        body.set('description', description === null ? (skin.description || '') : description);
        body.set('kind', String(skin.kind == null ? 0 : skin.kind));
        body.set('color', String(skin.color || '').replace('#', ''));
        body.set('tags', Array.isArray(skin.tags) ? skin.tags.join(',') : String(skin.tags || ''));
        body.set('isSlim', '{is_slim}');

        await fetch(new URL(action, 'https://ely.by').href, {{
            method: method,
            credentials: 'same-origin',
            headers: {{
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'X-Requested-With': 'XMLHttpRequest'
            }},
            body: body.toString()
        }});
    }} catch (e) {{}}
}})();"#
    )
}

/// Changes the model or the details of one of the account's skins.
///
/// Like every other write to Ely.by, this needs the website session that only
/// the embedded window has, and it cannot report back from there. The caller
/// confirms by re-reading the public listing, which carries `is_slim`.
#[tauri::command]
pub async fn ely_edit_skin<R: Runtime>(
    app: tauri::AppHandle<R>,
    username: String,
    skin_id: u64,
    is_slim: bool,
    name: Option<String>,
    description: Option<String>,
) -> Result<()> {
    run_as_account(
        app,
        &username,
        edit_skin_script(
            skin_id,
            is_slim,
            name.as_deref(),
            description.as_deref(),
        ),
    )
    .await
}

/// Wears one of the account's uploaded skins.
///
/// The skin grid in the app is drawn from a public listing, but actually
/// putting one on needs the website session. That session lives in the
/// embedded skin window, so the request is issued from there. When the window
/// does not exist yet it is created hidden and the call is deferred until the
/// page has loaded.
///
/// Whether it took effect is not reported back: a webview on a remote origin
/// has no IPC channel to answer through. The caller re-reads the skin texture
/// instead, which is the same thing the user would look at.
#[tauri::command]
pub async fn ely_wear_skin<R: Runtime>(
    app: tauri::AppHandle<R>,
    username: String,
    skin_id: u64,
) -> Result<()> {
    run_as_account(app, &username, wear_skin_script(skin_id)).await
}

/// How long a website call has to answer before it is given up on.
const ELY_SKIN_CALL_TIMEOUT: std::time::Duration =
    std::time::Duration::from_secs(30);

/// Runs a website call as `username`, and only as them.
///
/// Every write goes through the site session of the embedded window, and that
/// session is whoever last signed in to ely.by there — with several Ely.by
/// accounts in the launcher, not necessarily the one selected. So the script
/// first asks the site who it is signed in as (every ely.by page carries it as
/// `alight.service.currentUser`) and does nothing unless that is `username`.
///
/// The answer comes back through the window's address: the script sets a
/// fragment carrying a fresh token, and this watches for it, the way the
/// sign-in window is watched. A webview on a remote origin has no other way out.
async fn run_as_account<R: Runtime>(
    app: tauri::AppHandle<R>,
    username: &str,
    call: String,
) -> Result<()> {
    let token = uuid::Uuid::new_v4().simple().to_string();
    let expected =
        serde_json::to_string(username).unwrap_or_else(|_| "\"\"".into());
    let call = call.trim_end().trim_end_matches(';');
    let script = format!(
        r#"(async function () {{
    const report = function (result) {{ location.hash = 'portalrinth-{token}-' + result; }};
    const read = function (page) {{
        const found = page.match(/alight\.service\.currentUser\s*=\s*(\{{[\s\S]*?\}});/);
        return found ? JSON.parse(found[1]) : null;
    }};
    try {{
        let user = null;
        try {{
            user = read(await fetch('https://ely.by/', {{ credentials: 'same-origin' }}).then(function (r) {{ return r.text(); }}));
        }} catch (e) {{}}
        if (!user) {{
            try {{
                user = read(await fetch('https://ely.by/skins', {{ credentials: 'same-origin' }}).then(function (r) {{ return r.text(); }}));
            }} catch (e) {{}}
        }}
        // The site would not say who it is signed in as: go ahead with the
        // write anyway - a working session lands it, and a guest one is
        // caught by the caller re-reading the listing. Refusing here used to
        // block sessions the site simply did not describe on its page.
        if (!user) {{
            await ({call});
            return report('done');
        }}
        if (!user.id || user.status === 'guest') return report('guest');
        if (String(user.nickname).toLowerCase() !== String({expected}).toLowerCase()) {{
            return report('other-' + encodeURIComponent(user.nickname));
        }}
        await ({call});
        report('done');
    }} catch (e) {{
        report('failed');
    }}
}})();"#
    );

    run_in_skin_window(app.clone(), script)?;

    let answer = wait_for_skin_report(&app, &token).await?;

    let refusal = |message: String| -> Result<()> {
        Err(anyhow::anyhow!(message).into())
    };
    match answer.as_str() {
        "done" => Ok(()),
        "guest" => {
            open_skin_window(app, true).await?;
            refusal(format!(
                "The Ely.by site is not signed in. Sign in as {username} in the window that opened, then try again."
            ))
        }
        other if other.starts_with("other-") => {
            let signed_in = urlencoding::decode(&other["other-".len()..])
                .map(|name| name.into_owned())
                .unwrap_or_default();
            open_skin_window(app, false).await?;
            refusal(format!(
                "The Ely.by site is signed in as {signed_in}, not {username}, so nothing was changed. Sign out there and sign in as {username} in the window that opened, then try again."
            ))
        }
        _ => refusal("Ely.by did not take the change.".to_string()),
    }
}

/// Waits for a script run in the embedded skin window to report its outcome.
///
/// The script answers by setting `location.hash` to a fresh token issued by
/// the caller plus its result, and this watches the window's address for it —
/// a webview on a remote origin has no other way out. Errors out after
/// [`ELY_SKIN_CALL_TIMEOUT`].
async fn wait_for_skin_report<R: Runtime>(
    app: &tauri::AppHandle<R>,
    token: &str,
) -> Result<String> {
    let marker = format!("portalrinth-{token}-");
    let started = std::time::Instant::now();
    loop {
        let fragment = app
            .get_webview_window(ELY_SKIN_WINDOW_LABEL)
            .and_then(|window| window.url().ok())
            .and_then(|url| url.fragment().map(str::to_string));
        if let Some(answer) =
            fragment.and_then(|f| f.strip_prefix(&marker).map(str::to_string))
        {
            return Ok(answer);
        }
        if started.elapsed() > ELY_SKIN_CALL_TIMEOUT {
            return Err(anyhow::anyhow!(
                "Ely.by did not answer. Try again in a moment.".to_string(),
            )
            .into());
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
}

/// Who the embedded skin window's Ely.by site session belongs to.
///
/// The launcher's own account token says nothing about the website session —
/// Ely.by decides that on its own cookies, and every skin write the launcher
/// makes goes through them. `None` is "nobody useful": no window yet, a guest
/// session, or an answer that did not come back in time, which is everything
/// the interface needs to know to say the next write will not land and point
/// at the sign-in.
///
/// The window is created hidden when absent, the same way a write creates it,
/// so asking on a fresh launcher is also what warms the session the later
/// writes will use.
/// What the embedded Ely.by window's site session looks like, as far as the
/// site was willing to say.
#[derive(Debug, serde::Serialize)]
pub struct ElySiteSessionInfo {
    /// `user` - the session belongs to `user`; `guest` - nobody is signed in;
    /// `unknown` - the site did not say: the page did not carry its usual
    /// inline identity (a challenge page, a redesign, a failed fetch), and
    /// guessing "guest" out of that used to accuse working sessions of being
    /// expired. The interface keeps its banner out of the way on `unknown`.
    pub state: &'static str,
    pub user: Option<String>,
}

#[tauri::command]
pub async fn ely_site_session_user<R: Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<ElySiteSessionInfo> {
    let token = uuid::Uuid::new_v4().simple().to_string();
    let script = session_probe_script(&token);

    run_in_skin_window(app.clone(), script)?;

    let answer = wait_for_skin_report(&app, &token).await?;
    match answer.as_str() {
        "guest" => Ok(ElySiteSessionInfo {
            state: "guest",
            user: None,
        }),
        other => match other.strip_prefix("user-") {
            Some(encoded) => {
                let nickname = urlencoding::decode(encoded)
                    .map(|name| name.into_owned())
                    .unwrap_or_default();
                if nickname.is_empty() {
                    return Ok(ElySiteSessionInfo {
                        state: "unknown",
                        user: None,
                    });
                }
                Ok(ElySiteSessionInfo {
                    state: "user",
                    user: Some(nickname),
                })
            }
            // "unknown" and "failed" alike: the site would not say.
            None => Ok(ElySiteSessionInfo {
                state: "unknown",
                user: None,
            }),
        },
    }
}

/// The script both the session probe and every write run to learn who the
/// window's site session belongs to. The inline `alight.service.currentUser`
/// the site carries on its pages is the only way in; one page shape change
/// must not read as "guest", so two pages are tried and failure to find the
/// identity at all reports honestly as `unknown` instead.
fn session_probe_script(token: &str) -> String {
    format!(
        r#"(async function () {{
    const report = function (result) {{ location.hash = 'portalrinth-{token}-' + result; }};
    const read = function (page) {{
        const found = page.match(/alight\.service\.currentUser\s*=\s*(\{{[\s\S]*?\}});/);
        return found ? JSON.parse(found[1]) : null;
    }};
    try {{
        let user = null;
        try {{
            user = read(await fetch('https://ely.by/', {{ credentials: 'same-origin' }}).then(function (r) {{ return r.text(); }}));
        }} catch (e) {{}}
        if (!user) {{
            try {{
                user = read(await fetch('https://ely.by/skins', {{ credentials: 'same-origin' }}).then(function (r) {{ return r.text(); }}));
            }} catch (e) {{}}
        }}
        if (!user) return report('unknown');
        if (!user.id || user.status === 'guest') return report('guest');
        report('user-' + encodeURIComponent(user.nickname));
    }} catch (e) {{
        report('unknown');
    }}
}})();"#
    )
}

/// Runs a script in the embedded Ely.by window, creating it hidden if it is not
/// open yet and deferring until the page has loaded.
fn run_in_skin_window<R: Runtime>(
    app: tauri::AppHandle<R>,
    script: String,
) -> Result<()> {
    if let Some(existing) = app.get_webview_window(ELY_SKIN_WINDOW_LABEL) {
        existing.eval(&script).ok();
        return Ok(());
    }

    let url: tauri::Url = "https://ely.by/skins/add"
        .parse()
        .expect("static Ely.by URL must parse");

    // `on_page_load` fires on every navigation this window ever makes, so the
    // deferred call is armed once. Without this it would fire again the next
    // time the user opened the window, silently repeating the last request.
    let pending = std::sync::atomic::AtomicBool::new(true);
    tauri::WebviewWindowBuilder::new(
        &app,
        ELY_SKIN_WINDOW_LABEL,
        tauri::WebviewUrl::External(url),
    )
    .title("Ely.by — skin")
    .inner_size(1080.0, 800.0)
    .center()
    .additional_browser_args(crate::api::WEBVIEW_BROWSER_ARGS)
    .visible(false)
    .on_page_load(move |window, payload| {
        // Once the page is there: a script run as it starts would run against
        // the blank document before it, with no ely.by session to call with.
        if payload.event() == tauri::webview::PageLoadEvent::Finished
            && pending.swap(false, std::sync::atomic::Ordering::SeqCst)
        {
            window.eval(&script).ok();
        }
    })
    .build()?;

    Ok(())
}

#[tauri::command]
pub async fn ely_open_skin_window<R: Runtime>(
    app: tauri::AppHandle<R>,
    login: Option<bool>,
) -> Result<()> {
    open_skin_window(app, login.unwrap_or(false)).await
}

/// Opens (or focuses) the embedded Ely.by skin window, at the skin page — or,
/// with `login`, straight at the site's sign-in form. A session-less write
/// attempt sends the player to the sign-in either way; opening at it saves
/// them landing on a page that immediately bounces somewhere else.
async fn open_skin_window<R: Runtime>(
    app: tauri::AppHandle<R>,
    login: bool,
) -> Result<()> {
    let target: &str = if login {
        "https://ely.by/login"
    } else {
        "https://ely.by/skins/add"
    };

    if let Some(existing) = app.get_webview_window(ELY_SKIN_WINDOW_LABEL) {
        // Send it back to the target page: it was left wherever the user
        // navigated to before hiding it.
        existing
            .eval(&format!("window.location.assign('{target}')"))
            .ok();
        existing.show().ok();
        existing.set_focus().ok();
        return Ok(());
    }

    let url: tauri::Url = target.parse().expect("static Ely.by URL must parse");

    let window = tauri::WebviewWindowBuilder::new(
        &app,
        ELY_SKIN_WINDOW_LABEL,
        tauri::WebviewUrl::External(url),
    )
    .title("Ely.by — skin")
    .inner_size(1080.0, 800.0)
    .center()
    .additional_browser_args(crate::api::WEBVIEW_BROWSER_ARGS)
    .build()?;

    let handle = app.clone();
    window.on_window_event(move |event| {
        match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                if let Some(window) =
                    handle.get_webview_window(ELY_SKIN_WINDOW_LABEL)
                {
                    window.hide().ok();
                }
                handle.emit(ELY_SKIN_WINDOW_CLOSED_EVENT, ()).ok();
            }
            // Still emitted on app shutdown, when the window really does go.
            tauri::WindowEvent::Destroyed => {
                handle.emit(ELY_SKIN_WINDOW_CLOSED_EVENT, ()).ok();
            }
            _ => {}
        }
    });

    Ok(())
}
