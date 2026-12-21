import { useEffect } from "react";
import { checkForUpdates } from "../actions/updates";
import { useSettingsStore } from "../store/settingsStore";

/** Lets the app settle before using the network. */
const FIRST_CHECK_MS = 5_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** Looks for a new version shortly after launch and then every few hours (not while developing). */
export function useAppUpdates(): void {
  const isEnabled = useSettingsStore((state) => state.autoCheckUpdates);
  useEffect(() => {
    if (!isEnabled || import.meta.env.DEV) {
      return;
    }
    const check = () => void checkForUpdates({ inBackground: true });
    const first = window.setTimeout(check, FIRST_CHECK_MS);
    const repeat = window.setInterval(check, CHECK_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(repeat);
    };
  }, [isEnabled]);
}
