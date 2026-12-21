import type { ScanProgress } from "../types";

/** Scan progress with the moment reading started, to estimate the time left. */
export type ScanTiming = ScanProgress & { startedAt: number };

export const SCAN_STARTING: ScanTiming = { done: 0, total: 0, startedAt: 0 };

/** Adds a progress report to the running scan. Reports arriving after the end of a scan (`null`) are dropped. */
export function advanceScan(current: ScanTiming | null, progress: ScanProgress, now: number): ScanTiming | null {
  if (!current) {
    return null;
  }
  // Files are read side by side, so reports can arrive slightly out of order: never step back.
  if (current.total === progress.total) {
    return progress.done > current.done ? { ...current, done: progress.done } : current;
  }
  return progress.total ? { ...progress, startedAt: now } : current;
}

/** Percentage read, or `null` while the files are still being counted. */
export function getScanPercent({ done, total }: ScanProgress): number | null {
  return total ? Math.floor((done / total) * 100) : null;
}

/** What the scan is doing, in words. */
export function describeScan(scan: ScanTiming, now: number): string {
  const { done, total, startedAt } = scan;
  if (!total) {
    return done ? `${done.toLocaleString("en-US")} tracks found so far` : "Looking through the folder…";
  }
  if (done >= total) {
    return "Almost done, preparing your library…";
  }
  const count = `${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} tracks`;
  const elapsed = (now - startedAt) / 1000;
  // Too early to tell.
  if (elapsed < 3 || done / total < 0.03) {
    return count;
  }
  const left = (elapsed / done) * (total - done);
  const time = left >= 90 ? `${Math.round(left / 60)} min` : `${Math.max(5, Math.ceil(left / 5) * 5)} s`;
  return `${count} · about ${time} left`;
}
