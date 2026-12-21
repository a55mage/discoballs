import appIcon from "../assets/discoballs-icon.png";
import { SCAN_STARTING, describeScan, getScanPercent } from "../domain/scanProgress";
import { useLibraryStore } from "../store/libraryStore";
import { useNavidromeStore } from "../store/navidromeStore";
import { cx } from "../ui";

/** Shown in place of an empty library while its folder is scanned: a disco ball inside a ring that fills up. */
export function ScanLoader() {
  const scan = useLibraryStore((state) => state.scanProgress) ?? SCAN_STARTING;
  const percent = getScanPercent(scan);
  return (
    <div className="scan-loader">
      <div
        className={cx("scan-loader__ring", percent === null && "is-counting")}
        role="progressbar"
        aria-label="Scanning your music"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
      >
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="scan-loader__track" cx="60" cy="60" r="55" />
          <circle className="scan-loader__fill" cx="60" cy="60" r="55" pathLength={100} strokeDasharray={`${percent ?? 22} 100`} />
        </svg>
        <span className="scan-loader__glow" aria-hidden="true" />
        <img src={appIcon} alt="" />
      </div>
      <h2 className="db-text-display">{percent === null ? "Scanning your music…" : `${percent}%`}</h2>
      <p>{describeScan(scan, Date.now())}</p>
      <p className="scan-loader__hint">A large folder or a network drive can take a minute or two.</p>
    </div>
  );
}

/** Thin line on top of the content while a library loads, whatever is on screen. */
export function ScanBar() {
  const scan = useLibraryStore((state) => state.scanProgress);
  const isConnecting = useNavidromeStore((state) => state.isConnectingNavidrome);
  if (!scan && !isConnecting) {
    return null;
  }
  const percent = scan ? getScanPercent(scan) : null;
  return (
    <div className={cx("scan-bar", percent === null && "is-counting")} aria-hidden="true">
      <span style={percent === null ? undefined : { transform: `scaleX(${percent / 100})` }} />
    </div>
  );
}
