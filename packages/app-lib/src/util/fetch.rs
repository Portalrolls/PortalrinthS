//! Functions for fetching information from the Internet
use super::io::{self, IOError};
use crate::event::LoadingBarId;
use crate::event::emit::emit_loading;
use crate::state::content_store::ContentStore;
use crate::util::content_hash::{ContentHasher, temporary_file};
use crate::{ErrorKind, LabrinthError};
use anyhow::{Context, bail};
use bytes::Bytes;
use chrono::{DateTime, TimeDelta, Utc};
use governor::clock::{Clock, DefaultClock};
use governor::{DefaultDirectRateLimiter, Quota, RateLimiter};
use parking_lot::Mutex;
use rand::Rng;
use reqwest::Method;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::future::Future;
use std::num::NonZeroU32;
use std::path::Path;
use std::pin::Pin;
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant, SystemTime};
use tokio::sync::Semaphore;
use tokio::{fs::File, io::AsyncReadExt, io::AsyncWriteExt};
use tracing::{debug, info};

pub const DOWNLOAD_META_HEADER: &str = "modrinth-download-meta";

#[derive(Debug, derive_more::Display, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[display(rename_all = "snake_case")]
pub enum DownloadReason {
    Standalone,
    Dependency,
    Modpack,
    Update,
}

#[derive(Debug, Clone, Serialize)]
pub struct DownloadMeta {
    pub reason: DownloadReason,
    pub game_version: String,
    pub loader: String,
    pub dependent_on: Option<String>,
}

impl DownloadMeta {
    pub fn to_header_value(&self) -> String {
        serde_json::to_string(self).unwrap_or_default()
    }
}

#[derive(Debug)]
pub struct IoSemaphore(pub Semaphore);
#[derive(Debug)]
pub struct FetchSemaphore(pub Semaphore);

struct FetchFence {
    inner: Mutex<HashMap<&'static str, FenceInner>>,
}

impl FetchFence {
    pub fn is_blocked(&self, key: &'static str) -> bool {
        self.inner
            .lock()
            .entry(key)
            .or_insert_with(FenceInner::new)
            .is_blocked()
    }

    pub fn record_ok(&self, key: &'static str) {
        self.inner
            .lock()
            .entry(key)
            .or_insert_with(FenceInner::new)
            .record_ok()
    }

    pub fn record_fail(&self, key: &'static str) {
        self.inner
            .lock()
            .entry(key)
            .or_insert_with(FenceInner::new)
            .record_fail()
    }

    pub fn latest_block_minutes(&self) -> u32 {
        let now = Utc::now();

        self.inner
            .lock()
            .values()
            .filter_map(|fence| fence.block_until)
            .filter(|until| *until > now)
            .max()
            .map(|until| {
                let seconds = until.signed_duration_since(now).num_seconds();
                (seconds.max(0) as u32).div_ceil(60).max(1)
            })
            .unwrap_or(1)
    }
}

struct FenceInner {
    failures: VecDeque<DateTime<Utc>>,
    block_until: Option<DateTime<Utc>>,
    block_factor: i32,
}

impl FenceInner {
    const FAILURE_WINDOW: TimeDelta = TimeDelta::minutes(3);
    const FAILURE_THRESHOLD: usize = 4;
    const BLOCK_DURATION_MIN_BASE: TimeDelta = TimeDelta::minutes(2);
    const BLOCK_DURATION_MAX_BASE: TimeDelta = TimeDelta::minutes(5);
    const BLOCK_DURATION_MAX_FACTOR: i32 = 3;

    pub fn new() -> Self {
        Self {
            failures: VecDeque::new(),
            block_until: None,
            block_factor: 0,
        }
    }

    pub fn is_blocked(&mut self) -> bool {
        if let Some(until) = self.block_until {
            if until > Utc::now() {
                return true;
            } else {
                self.block_until = None;
            }
        }

        false
    }

    pub fn record_ok(&mut self) {
        self.prune(Utc::now());
    }

    pub fn record_fail(&mut self) {
        self.prune(Utc::now());
        self.failures.push_back(Utc::now());

        if self.failures.len() >= Self::FAILURE_THRESHOLD {
            self.trigger_block();
        }
    }

    /// Blocks further requests for a random duration between the min and max base durations, scaled by a factor
    /// of how many blocks have been triggered in this session.
    ///
    /// As such, for the first block, the duration will be between 2 and 5 minutes.
    /// - For the second block, between 4 and 10 minutes.
    /// - For the third block and any further blocks, between 6 and 15 minutes.
    fn trigger_block(&mut self) {
        self.block_factor =
            i32::min(self.block_factor + 1, Self::BLOCK_DURATION_MAX_FACTOR);

        let min = Self::BLOCK_DURATION_MIN_BASE
            .checked_mul(self.block_factor)
            .unwrap_or(Self::BLOCK_DURATION_MIN_BASE);
        let max = Self::BLOCK_DURATION_MAX_BASE
            .checked_mul(self.block_factor)
            .unwrap_or(Self::BLOCK_DURATION_MAX_BASE);

        let delta_seconds = (max - min).as_seconds_f64()
            * rand::thread_rng().gen_range(0.0..=1.0);
        let duration =
            min + TimeDelta::milliseconds((delta_seconds * 1000.0) as i64);

        self.block_until = Some(Utc::now() + duration);
    }

    /// Removes all failure points older than the failure window
    fn prune(&mut self, now: DateTime<Utc>) {
        let cutoff = now - Self::FAILURE_WINDOW;

        while let Some(&front) = self.failures.front() {
            if front < cutoff {
                self.failures.pop_front();
            } else {
                break;
            }
        }
    }
}

static GLOBAL_FETCH_FENCE: LazyLock<FetchFence> =
    LazyLock::new(|| FetchFence {
        inner: Mutex::new(HashMap::new()),
    });

/// Proxy URL applied to every launcher HTTP client. Must be set (via
/// [`set_proxy_url`]) before the first request is made — the clients are
/// built lazily on first use and never rebuilt, so later changes only take
/// effect after an app restart.
static PROXY_URL: parking_lot::RwLock<Option<String>> =
    parking_lot::RwLock::new(None);

pub fn set_proxy_url(url: Option<String>) {
    *PROXY_URL.write() = url.filter(|u| !u.trim().is_empty());
}

/// The proxy the launcher's own requests go through: the one set in the app,
/// or else the one the environment names, which is what reqwest falls back to.
pub fn effective_proxy_url() -> Option<String> {
    PROXY_URL.read().clone().or_else(|| {
        [
            "HTTPS_PROXY",
            "https_proxy",
            "ALL_PROXY",
            "all_proxy",
            "HTTP_PROXY",
            "http_proxy",
        ]
        .into_iter()
        .find_map(|name| std::env::var(name).ok())
        .filter(|url| !url.trim().is_empty())
    })
}

const API_RETRY_AFTER_FALLBACK: Duration = Duration::from_secs(60);

// This means the unit recovery time will be:
// replenish one unit time in seconds = (60 / (units recovered per minute))
// smooth recovery time = replenish one unit time in seconds * API_RATE_LIMIT_RECOVERY_SIZE.
//
// At 20 it means (60 / 120) * 20 = 10 seconds, which is how emptying a bucket
// that refills in half a second used to turn into "retry in 10 seconds" in the
// middle of installing a pack. At 3 the same recovery is under a second, which
// is long enough not to flap and short enough not to be noticed.
const API_RATE_LIMIT_RECOVERY_SIZE: u32 = 3;

/// How long a request will queue for the limiter before it gives up and reports
/// the block instead.
///
/// Waiting is what makes installing a pack work: the requests behind it are
/// wanted, and the only wrong answer is to fail. But a block long enough to be
/// worth telling somebody about — the server's own `Retry-After`, usually — must
/// not be silently sat through, so past this the caller is told.
const API_RATE_LIMIT_MAX_WAIT: Duration = Duration::from_secs(8);

/// How many API requests a minute the launcher makes for itself, and how many of
/// them may be made at once.
///
/// This is the launcher's own ceiling on its own traffic, not the API's: it
/// exists to stop a pack with sixty dependencies from opening sixty sockets at
/// once. Modrinth's documented limit is far higher, and nothing here has ever
/// been the reason the API refused a request — that arrives as a 429 and is
/// handled separately.
const API_REQUESTS_PER_MINUTE: u32 = 300;
const API_REQUESTS_BURST: u32 = 120;

/// Implements request-rate-limit handling as well as a local rate limiter.
struct ApiRateLimit {
    block_until: Mutex<Option<Instant>>,
    check_lock: Mutex<()>,
    local: Arc<DefaultDirectRateLimiter>,
    recovery_padding: Duration,
}

impl ApiRateLimit {
    fn new() -> Self {
        let quota =
            Quota::per_minute(NonZeroU32::new(API_REQUESTS_PER_MINUTE).unwrap())
                .allow_burst(NonZeroU32::new(API_REQUESTS_BURST).unwrap());
        let recovery_size =
            API_RATE_LIMIT_RECOVERY_SIZE.min(quota.burst_size().get());

        Self {
            block_until: Mutex::new(None),
            check_lock: Mutex::new(()),
            local: Arc::new(RateLimiter::direct(quota)),
            recovery_padding: quota
                .replenish_interval()
                .saturating_mul(recovery_size.saturating_sub(1)),
        }
    }

    /// Waits for the limiter's permission to make this request.
    ///
    /// Every request that arrives a moment early is a request the launcher was
    /// always going to make, so it queues rather than fails. What used to
    /// happen instead is that emptying the bucket produced an error at an
    /// arbitrary point in an install, which cancelled the whole thing over a
    /// delay too short to notice.
    async fn wait_turn(&self) -> crate::Result<()> {
        loop {
            // A block is a decision somebody else made, and is not waited out
            // — unless the caller asked to be patient (see [`patiently`]).
            if is_patient()
                && let Some(retry_in) = self.retry_in()
            {
                debug!(?retry_in, "Patiently waiting out an API rate limit");
                tokio::time::sleep(retry_in).await;
                continue;
            }
            self.ensure_not_blocked()?;

            let wait = {
                let _check_guard = self.check_lock.lock();
                match self.local.check() {
                    Ok(()) => return Ok(()),
                    Err(not_until) => {
                        not_until
                            .wait_time_from(DefaultClock::default().now())
                            .saturating_add(self.recovery_padding)
                    }
                }
            };

            if wait > API_RATE_LIMIT_MAX_WAIT && !is_patient() {
                info!(?wait, "API rate limiter wait is too long; reporting it");
                self.block_for(wait);
                let retry_in = self.retry_in().unwrap_or(wait);
                bail!(ErrorKind::RateLimited { retry_in });
            }

            debug!(?wait, "Waiting for the API rate limiter");
            tokio::time::sleep(wait).await;
        }
    }

    fn handle_response(
        &self,
        response: &reqwest::Response,
    ) -> Option<ErrorKind> {
        if response.status() != reqwest::StatusCode::TOO_MANY_REQUESTS {
            return None;
        }

        debug!("Received 429 response; blocking");

        let retry_after = response
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| parse_retry_after(value, SystemTime::now()))
            .unwrap_or(API_RETRY_AFTER_FALLBACK);

        self.block_for(retry_after);

        Some(ErrorKind::RateLimited {
            retry_in: self.retry_in().unwrap_or_default(),
        })
    }

    fn ensure_not_blocked(&self) -> crate::Result<()> {
        if let Some(retry_in) = self.retry_in() {
            debug!("Hit builtin rate limiter; blocking");
            bail!(ErrorKind::RateLimited { retry_in });
        }

        Ok(())
    }

    fn block_for(&self, duration: Duration) {
        let Some(block_until) = Instant::now().checked_add(duration) else {
            return;
        };
        let mut current_block = self.block_until.lock();

        if current_block.is_none_or(|current| current < block_until) {
            *current_block = Some(block_until);
        }
    }

    fn retry_in(&self) -> Option<Duration> {
        let mut block_until = self.block_until.lock();
        let remaining = (*block_until)?.checked_duration_since(Instant::now());

        if let Some(remaining) = remaining
            && !remaining.is_zero()
        {
            return Some(remaining);
        }

        *block_until = None;
        None
    }
}

static GLOBAL_API_RATE_LIMIT: LazyLock<ApiRateLimit> =
    LazyLock::new(ApiRateLimit::new);

tokio::task_local! {
    /// Set while a future runs under [`patiently`].
    static PATIENT: ();
}

fn is_patient() -> bool {
    PATIENT.try_with(|_| ()).is_ok()
}

/// Runs a background job that nobody is waiting on so that API rate limits
/// are sat out rather than failing it.
pub async fn patiently<F: Future>(future: F) -> F::Output {
    PATIENT.scope((), future).await
}

fn parse_retry_after(value: &str, now: SystemTime) -> Option<Duration> {
    if let Ok(seconds) = value.parse::<u64>() {
        return Some(Duration::from_secs(seconds));
    }

    let retry_at = httpdate::parse_http_date(value).ok()?;
    Some(retry_at.duration_since(now).unwrap_or(Duration::ZERO))
}

fn reqwest_client_builder_with_timeout() -> reqwest::ClientBuilder {
    reqwest_client_builder().read_timeout(Duration::from_secs(30))
}

/// A client builder for an API that needs headers of its own.
///
/// Built from the same settings as the launcher's own clients — the proxy
/// included — so a launcher configured to go through a proxy goes through it
/// everywhere and not only where it happens to be remembered. A separate
/// builder is needed only for the extra headers; anything else built from
/// scratch would quietly ignore a setting the person deliberately made.
pub fn api_client_builder() -> reqwest::ClientBuilder {
    reqwest_client_builder().read_timeout(Duration::from_secs(30))
}

fn reqwest_client_builder() -> reqwest::ClientBuilder {
    let mut builder = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .tcp_keepalive(Some(Duration::from_secs(10)))
        .user_agent(crate::launcher_user_agent());

    if let Some(url) = PROXY_URL.read().as_deref() {
        match reqwest::Proxy::all(url) {
            Ok(proxy) => builder = builder.proxy(proxy),
            Err(e) => {
                tracing::warn!("Ignoring invalid proxy URL {url}: {e}")
            }
        }
    }

    builder
}

pub static INSECURE_REQWEST_CLIENT: LazyLock<reqwest::Client> =
    LazyLock::new(|| {
        reqwest_client_builder_with_timeout()
            .build()
            .expect("client configuration should be valid")
    });

pub static REQWEST_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest_client_builder_with_timeout()
        .https_only(true)
        .build()
        .expect("client configuration should be valid")
});

pub static INSECURE_NO_TIMEOUT_REQWEST_CLIENT: LazyLock<reqwest::Client> =
    LazyLock::new(|| {
        reqwest_client_builder()
            .build()
            .expect("client configuration should be valid")
    });

pub static NO_TIMEOUT_REQWEST_CLIENT: LazyLock<reqwest::Client> =
    LazyLock::new(|| {
        reqwest_client_builder()
            .https_only(true)
            .build()
            .expect("client configuration should be valid")
    });

/// How long a file download may produce nothing before it is treated as dead.
///
/// The launcher's other clients give up after thirty seconds, which is right for
/// an API call and wrong for a forty-megabyte Java runtime on a slow line:
/// there, half a minute of silence happens routinely, and three attempts in a row
/// all running into it fails an install that was never really broken. Long
/// enough that a slow line survives it, finite enough that a host which has
/// actually gone away is not waited on forever.
const DOWNLOAD_READ_TIMEOUT: Duration = Duration::from_secs(180);

/// The client every file download goes through.
pub static DOWNLOAD_REQWEST_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest_client_builder()
        .https_only(true)
        .read_timeout(DOWNLOAD_READ_TIMEOUT)
        .build()
        .expect("client configuration should be valid")
});

const FETCH_ATTEMPTS: usize = 2;

/// The CurseForge website's own download endpoint: the one address that
/// still serves a file whose author turned third-party distribution off.
const CURSEFORGE_SITE_DOWNLOAD_PREFIX: &str =
    "https://www.curseforge.com/api/v1/mods/";
/// The page the CurseForge website's download endpoint is reached from.
const CURSEFORGE_SITE_REFERER: &str = "https://www.curseforge.com/";
/// The browser user agent the CurseForge website's download endpoint is
/// asked with. Cloudflare guards it and scores the launcher's own user
/// agent as a bot, answering with a challenge page instead of the file.
const CURSEFORGE_BROWSER_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; \
    Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 \
    Safari/537.36";

/// Files from Modrinth's CDN, handed out by the uprojects service. Russian
/// ISPs drop connections to cdn.modrinth.com (it sits behind Cloudflare),
/// while uprojects stays reachable; the file is the same, and the sha1 the
/// caller passed in is still checked against whatever comes back.
const CDN_RELAY: &str = "https://uprojects.site/client/api/catalog/file?url=";
/// How long a host that failed to connect is treated as unreachable.
const UNREACHABLE_FOR: Duration = Duration::from_secs(10 * 60);

static CDN_UNREACHABLE: Mutex<Option<Instant>> = Mutex::new(None);
static API_UNREACHABLE: Mutex<Option<Instant>> = Mutex::new(None);

fn still_unreachable(flag: &Mutex<Option<Instant>>) -> bool {
    flag.lock()
        .is_some_and(|since| since.elapsed() < UNREACHABLE_FOR)
}

fn cdn_relay_url(method: &Method, url: &str) -> Option<String> {
    (*method == Method::GET && url.starts_with("https://cdn.modrinth.com/"))
        .then(|| format!("{CDN_RELAY}{}", urlencoding::encode(url)))
}

pub type FetchProgressFn<'a> = dyn FnMut(
        u64,
        u64,
    ) -> Pin<Box<dyn Future<Output = crate::Result<()>> + Send + 'a>>
    + Send
    + 'a;

#[derive(Clone, Debug)]
pub struct DownloadedFile {
    path: DownloadedFilePath,
    pub size: u64,
    pub sha512: String,
    pub reused: bool,
}

#[derive(Clone, Debug)]
enum DownloadedFilePath {
    Temporary(Arc<tempfile::TempPath>),
    Stored(crate::state::content_store::StoredFileHandle),
}

impl DownloadedFile {
    pub fn path(&self) -> &Path {
        match &self.path {
            DownloadedFilePath::Temporary(path) => path.as_ref().as_ref(),
            DownloadedFilePath::Stored(stored_file) => &stored_file.path,
        }
    }

    pub(crate) fn from_stored_file(
        stored_file: crate::state::content_store::StoredFileHandle,
        reused: bool,
    ) -> Self {
        Self {
            reused,
            size: stored_file.metadata.size as u64,
            sha512: stored_file.metadata.sha512.clone(),
            path: DownloadedFilePath::Stored(stored_file),
        }
    }

    pub(crate) fn into_staged(self) -> crate::Result<StagedDownload> {
        let DownloadedFilePath::Temporary(path) = self.path else {
            bail!(ErrorKind::InputError(
                "stored content cannot be staged again".to_string(),
            ));
        };
        let path = Arc::try_unwrap(path).map_err(|_| {
            ErrorKind::InputError(
                "downloaded content is still in use and cannot be published"
                    .to_string(),
            )
        })?;
        Ok(StagedDownload {
            path,
            size: self.size,
            sha512: self.sha512,
        })
    }

    pub(crate) async fn store_file(
        &self,
        content_store: &ContentStore,
    ) -> crate::Result<crate::state::content_store::StoredFileHandle> {
        match &self.path {
            DownloadedFilePath::Stored(stored_file) => Ok(stored_file.clone()),
            DownloadedFilePath::Temporary(_) => {
                content_store.store_file(self.path()).await
            }
        }
    }

    pub async fn copy_to(
        &self,
        path: &Path,
        semaphore: &IoSemaphore,
    ) -> crate::Result<()> {
        let _permit = semaphore.0.acquire().await?;
        let parent = path.parent().ok_or(ErrorKind::InputError(
            "download destination has no parent directory".to_string(),
        ))?;
        io::create_dir_all(parent).await?;
        let parent = parent.to_path_buf();
        let temporary = tokio::task::spawn_blocking(move || {
            tempfile::NamedTempFile::new_in(parent)
                .map(|file| file.into_temp_path())
        })
        .await??;
        crate::state::content_store::writable_copy(self.path(), &temporary)
            .await?;
        let path = path.to_path_buf();
        tokio::task::spawn_blocking(move || {
            temporary
                .persist(&path)
                .map_err(|error| IOError::with_path(error.error, &path))
        })
        .await??;
        Ok(())
    }
}

#[derive(Debug)]
pub(crate) struct StagedDownload {
    pub(crate) path: tempfile::TempPath,
    pub(crate) size: u64,
    pub(crate) sha512: String,
}

enum FetchBody {
    Memory(Bytes),
    File(DownloadedFile),
}

/// Downloads and verifies a temporary file, which is removed when its last owner is dropped.
pub async fn fetch_file(
    url: &str,
    sha1: Option<&str>,
    download_meta: Option<&DownloadMeta>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    progress: Option<&mut FetchProgressFn<'_>>,
    staging: &Path,
) -> crate::Result<DownloadedFile> {
    let body = fetch_advanced_with_target(
        Method::GET,
        url,
        sha1,
        None,
        None,
        None,
        download_meta,
        None,
        uri_path,
        semaphore,
        exec,
        &INSECURE_REQWEST_CLIENT,
        progress,
        true,
        Some(staging),
    )
    .await?;
    match body {
        FetchBody::File(file) => Ok(file),
        FetchBody::Memory(_) => unreachable!("requested a file download"),
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn fetch_file_mirrors_in(
    mirrors: &[&str],
    sha1: Option<&str>,
    download_meta: Option<&DownloadMeta>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite> + Copy,
    mut progress: Option<&mut FetchProgressFn<'_>>,
    staging: Option<&Path>,
) -> crate::Result<DownloadedFile> {
    if mirrors.is_empty() {
        bail!(ErrorKind::InputError("no mirrors provided".to_string()));
    }
    for (index, mirror) in mirrors.iter().enumerate() {
        let body = fetch_advanced_with_target(
            Method::GET,
            mirror,
            sha1,
            None,
            None,
            None,
            download_meta,
            None,
            uri_path,
            semaphore,
            exec,
            &DOWNLOAD_REQWEST_CLIENT,
            progress.as_deref_mut(),
            true,
            staging,
        )
        .await;
        match body {
            Ok(FetchBody::File(file)) => return Ok(file),
            Ok(FetchBody::Memory(_)) => {
                unreachable!("requested a file download")
            }
            Err(error) if index + 1 == mirrors.len() => return Err(error),
            Err(_) => {}
        }
    }
    unreachable!()
}

async fn read_file_response(
    response: reqwest::Response,
    mut progress: Option<&mut FetchProgressFn<'_>>,
    staging: Option<&Path>,
) -> crate::Result<DownloadedFile> {
    use futures::StreamExt;
    let (mut file, path) = temporary_file(staging).await?;
    let total = response.content_length().unwrap_or(0);
    let mut stream = response.bytes_stream();
    let mut hasher = ContentHasher::default();
    let mut size = 0_u64;
    while let Some(chunk) =
        crate::install::control::download_step(stream.next()).await?
    {
        let chunk = chunk?;
        file.write_all(&chunk).await?;
        hasher.update(&chunk);
        size += chunk.len() as u64;
        if let Some(progress) = progress.as_mut() {
            progress(size, total).await?;
        }
    }
    file.sync_all().await?;
    drop(file);
    let hashes = hasher.finish(size);
    Ok(DownloadedFile {
        path: DownloadedFilePath::Temporary(Arc::new(path)),
        reused: false,
        size,
        sha512: hashes.sha512,
    })
}

pub(crate) async fn fetch_content_file(
    state: &crate::State,
    mirrors: &[&str],
    sha512: Option<&str>,
    sha1: Option<&str>,
    size: Option<u64>,
    download_meta: Option<&DownloadMeta>,
    progress: Option<&mut FetchProgressFn<'_>>,
) -> crate::Result<DownloadedFile> {
    let acquired = state
        .content_store
        .get_or_download_file(
            mirrors,
            sha512,
            sha1,
            size,
            download_meta,
            &state.fetch_semaphore,
            progress,
        )
        .await?;
    Ok(DownloadedFile::from_stored_file(
        acquired.stored_file,
        acquired.reused,
    ))
}

async fn read_memory_response(
    response: reqwest::Response,
    url: &str,
    loading_bar: Option<(&LoadingBarId, f64)>,
    mut progress: Option<&mut FetchProgressFn<'_>>,
) -> crate::Result<Bytes> {
    let total_size = response.content_length();
    if ((loading_bar.is_none() && progress.is_none()) || total_size.is_none())
        && crate::install::control::CURRENT_INSTALL
            .try_with(|_| ())
            .is_err()
    {
        return response.bytes().await.with_context(|| {
            format!("failed to read response body from {url}")
        });
    }
    use futures::StreamExt;
    let total_size = total_size.unwrap_or(0);
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) =
        crate::install::control::download_step(stream.next()).await?
    {
        let chunk = chunk.with_context(|| {
            format!("failed to read response body from {url}")
        })?;
        bytes.extend_from_slice(&chunk);
        if let Some((bar, total)) = loading_bar
            && total_size > 0
        {
            emit_loading(
                bar,
                chunk.len() as f64 / total_size as f64 * total,
                None,
            )?;
        }
        if let Some(progress) = progress.as_mut() {
            progress(bytes.len() as u64, total_size).await?;
        }
    }
    Ok(Bytes::from(bytes))
}

#[tracing::instrument(skip(semaphore))]
pub async fn fetch(
    url: &str,
    sha1: Option<&str>,
    download_meta: Option<&DownloadMeta>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
) -> crate::Result<Bytes> {
    fetch_advanced(
        Method::GET,
        url,
        sha1,
        None,
        None,
        download_meta,
        None,
        uri_path,
        semaphore,
        exec,
    )
    .await
}

#[tracing::instrument(skip(semaphore))]
pub async fn fetch_with_client(
    url: &str,
    sha1: Option<&str>,
    download_meta: Option<&DownloadMeta>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    client: &reqwest::Client,
) -> crate::Result<Bytes> {
    fetch_advanced_with_client(
        Method::GET,
        url,
        sha1,
        None,
        None,
        download_meta,
        None,
        uri_path,
        semaphore,
        exec,
        client,
    )
    .await
}

#[tracing::instrument(skip(json_body, semaphore))]
pub async fn fetch_json<T>(
    method: Method,
    url: &str,
    sha1: Option<&str>,
    json_body: Option<serde_json::Value>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
) -> crate::Result<T>
where
    T: DeserializeOwned,
{
    let result = fetch_advanced(
        method, url, sha1, json_body, None, None, None, uri_path, semaphore,
        exec,
    )
    .await?;
    let value = serde_json::from_slice(&result)?;
    Ok(value)
}

/// Downloads a file with retry and checksum functionality, and a specific
/// [`reqwest::Client`].
#[tracing::instrument(skip(json_body, semaphore))]
#[allow(clippy::too_many_arguments)]
pub async fn fetch_advanced(
    method: Method,
    url: &str,
    sha1: Option<&str>,
    json_body: Option<serde_json::Value>,
    header: Option<(&str, &str)>,
    download_meta: Option<&DownloadMeta>,
    loading_bar: Option<(&LoadingBarId, f64)>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
) -> crate::Result<Bytes> {
    fetch_advanced_with_client(
        method,
        url,
        sha1,
        json_body,
        header,
        download_meta,
        loading_bar,
        uri_path,
        semaphore,
        exec,
        &INSECURE_REQWEST_CLIENT,
    )
    .await
}

#[tracing::instrument(skip(body, semaphore))]
#[allow(clippy::too_many_arguments)]
pub async fn fetch_advanced_bytes(
    method: Method,
    url: &str,
    body: Bytes,
    header: Option<(&str, &str)>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
) -> crate::Result<Bytes> {
    fetch_advanced_with_client_and_progress(
        method,
        url,
        None,
        None,
        Some(body),
        header,
        None,
        None,
        uri_path,
        semaphore,
        exec,
        &INSECURE_REQWEST_CLIENT,
        None,
    )
    .await
}

#[tracing::instrument(skip(json_body, semaphore, progress))]
#[allow(clippy::too_many_arguments)]
pub async fn fetch_advanced_with_progress(
    method: Method,
    url: &str,
    sha1: Option<&str>,
    json_body: Option<serde_json::Value>,
    header: Option<(&str, &str)>,
    download_meta: Option<&DownloadMeta>,
    loading_bar: Option<(&LoadingBarId, f64)>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    progress: Option<&mut FetchProgressFn<'_>>,
) -> crate::Result<Bytes> {
    fetch_advanced_with_client_and_progress(
        method,
        url,
        sha1,
        json_body,
        None,
        header,
        download_meta,
        loading_bar,
        uri_path,
        semaphore,
        exec,
        &INSECURE_REQWEST_CLIENT,
        progress,
    )
    .await
}

/// Downloads a file with retry and checksum functionality
#[tracing::instrument(skip(json_body, semaphore))]
#[allow(clippy::too_many_arguments)]
pub async fn fetch_advanced_with_client(
    method: Method,
    url: &str,
    sha1: Option<&str>,
    json_body: Option<serde_json::Value>,
    header: Option<(&str, &str)>,
    download_meta: Option<&DownloadMeta>,
    loading_bar: Option<(&LoadingBarId, f64)>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    client: &reqwest::Client,
) -> crate::Result<Bytes> {
    fetch_advanced_with_client_and_progress(
        method,
        url,
        sha1,
        json_body,
        None,
        header,
        download_meta,
        loading_bar,
        uri_path,
        semaphore,
        exec,
        client,
        None,
    )
    .await
}

#[tracing::instrument(skip(
    json_body, bytes_body, semaphore, client, progress
))]
#[allow(clippy::too_many_arguments)]
async fn fetch_advanced_with_client_and_progress(
    method: Method,
    url: &str,
    sha1: Option<&str>,
    json_body: Option<serde_json::Value>,
    bytes_body: Option<Bytes>,
    header: Option<(&str, &str)>,
    download_meta: Option<&DownloadMeta>,
    loading_bar: Option<(&LoadingBarId, f64)>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    client: &reqwest::Client,
    progress: Option<&mut FetchProgressFn<'_>>,
) -> crate::Result<Bytes> {
    let body = fetch_advanced_with_target(
        method,
        url,
        sha1,
        json_body,
        bytes_body,
        header,
        download_meta,
        loading_bar,
        uri_path,
        semaphore,
        exec,
        client,
        progress,
        false,
        None,
    )
    .await?;
    match body {
        FetchBody::Memory(bytes) => Ok(bytes),
        FetchBody::File(_) => unreachable!("requested an in-memory response"),
    }
}

async fn fetch_advanced_with_target(
    method: Method,
    url: &str,
    sha1: Option<&str>,
    json_body: Option<serde_json::Value>,
    bytes_body: Option<Bytes>,
    header: Option<(&str, &str)>,
    download_meta: Option<&DownloadMeta>,
    loading_bar: Option<(&LoadingBarId, f64)>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    client: &reqwest::Client,
    mut progress: Option<&mut FetchProgressFn<'_>>,
    to_file: bool,
    file_staging: Option<&Path>,
) -> crate::Result<FetchBody> {
    let _permit =
        crate::install::control::download_step(semaphore.0.acquire()).await??;

    let is_api_url = url.starts_with(env!("MODRINTH_API_URL"))
        || url.starts_with(env!("MODRINTH_API_URL_V3"));
    let fence_key = if is_api_url { uri_path } else { None };

    let creds = if header
        .as_ref()
        .is_none_or(|x| &*x.0.to_lowercase() != "authorization")
        && (url.starts_with("https://cdn.modrinth.com") || is_api_url)
    {
        crate::state::ModrinthCredentials::get_active(exec).await?
    } else {
        None
    };

    let download_meta_header = download_meta
        .map(|m| (DOWNLOAD_META_HEADER.to_string(), m.to_header_value()));

    let relay_url = cdn_relay_url(&method, url);
    let mut via_relay =
        relay_url.is_some() && still_unreachable(&CDN_UNREACHABLE);

    for attempt in 1..=(FETCH_ATTEMPTS + 1) {
        if is_api_url {
            crate::install::control::download_step(GLOBAL_API_RATE_LIMIT.wait_turn())
                .await??;
        }

        if let Some(fence_key) = fence_key
            && GLOBAL_FETCH_FENCE.is_blocked(fence_key)
        {
            bail!(ErrorKind::ApiIsDownError(
                GLOBAL_FETCH_FENCE.latest_block_minutes(),
            ));
        }

        let target = match (&relay_url, via_relay) {
            (Some(relay), true) => relay.as_str(),
            _ => url,
        };
        let mut req = client.request(method.clone(), target);

        if let Some(body) = &json_body {
            req = req.json(body);
        } else if let Some(body) = bytes_body.clone() {
            req = req.body(body);
        }

        if let Some(header) = header {
            req = req.header(header.0, header.1);
        }

        if let Some(ref creds) = creds
            && !via_relay
        {
            req = req.header("Authorization", &creds.session);
        }

        if let Some((name, value)) = &download_meta_header {
            tracing::debug!("Sending download analytics: {value}");
            req = req.header(name.as_str(), value.as_str());
        }

        // The CurseForge website serves the files whose authors keep them
        // off third-party launchers, through the same address the browser's
        // download button goes through. Cloudflare guards it and scores the
        // launcher's own user agent as a bot, so the request carries the
        // browser's instead; anything else stops at the challenge page
        // before a byte of the file is asked for.
        if url.starts_with(CURSEFORGE_SITE_DOWNLOAD_PREFIX) {
            req = req
                .header(
                    reqwest::header::USER_AGENT,
                    CURSEFORGE_BROWSER_USER_AGENT,
                )
                .header(reqwest::header::REFERER, CURSEFORGE_SITE_REFERER);
        }

        let result = crate::install::control::download_step(req.send()).await?;
        match result {
            Ok(resp) => {
                if is_api_url {
                    *API_UNREACHABLE.lock() = None;
                }
                if is_api_url
                    && let Some(error) =
                        GLOBAL_API_RATE_LIMIT.handle_response(&resp)
                {
                    return Err(error.into());
                }

                if resp.status().is_server_error() {
                    if let Some(fence_key) = fence_key {
                        GLOBAL_FETCH_FENCE.record_fail(fence_key);
                    }

                    if attempt <= FETCH_ATTEMPTS {
                        continue;
                    }
                }

                if resp.status().is_client_error()
                    || resp.status().is_server_error()
                {
                    let status = resp.status();
                    let backup_error = resp.error_for_status_ref().unwrap_err();
                    if let Ok(mut error) = resp.json::<LabrinthError>().await {
                        error.status = Some(status.as_u16());
                        error.method = Some(method.as_str().to_string());
                        error.url = Some(url.to_string());
                        error.route = uri_path.map(str::to_string);
                        return Err(error.into());
                    }
                    return Err(backup_error.into());
                }

                let bytes = if to_file {
                    read_file_response(
                        resp,
                        progress.as_deref_mut(),
                        file_staging,
                    )
                    .await
                    .map(FetchBody::File)
                } else {
                    read_memory_response(
                        resp,
                        url,
                        loading_bar,
                        progress.as_deref_mut(),
                    )
                    .await
                    .map(FetchBody::Memory)
                };

                if let Ok(bytes) = bytes {
                    if let Some(sha1) = sha1 {
                        let hash = match &bytes {
                            FetchBody::Memory(bytes) => {
                                sha1_async(bytes.clone()).await?
                            }
                            FetchBody::File(file) => {
                                sha1_file_async(file.path()).await?.1
                            }
                        };
                        if &*hash != sha1 {
                            if attempt <= FETCH_ATTEMPTS {
                                continue;
                            } else {
                                bail!(ErrorKind::HashError(
                                    sha1.to_string(),
                                    hash,
                                ));
                            }
                        }
                    }

                    tracing::trace!("Done downloading URL {url}");

                    if let Some(fence_key) = fence_key {
                        GLOBAL_FETCH_FENCE.record_ok(fence_key);
                    }

                    return Ok(bytes);
                } else if attempt <= FETCH_ATTEMPTS {
                    continue;
                } else {
                    bytes?;
                }
            }
            Err(err) if err.is_connect() || err.is_timeout() => {
                if relay_url.is_some()
                    && !via_relay
                    && attempt <= FETCH_ATTEMPTS
                {
                    tracing::warn!(
                        "cdn.modrinth.com is unreachable, using the relay: {err}"
                    );
                    *CDN_UNREACHABLE.lock() = Some(Instant::now());
                    via_relay = true;
                    continue;
                }
                if is_api_url {
                    // Against a blocked API every retry is one more full
                    // connect timeout the page sits through. Once it failed
                    // to connect, the next request tries once and reports.
                    let known = still_unreachable(&API_UNREACHABLE);
                    *API_UNREACHABLE.lock() = Some(Instant::now());
                    if known || attempt > FETCH_ATTEMPTS {
                        return Err(err.into());
                    }
                    continue;
                }
                if attempt <= FETCH_ATTEMPTS {
                    continue;
                }
                return Err(err.into());
            }
            Err(_) if attempt <= FETCH_ATTEMPTS => continue,
            Err(err) => {
                return Err(err.into());
            }
        }
    }

    unreachable!()
}

/// Downloads a file from specified mirrors
#[tracing::instrument(skip(semaphore))]
pub async fn fetch_mirrors(
    mirrors: &[&str],
    sha1: Option<&str>,
    download_meta: Option<&DownloadMeta>,
    uri_path: Option<&'static str>,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite> + Copy,
) -> crate::Result<Bytes> {
    if mirrors.is_empty() {
        bail!(ErrorKind::InputError("no mirrors provided".to_string()));
    }

    for (index, mirror) in mirrors.iter().enumerate() {
        let result = fetch_with_client(
            mirror,
            sha1,
            download_meta,
            uri_path,
            semaphore,
            exec,
            &DOWNLOAD_REQWEST_CLIENT,
        )
        .await;

        if result.is_ok() || (result.is_err() && index == (mirrors.len() - 1)) {
            return result;
        }
    }

    unreachable!()
}

/// Posts a JSON to a URL
#[tracing::instrument(skip(json_body, semaphore))]
pub async fn post_json(
    url: &str,
    json_body: serde_json::Value,
    semaphore: &FetchSemaphore,
    exec: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
) -> crate::Result<()> {
    let _permit = semaphore.0.acquire().await?;

    let mut req = INSECURE_REQWEST_CLIENT.post(url).json(&json_body);

    if let Some(creds) =
        crate::state::ModrinthCredentials::get_active(exec).await?
    {
        req = req.header("Authorization", &creds.session);
    }

    req.send().await?.error_for_status()?;
    Ok(())
}

pub async fn read_json<T>(
    path: &Path,
    semaphore: &IoSemaphore,
) -> crate::Result<T>
where
    T: DeserializeOwned,
{
    let _permit = semaphore.0.acquire().await?;

    let json = io::read(path).await?;
    let json = serde_json::from_slice::<T>(&json)?;

    Ok(json)
}

#[tracing::instrument(skip(bytes, semaphore))]
pub async fn write(
    path: &Path,
    bytes: &[u8],
    semaphore: &IoSemaphore,
) -> crate::Result<()> {
    let _permit = semaphore.0.acquire().await?;

    if let Some(parent) = path.parent() {
        io::create_dir_all(parent).await?;
    }

    let mut file = File::create(path)
        .await
        .map_err(|e| IOError::with_path(e, path))?;
    file.write_all(bytes)
        .await
        .map_err(|e| IOError::with_path(e, path))?;
    tracing::trace!("Done writing file {}", path.display());
    Ok(())
}

pub async fn copy(
    src: impl AsRef<Path>,
    dest: impl AsRef<Path>,
    semaphore: &IoSemaphore,
) -> crate::Result<()> {
    let src: &Path = src.as_ref();
    let dest = dest.as_ref();

    let _permit = semaphore.0.acquire().await?;

    if let Some(parent) = dest.parent() {
        io::create_dir_all(parent).await?;
    }

    io::copy(src, dest).await?;
    tracing::trace!(
        "Done copying file {} to {}",
        src.display(),
        dest.display()
    );
    Ok(())
}

pub async fn sha1_async(bytes: Bytes) -> crate::Result<String> {
    let hash = tokio::task::spawn_blocking(move || {
        sha1_smol::Sha1::from(bytes).hexdigest()
    })
    .await?;

    Ok(hash)
}

pub async fn sha1_file_async(
    path: impl AsRef<Path>,
) -> crate::Result<(u64, String)> {
    sha1_file_async_with_progress(path, |_, _| Ok(())).await
}

pub async fn sha1_file_async_with_progress(
    path: impl AsRef<Path>,
    mut progress: impl FnMut(u64, u64) -> crate::Result<()>,
) -> crate::Result<(u64, String)> {
    let path = path.as_ref();
    // Local files can be multi-gigabyte .mrpacks, so hash them without materializing bytes.
    let mut file = File::open(path)
        .await
        .map_err(|e| IOError::with_path(e, path))?;
    let total = file
        .metadata()
        .await
        .map_err(|e| IOError::with_path(e, path))?
        .len();
    let mut hasher = sha1_smol::Sha1::new();
    let mut size = 0;
    let mut buffer = vec![0; 262144];

    loop {
        let bytes_read = file
            .read(&mut buffer)
            .await
            .map_err(|e| IOError::with_path(e, path))?;
        if bytes_read == 0 {
            break;
        }

        hasher.update(&buffer[..bytes_read]);
        size += bytes_read as u64;
        progress(size, total)?;
    }

    Ok((size, hasher.digest().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{TimeDelta, Utc};

    #[test]
    fn test_fence_block_after_4_fails() {
        // Update tests if the FenceInner constants change

        let mut fence = FenceInner::new();

        fence.record_fail();
        assert!(!fence.is_blocked());

        fence.record_fail();
        assert!(!fence.is_blocked());

        fence.record_fail();
        assert!(!fence.is_blocked());

        fence.record_fail();
        assert!(fence.is_blocked());
    }

    #[test]
    fn test_fetch_fence_keys_are_independent() {
        let fence = FetchFence {
            inner: Mutex::new(HashMap::new()),
        };

        for _ in 0..FenceInner::FAILURE_THRESHOLD {
            fence.record_fail("/v3/version_file/:sha1/update");
        }

        assert!(fence.is_blocked("/v3/version_file/:sha1/update"));
        assert!(!fence.is_blocked("/v3/project/:id"));
    }

    #[test]
    fn test_fetch_fence_latest_block_minutes() {
        let fence = FetchFence {
            inner: Mutex::new(HashMap::new()),
        };

        {
            let mut inner = fence.inner.lock();
            inner.insert("/expired", FenceInner::new());
            inner.get_mut("/expired").unwrap().block_until =
                Some(Utc::now() - TimeDelta::minutes(1));
            inner.insert("/short", FenceInner::new());
            inner.get_mut("/short").unwrap().block_until =
                Some(Utc::now() + TimeDelta::seconds(61));
            inner.insert("/long", FenceInner::new());
            inner.get_mut("/long").unwrap().block_until =
                Some(Utc::now() + TimeDelta::seconds(140));
        }

        assert_eq!(fence.latest_block_minutes(), 3);
    }

    #[test]
    fn test_fence_block_after_4_fails_with_oks() {
        // Update tests if the FenceInner constants change

        let mut fence = FenceInner::new();

        fence.record_fail();
        assert!(!fence.is_blocked());

        fence.record_fail();
        assert!(!fence.is_blocked());

        fence.record_ok();
        assert!(!fence.is_blocked());

        fence.record_fail();
        assert!(!fence.is_blocked());

        fence.record_fail();
        assert!(fence.is_blocked());
    }

    #[test]
    fn test_fence_not_blocked_after_fails_expire() {
        // Update tests if the FenceInner constants change

        let mut fence = FenceInner::new();

        fence.record_fail();
        assert!(!fence.is_blocked());

        fence.record_fail();
        assert!(!fence.is_blocked());

        fence.prune(Utc::now() + TimeDelta::seconds(60 * 3 + 55)); // Should prune all failures

        fence.record_fail();
        assert!(!fence.is_blocked());

        fence.record_fail();
        assert!(!fence.is_blocked());

        fence.record_fail();
        assert!(!fence.is_blocked());

        fence.record_fail();
        assert!(fence.is_blocked());
    }

    #[test]
    fn test_fence_trigger_block_windows() {
        // brute force flukes
        for i in 0..128 {
            let mut fence = FenceInner::new();

            fence.trigger_block();
            assert!(fence.is_blocked(), "Should be blocked (attempt {i})");

            let block_until = fence.block_until.unwrap();
            assert!(
                block_until > Utc::now() + TimeDelta::seconds(60 + 55),
                "Should be more than 2 minutes (with some leeway) (attempt {i})"
            ); // more than 2 minutes (with some leeway)
            assert!(
                block_until < Utc::now() + TimeDelta::seconds(60 * 5),
                "Should be less than 5 minutes (attempt {i})"
            ); // less than 5 minutes

            fence.block_until = None;

            fence.trigger_block();
            let block_until = fence.block_until.unwrap();
            assert!(
                block_until > Utc::now() + TimeDelta::seconds(60 * 3 + 55),
                "Should be more than 4 minutes (with some leeway) (attempt {i})"
            ); // more than 4 minutes (with some leeway)
            assert!(
                block_until < Utc::now() + TimeDelta::seconds(60 * 10),
                "Should be less than 10 minutes (attempt {i})"
            ); // less than 10 minutes

            fence.block_until = None;

            fence.trigger_block();
            let block_until = fence.block_until.unwrap();
            assert!(
                block_until > Utc::now() + TimeDelta::seconds(60 * 5 + 55),
                "Should be more than 6 minutes (with some leeway) (attempt {i})"
            ); // more than 6 minutes (with some leeway)
            assert!(
                block_until < Utc::now() + TimeDelta::seconds(60 * 15),
                "Should be less than 15 minutes (attempt {i})"
            ); // less than 15 minutes
        }
    }
}
