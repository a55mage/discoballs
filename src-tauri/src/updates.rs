//! In-app updates: asks GitHub for the latest release, downloads the signed package, installs it and
//! opens the new version. The signature is checked against the public key in `tauri.conf.json`, so a
//! package that was not built by the release workflow is never installed.

use serde::Serialize;
use std::path::Path;
use std::sync::{Mutex, RwLock, RwLockReadGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// The update found by the last check, waiting for the user to install it.
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AvailableUpdate {
    version: String,
    notes: String,
    /// False when the app runs from a place that cannot be written, such as its disk image.
    can_install: bool,
}

#[derive(Clone, Serialize)]
struct UpdateProgress {
    downloaded: u64,
    total: Option<u64>,
}

/// Held (shared) while a music file is written; the installer takes it for itself, so the restart
/// never cuts a song in half.
static MUSIC_WRITES: RwLock<()> = RwLock::new(());

pub fn writing_music() -> RwLockReadGuard<'static, ()> {
    MUSIC_WRITES.read().unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle, pending: State<'_, PendingUpdate>) -> Result<Option<AvailableUpdate>, String> {
    let found = app
        .updater_builder()
        .timeout(Duration::from_secs(20))
        // Also used by the download, which has no overall limit but must not hang forever.
        .configure_client(|client| client.read_timeout(Duration::from_secs(30)))
        .build()
        .map_err(describe_error)?
        .check()
        .await
        .map_err(describe_error)?;
    let available = found.as_ref().map(|update| AvailableUpdate {
        version: update.version.clone(),
        notes: update.body.clone().unwrap_or_default(),
        can_install: !runs_from_read_only_place(),
    });
    set_pending(&pending, found);
    Ok(available)
}

/// Downloads and installs the update found by `check_for_update`, then opens the new version. It only
/// returns when something goes wrong; the update stays ready for another try.
#[tauri::command]
pub async fn install_update(app: AppHandle, pending: State<'_, PendingUpdate>) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .ok()
        .and_then(|mut pending| pending.take())
        .ok_or("Check for updates again before installing.")?;
    if let Err(error) = download_and_install(&app, &update).await {
        set_pending(&pending, Some(update));
        return Err(error);
    }
    app.restart()
}

async fn download_and_install(app: &AppHandle, update: &Update) -> Result<(), String> {
    let mut downloaded = 0u64;
    let mut last_sent = None::<Instant>;
    let package = update
        .download(
            |chunk, total| {
                downloaded += chunk as u64;
                if last_sent.is_none_or(|sent| sent.elapsed() >= Duration::from_millis(120)) || Some(downloaded) == total {
                    last_sent = Some(Instant::now());
                    let _ = app.emit("update-progress", UpdateProgress { downloaded, total });
                }
            },
            || {},
        )
        .await
        .map_err(describe_error)?;

    let update = update.clone();
    tokio::task::spawn_blocking(move || {
        let no_writes = MUSIC_WRITES.write().unwrap_or_else(|poisoned| poisoned.into_inner());
        // On Windows this starts the installer and closes the app.
        update.install(package).map_err(describe_error)?;
        // Installed: nothing may start writing before the restart.
        std::mem::forget(no_writes);
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}

fn set_pending(pending: &PendingUpdate, update: Option<Update>) {
    if let Ok(mut pending) = pending.0.lock() {
        *pending = update;
    }
}

fn describe_error(error: Error) -> String {
    match error {
        Error::Reqwest(_) | Error::Network(_) => "The update server can't be reached. Check your connection and try again.".into(),
        Error::ReleaseNotFound => "Update information isn't available right now. Try again later.".into(),
        Error::TargetNotFound(_) | Error::TargetsNotFound(_) | Error::UnsupportedOs | Error::UnsupportedArch => {
            "The new version has no automatic update for this system.".into()
        }
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) | Error::SignedVersionMismatch { .. } | Error::MissingSignedVersion => {
            "The downloaded update isn't signed by DiscoBalls, so it was not installed.".into()
        }
        other => format!("The update could not be installed: {other}"),
    }
}

/// macOS: opened from the disk image, or from a quarantined folder (then macOS runs a read-only copy).
fn runs_from_read_only_place() -> bool {
    cfg!(target_os = "macos") && std::env::current_exe().is_ok_and(|exe| is_read_only_app(&exe))
}

fn is_read_only_app(exe: &Path) -> bool {
    if exe.components().any(|part| part.as_os_str() == "AppTranslocation") {
        return true;
    }
    if !exe.starts_with("/Volumes") {
        return false;
    }
    let Some(folder) = exe.ancestors().find(|path| path.extension().is_some_and(|ext| ext == "app")).and_then(Path::parent) else {
        return false;
    };
    let probe = folder.join(format!(".discoballs-{}", std::process::id()));
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&probe) {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            false
        }
        Err(error) => error.kind() == std::io::ErrorKind::ReadOnlyFilesystem,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_quarantined_copy_cannot_be_updated_in_place() {
        assert!(is_read_only_app(Path::new(
            "/private/var/folders/x/T/AppTranslocation/1234/d/DiscoBalls.app/Contents/MacOS/musicmanager"
        )));
        assert!(!is_read_only_app(Path::new("/Applications/DiscoBalls.app/Contents/MacOS/musicmanager")));
    }

    #[test]
    fn the_installer_waits_for_a_file_being_written() {
        let writing = writing_music();
        assert!(MUSIC_WRITES.try_write().is_err());
        drop(writing);
        assert!(MUSIC_WRITES.try_write().is_ok());
    }
}
