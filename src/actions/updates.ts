import { adapter } from "../api";
import { useUiStore } from "../store/uiStore";
import { useUpdateStore } from "../store/updateStore";
import { formatError } from "../utils/common";
import { APP_VERSION } from "../version";

/**
 * Looks for a newer version. When the user asks, the answer is always shown; in the background only a new
 * version is mentioned, once, and a missing connection stays quiet.
 */
export async function checkForUpdates({ inBackground = false } = {}): Promise<void> {
  const { status, update: known } = useUpdateStore.getState();
  if (status === "checking" || status === "installing") {
    return;
  }
  const { showToast } = useUiStore.getState();
  useUpdateStore.setState({ status: "checking", error: "" });
  try {
    const update = await adapter.checkForUpdate();
    useUpdateStore.setState({ status: update ? "idle" : "current", update });
    if (!inBackground) {
      if (update) useUpdateStore.setState({ isDialogOpen: true });
      else showToast(`DiscoBalls ${APP_VERSION} is the latest version`, "success");
    } else if (update && update.version !== known?.version) {
      showToast(`DiscoBalls ${update.version} is available`, "info", {
        label: "See what's new",
        run: () => useUpdateStore.setState({ isDialogOpen: true }),
      });
    }
  } catch (error) {
    const message = formatError(error);
    useUpdateStore.setState({ status: "idle", error: inBackground ? "" : message });
    if (!inBackground) {
      showToast(message, "error");
    }
  }
}

/** Downloads and installs the update; the app then restarts by itself. */
export async function installUpdate(): Promise<void> {
  const { status, error: lastError } = useUpdateStore.getState();
  if (status === "installing") {
    return;
  }
  useUpdateStore.setState({ status: "installing", progress: null, error: "" });
  const stop = adapter.onUpdateProgress((progress) => useUpdateStore.setState({ progress }));
  try {
    if (lastError) {
      // The release may have been corrected since the failed attempt.
      const update = await adapter.checkForUpdate();
      if (!update) {
        useUpdateStore.setState({ status: "current", update: null, isDialogOpen: false });
        return;
      }
      useUpdateStore.setState({ update });
    }
    await adapter.installUpdate();
  } catch (error) {
    useUpdateStore.setState({ status: "idle", progress: null, error: formatError(error) });
  } finally {
    stop();
  }
}
