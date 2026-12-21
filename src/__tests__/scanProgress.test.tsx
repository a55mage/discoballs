// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SCAN_STARTING, advanceScan, describeScan, getScanPercent } from "../domain/scanProgress";

const adapter = vi.hoisted(() => ({ pickFolder: vi.fn(), scanFolder: vi.fn() }));
vi.mock("../api", () => ({ adapter }));

import { scanLibraryWithPicker } from "../actions/library";
import { ScanBar, ScanLoader } from "../shell/ScanLoader";
import { useLibraryStore } from "../store/libraryStore";

describe("scan progress", () => {
  it("counts files first, then reads them", () => {
    const counting = advanceScan(SCAN_STARTING, { done: 1200, total: 0 }, 0)!;
    expect(getScanPercent(counting)).toBeNull();
    expect(describeScan(counting, 0)).toBe("1,200 tracks found so far");
    const reading = advanceScan(counting, { done: 1, total: 2267 }, 5000)!;
    expect(reading).toEqual({ done: 1, total: 2267, startedAt: 5000 });
    expect(describeScan(reading, 5000)).toBe("1 of 2,267 tracks");
  });

  it("estimates the time left", () => {
    const scan = { done: 500, total: 2000, startedAt: 0 };
    expect(describeScan(scan, 20_000)).toBe("500 of 2,000 tracks · about 60 s left");
    expect(describeScan(scan, 60_000)).toBe("500 of 2,000 tracks · about 3 min left");
    expect(describeScan({ ...scan, done: 2000 }, 60_000)).toBe("Almost done, preparing your library…");
  });

  it("never steps back and ignores reports after the end", () => {
    const scan = { done: 10, total: 20, startedAt: 0 };
    expect(advanceScan(scan, { done: 9, total: 20 }, 1)).toBe(scan);
    expect(advanceScan(scan, { done: 12, total: 0 }, 1)).toBe(scan);
    expect(advanceScan(null, { done: 20, total: 20 }, 1)).toBeNull();
  });
});

describe("scan loader", () => {
  afterEach(() => useLibraryStore.setState({ scanProgress: null, isLoadingScan: false }));

  it("shows the percentage, and nothing once the scan is over", () => {
    useLibraryStore.setState({ scanProgress: { done: 50, total: 200, startedAt: Date.now() } });
    render(<ScanLoader />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
    expect(screen.getByText("50 of 200 tracks")).toBeTruthy();
    useLibraryStore.setState({ scanProgress: null });
    expect(render(<ScanBar />).container.innerHTML).toBe("");
  });

  it("starts after the folder is chosen and ends with an error too", async () => {
    adapter.pickFolder.mockImplementationOnce(async () => {
      expect(useLibraryStore.getState().scanProgress).toBeNull();
      return "/Music";
    });
    adapter.scanFolder.mockImplementationOnce(async () => {
      expect(useLibraryStore.getState().scanProgress).toEqual(SCAN_STARTING);
      throw new Error("network");
    });
    await scanLibraryWithPicker();
    expect(useLibraryStore.getState().scanProgress).toBeNull();
    expect(useLibraryStore.getState().isLoadingScan).toBe(false);
  });
});
