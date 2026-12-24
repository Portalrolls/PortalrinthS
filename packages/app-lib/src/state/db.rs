use crate::ErrorKind;
use crate::state::DirectoryInfo;
use sqlx::migrate::Migrator;
use sqlx::sqlite::{
    SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions,
};
use sqlx::{Pool, Sqlite};
use std::collections::{BTreeMap, HashSet};
use std::path::Path;
use std::time::Duration;

static MIGRATOR: Migrator = sqlx::migrate!();

pub(crate) async fn connect(
    app_identifier: &str,
) -> crate::Result<Pool<Sqlite>> {
    let settings_dir = DirectoryInfo::initial_settings_dir_path(app_identifier)
        .ok_or(ErrorKind::FSError(
            "could not find valid config dir".to_string(),
        ))?;

    crate::util::io::create_dir_all(&settings_dir).await?;

    let db_path = settings_dir.join("app.db");
    tracing::debug!(path = %db_path.display(), "Opening app database");

    connect_app_db(&db_path).await
}

async fn connect_app_db(db_path: &Path) -> crate::Result<Pool<Sqlite>> {
    if let Err(err) =
        super::db_backup::maybe_backup_existing_app_db(db_path).await
    {
        tracing::warn!(
            "Continuing without a pre-migration app database backup: {err}"
        );
    }
    open_migrated_app_db(db_path).await
}

async fn open_migrated_app_db(db_path: &Path) -> crate::Result<Pool<Sqlite>> {
    let pool = open_app_db_pool(db_path).await?;

    if let Err(err) = stale_data_cleanup(&pool).await {
        tracing::warn!(
            "Failed to clean up stale data from state database before migrations: {err}"
        );
    }

    run_migrations(&pool).await?;
    record_current_app_version(&pool).await?;

    if let Err(err) = stale_data_cleanup(&pool).await {
        tracing::warn!(
            "Failed to clean up stale data from state database: {err}"
        );
    }

    Ok(pool)
}

/// Applies the embedded migrations, refusing to start on a set that cannot be
/// applied safely.
///
/// sqlx keys applied migrations by version alone, so two files sharing a
/// version make it compare a stored checksum against the other file's contents
/// and refuse with "previously applied but has been modified" — leaving a
/// launcher that will not open and an error naming a number rather than the two
/// files behind it. Portalrinth adds migrations alongside upstream's, which is
/// exactly how a version gets used twice; this checks before anything runs and
/// says which files collided.
async fn run_migrations(pool: &Pool<Sqlite>) -> crate::Result<()> {
    if let Some(problem) = duplicate_migration_versions(&MIGRATOR) {
        return Err(anyhow::anyhow!(format!(
            "Refusing to migrate the state database: {problem}. Renumber the \
             migration that has not shipped yet — the one already applied on \
             installs cannot move."
        )));
    }

    // Editions share one app.db: the admin build ships migrations the regular
    // build does not, so a database that just moved between them carries
    // versions this binary has never heard of. sqlx would refuse to start with
    // "previously applied but is missing in the resolved migrations"; instead
    // the other edition's features are simply not here while its tables and
    // data stay put — installing that edition again picks up where it left off.
    let migrator = tolerant_migrator();
    if let Err(err) = carry_over_renamed_interface_font(pool).await {
        tracing::warn!("Could not carry over the renamed interface-font migration record: {err}");
    }
    if let Err(err) = report_edition_migrations(pool, &migrator).await {
        tracing::warn!(
            "Could not inspect applied migrations before migrating: {err}"
        );
    }

    migrator.run(pool).await.inspect_err(|err| {
        tracing::error!(
            "Failed to apply migrations to the state database: {err}. A copy of \
             the database from before this launch is kept next to it."
        );
    })?;

    Ok(())
}

/// The same embedded migration set, but a database carrying versions from
/// another edition starts instead of refusing to.
fn tolerant_migrator() -> Migrator {
    Migrator {
        migrations: MIGRATOR.migrations.clone(),
        ignore_missing: true,
        locking: MIGRATOR.locking,
        no_tx: MIGRATOR.no_tx,
        create_schemas: MIGRATOR.create_schemas.clone(),
        table_name: MIGRATOR.table_name.clone(),
    }
}

/// The first 0.25.1 build shipped our interface-font migration renamed to
/// upstream's earlier number (20261027120000); the fixed build ships it under
/// our original 20261108120000 again. Installs that ran the renamed one have
/// the `interface_font` column created and 20261027120000 recorded - applying
/// 20261108120000 on top would add the column a second time and refuse to
/// start. Carrying the record over (version, description, and the checksum of
/// the migration this binary actually ships) makes that database identical to
/// one that always knew the original number.
async fn carry_over_renamed_interface_font(pool: &Pool<Sqlite>) -> crate::Result<()> {
    const RENAMED_VERSION: i64 = 20261027120000;
    const ORIGINAL_VERSION: i64 = 20261108120000;

    let renamed_recorded = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM _sqlx_migrations WHERE version = ?",
    )
    .bind(RENAMED_VERSION)
    .fetch_one(pool)
    .await?;
    if renamed_recorded == 0 {
        return Ok(());
    }
    let original_recorded = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM _sqlx_migrations WHERE version = ?",
    )
    .bind(ORIGINAL_VERSION)
    .fetch_one(pool)
    .await?;
    if original_recorded > 0 {
        tracing::warn!(
            "The database records both the renamed and the original interface-font \
             migration; leaving both records in place"
        );
        return Ok(());
    }

    let Some(original) = MIGRATOR
        .iter()
        .find(|migration| migration.version == ORIGINAL_VERSION)
    else {
        tracing::warn!(
            "The database carries the renamed interface-font record, but this \
             build has no {ORIGINAL_VERSION} migration; leaving the record alone"
        );
        return Ok(());
    };
    sqlx::query(
        "UPDATE _sqlx_migrations SET version = ?, description = ?, checksum = ? \
         WHERE version = ?",
    )
    .bind(ORIGINAL_VERSION)
    .bind(original.description.to_string())
    .bind(original.checksum.to_vec())
    .bind(RENAMED_VERSION)
    .execute(pool)
    .await?;
    tracing::info!(
        "Carried over the interface-font migration record {RENAMED_VERSION} -> {ORIGINAL_VERSION}"
    );

    Ok(())
}

/// Logs the versions another edition applied that this build does not know.
async fn report_edition_migrations(
    pool: &Pool<Sqlite>,
    migrator: &Migrator,
) -> crate::Result<()> {
    let applied: Vec<i64> =
        sqlx::query_scalar::<_, i64>("SELECT version FROM _sqlx_migrations")
            .fetch_all(pool)
            .await?;
    let known: HashSet<i64> = migrator.iter().map(|m| m.version).collect();
    let foreign: Vec<String> = applied
        .into_iter()
        .filter(|version| !known.contains(version))
        .map(|version| version.to_string())
        .collect();
    if !foreign.is_empty() {
        tracing::warn!(
            "The state database carries migrations from another edition ({}). Their \
             features are not part of this build and stay off, but the data is kept \
             and comes back when the other edition is installed again.",
            foreign.join(", ")
        );
    }

    Ok(())
}

/// The first version used by more than one migration, described by name.
fn duplicate_migration_versions(migrator: &Migrator) -> Option<String> {
    let mut by_version: BTreeMap<i64, Vec<&str>> = BTreeMap::new();
    for migration in migrator.iter() {
        by_version
            .entry(migration.version)
            .or_default()
            .push(migration.description.as_ref());
    }

    by_version.into_iter().find_map(|(version, names)| {
        (names.len() > 1).then(|| {
            format!("version {version} is used by {}", names.join(" and "))
        })
    })
}

async fn open_app_db_pool(db_path: &Path) -> crate::Result<Pool<Sqlite>> {
    let conn_options = SqliteConnectOptions::new()
        .filename(db_path)
        .busy_timeout(Duration::from_secs(30))
        .journal_mode(SqliteJournalMode::Wal)
        .optimize_on_close(true, None)
        .create_if_missing(true);

    Ok(SqlitePoolOptions::new()
        .max_connections(10)
        .min_connections(1)
        .idle_timeout(Duration::from_secs(120))
        .connect_with(conn_options)
        .await?)
}

async fn record_current_app_version(pool: &Pool<Sqlite>) -> crate::Result<()> {
    let previous_version = sqlx::query_scalar!(
        "SELECT value FROM app_metadata WHERE key = 'app_version'"
    )
    .fetch_optional(pool)
    .await?;
    let already_used_sync_update = previous_version
        .as_deref()
        .and_then(|version| {
            let mut parts = version.split('.');
            Some((
                parts.next()?.parse::<u64>().ok()?,
                parts.next()?.parse::<u64>().ok()?,
            ))
        })
        .is_some_and(|version| version >= (0, 20));

    if env!("CARGO_PKG_VERSION").starts_with("0.20.")
        && already_used_sync_update
    {
        let mut settings = super::Settings::get(pool).await?;
        if settings.pending_update_toast_for_version.is_some() {
            settings.pending_update_toast_for_version = None;
            settings.update(pool).await?;
        }
    }

    sqlx::query!(
        "
		INSERT INTO app_metadata (key, value, updated_at)
		VALUES ('app_version', ?, unixepoch())
		ON CONFLICT(key) DO UPDATE SET
			value = excluded.value,
			updated_at = excluded.updated_at
		",
        env!("CARGO_PKG_VERSION"),
    )
    .execute(pool)
    .await?;

    Ok(())
}

/// Cleans up data from the database that is no longer referenced, but must be
/// kept around for a little while to allow users to recover from accidental
/// deletions.
async fn stale_data_cleanup(pool: &Pool<Sqlite>) -> crate::Result<()> {
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;

    let has_skin_tables = sqlx::query!(
		"SELECT COUNT(*) AS \"count!: i64\" FROM sqlite_master WHERE type = 'table' AND name IN ('custom_minecraft_skins', 'minecraft_users')",
	)
	.fetch_one(&mut *tx)
	.await?
	.count == 2;

    if has_skin_tables {
        sqlx::query!(
			"DELETE FROM custom_minecraft_skins WHERE minecraft_user_uuid NOT IN (SELECT uuid FROM minecraft_users)"
		)
		.execute(&mut *tx)
		.await?;
    }

    tx.commit().await?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A duplicate version is invisible until a launcher that already ran the
    /// first one meets the second, which is a shipped release later. Catching it
    /// here costs nothing and is the whole reason the check above exists.
    #[test]
    fn every_migration_has_its_own_version() {
        assert_eq!(duplicate_migration_versions(&MIGRATOR), None);
    }

    /// Version numbers are timestamps, and sqlx applies them in order. A new
    /// migration numbered below one that is already applied would simply never
    /// run on an existing install.
    #[test]
    fn migrations_are_ordered_by_version() {
        let versions: Vec<i64> =
            MIGRATOR.iter().map(|migration| migration.version).collect();
        let mut sorted = versions.clone();
        sorted.sort_unstable();
        assert_eq!(versions, sorted);
    }

    /// A database migrated by another edition carries versions this binary has
    /// never seen. Startup must not refuse — the other edition's features are
    /// simply absent while its tables and data stay put.
    #[tokio::test]
    async fn foreign_edition_migrations_do_not_stop_startup() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("in-memory database should open");
        sqlx::query(
            "CREATE TABLE _sqlx_migrations (version BIGINT PRIMARY KEY, description TEXT, \
             installed_on TIMESTAMP DEFAULT CURRENT_TIMESTAMP, success BOOLEAN, \
             checksum BLOB, execution_time BIGINT)",
        )
        .execute(&pool)
        .await
        .expect("migration table should exist");
        // A version this binary has never resolved: whatever the other edition
        // shipped, it is not part of this build's migration set. A version the
        // build DOES resolve would fail on a checksum comparison instead, which
        // is a different (and real) mistake.
        let foreign_version =
            MIGRATOR.iter().map(|migration| migration.version).max().unwrap_or(0) + 1;
        sqlx::query(
            "INSERT INTO _sqlx_migrations (version, description, success, checksum, \
             execution_time) VALUES (?, 'another-edition', true, x'00', 0)",
        )
        .bind(foreign_version)
        .execute(&pool)
        .await
        .expect("foreign migration should be recorded");

        tolerant_migrator()
            .run(&pool)
            .await
            .expect("migrations should apply next to a foreign edition's entry");
    }

    /// Every migration has to apply on top of the ones before it. Two files
    /// adding the same column pass both checks above and still stop every
    /// launcher at startup, so the whole chain is run on an empty database.
    #[tokio::test]
    async fn every_migration_applies_to_a_fresh_database() {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("in-memory database should open");
        MIGRATOR
            .run(&pool)
            .await
            .expect("every migration should apply to a fresh database");
    }
}
