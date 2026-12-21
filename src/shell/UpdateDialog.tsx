import { useMemo } from "react";
import { installUpdate } from "../actions/updates";
import { getDraftChanges } from "../domain/matches";
import { parseReleaseNotes } from "../domain/releaseNotes";
import { useLibraryStore } from "../store/libraryStore";
import { useTagEditorStore } from "../store/tagEditorStore";
import { useUpdateStore } from "../store/updateStore";
import { Button, Dialog, cx } from "../ui";
import { openExternalLink } from "../utils/external";
import { APP_VERSION } from "../version";

const DOWNLOAD_PAGE = "https://github.com/a55mage/discoballs/releases/latest";

const toMegabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1);

/** What the new version brings, and the button that installs it and restarts the app. */
export function UpdateDialog() {
  const { update, status, progress, error, isDialogOpen, setDialogOpen } = useUpdateStore();
  const saved = useLibraryStore((state) => state.tracks.find((track) => track.id === state.selectedTrackId) ?? null);
  const draft = useTagEditorStore((state) => state.trackDraft);
  const notes = useMemo(() => parseReleaseNotes(update?.notes ?? ""), [update]);
  if (!update) {
    return null;
  }
  const isInstalling = status === "installing";
  const hasUnsavedTags = getDraftChanges(saved, draft).length > 0;
  // Once it starts, the window stays until the app restarts: nothing new can be edited meanwhile.
  const close = () => {
    if (!isInstalling) setDialogOpen(false);
  };
  const share = progress?.total ? Math.min(1, progress.downloaded / progress.total) : null;

  return (
    <Dialog
      open={isDialogOpen}
      onClose={close}
      title={`DiscoBalls ${update.version}`}
      footer={
        <>
          <Button variant="ghost" disabled={isInstalling} onClick={close}>Later</Button>
          {update.canInstall && !error ? null : (
            <Button variant={update.canInstall ? "secondary" : "primary"} onClick={() => void openExternalLink(DOWNLOAD_PAGE)}>Open the download page</Button>
          )}
          {update.canInstall ? (
            <Button variant="primary" disabled={isInstalling} onClick={() => void installUpdate()}>
              {isInstalling ? "Updating…" : error ? "Try again" : "Update and restart"}
            </Button>
          ) : null}
        </>
      }
    >
      <p className="upd__intro">A new version is available. You have {APP_VERSION}.</p>
      {notes.length ? (
        <div className="upd__notes" tabIndex={0} role="region" aria-label="What's new">
          {notes.map((block, index) =>
            block.kind === "heading" ? (
              <h3 key={index}>{block.text}</h3>
            ) : block.kind === "list" ? (
              <ul key={index}>{block.items.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul>
            ) : (
              <p key={index}>{block.text}</p>
            )
          )}
        </div>
      ) : null}
      {isInstalling ? (
        <div className="upd__progress">
          <div
            className={cx("upd__bar", share === null && "is-counting")}
            role="progressbar"
            aria-label="Downloading the update"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={share === null ? undefined : Math.floor(share * 100)}
          >
            <span style={share === null ? undefined : { transform: `scaleX(${share})` }} />
          </div>
          <p>
            {share === 1
              ? "Installing, the app is about to restart…"
              : progress?.total
                ? `Downloading ${toMegabytes(progress.downloaded)} of ${toMegabytes(progress.total)} MB`
                : "Downloading…"}
          </p>
        </div>
      ) : error ? (
        <p className="upd__error" role="alert">{error}</p>
      ) : !update.canInstall ? (
        <p className="upd__intro">To update from here, move DiscoBalls to the Applications folder and open it from there.</p>
      ) : hasUnsavedTags ? (
        <p className="upd__intro">The Tag Editor has changes you have not saved: they are lost when the app restarts.</p>
      ) : null}
    </Dialog>
  );
}
