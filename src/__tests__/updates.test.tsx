// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUpdate, UpdateProgress } from "../types";

const adapter = vi.hoisted(() => ({ checkForUpdate: vi.fn(), installUpdate: vi.fn(), onUpdateProgress: vi.fn() }));
vi.mock("../api", () => ({ adapter }));

import { checkForUpdates, installUpdate } from "../actions/updates";
import { parseReleaseNotes } from "../domain/releaseNotes";
import { GeneralTab } from "../screens/settings/GeneralTab";
import { UpdateDialog } from "../shell/UpdateDialog";
import { useLibraryStore } from "../store/libraryStore";
import { useTagEditorStore } from "../store/tagEditorStore";
import { useUiStore } from "../store/uiStore";
import { useUpdateStore } from "../store/updateStore";
import { APP_VERSION } from "../version";

const UPDATE: AppUpdate = { version: "9.1.0", notes: "Intro.\n\n## Library\n- Faster\n- Nicer", canInstall: true };

beforeEach(() => {
  vi.clearAllMocks();
  adapter.onUpdateProgress.mockReturnValue(() => undefined);
  useUpdateStore.setState({ status: "idle", update: null, progress: null, error: "", isDialogOpen: false });
  useUiStore.setState({ toast: null });
  useLibraryStore.setState({ tracks: [], selectedTrackId: "" });
  useTagEditorStore.setState({ trackDraft: null });
});
afterEach(cleanup);

describe("release notes", () => {
  it("reads headings, lists and paragraphs", () => {
    expect(parseReleaseNotes("One\ntwo.\n\n## New *things*\n- A `b`\n  goes on\n- C\n")).toEqual([
      { kind: "text", text: "One two." },
      { kind: "heading", text: "New things" },
      { kind: "list", items: ["A b goes on", "C"] },
    ]);
  });
});

describe("checking for updates", () => {
  it("mentions a new version once when it looks by itself", async () => {
    adapter.checkForUpdate.mockResolvedValue(UPDATE);
    await checkForUpdates({ inBackground: true });
    expect(useUiStore.getState().toast?.message).toBe("DiscoBalls 9.1.0 is available");
    expect(useUpdateStore.getState().isDialogOpen).toBe(false);
    useUiStore.setState({ toast: null });
    await checkForUpdates({ inBackground: true });
    expect(useUiStore.getState().toast).toBeNull();
  });

  it("stays quiet in the background when there is nothing new or no connection", async () => {
    adapter.checkForUpdate.mockResolvedValueOnce(null).mockRejectedValueOnce("offline");
    await checkForUpdates({ inBackground: true });
    await checkForUpdates({ inBackground: true });
    expect(useUiStore.getState().toast).toBeNull();
    expect(useUpdateStore.getState()).toMatchObject({ status: "idle", error: "" });
  });

  it("always answers when the user asks", async () => {
    adapter.checkForUpdate.mockResolvedValueOnce(null).mockRejectedValueOnce("offline").mockResolvedValueOnce(UPDATE);
    await checkForUpdates();
    expect(useUiStore.getState().toast?.message).toBe(`DiscoBalls ${APP_VERSION} is the latest version`);
    await checkForUpdates();
    expect(useUiStore.getState().toast).toMatchObject({ message: "offline", tone: "error" });
    await checkForUpdates();
    expect(useUpdateStore.getState().isDialogOpen).toBe(true);
  });

  it("keeps a known update when a later check fails", async () => {
    adapter.checkForUpdate.mockResolvedValueOnce(UPDATE).mockRejectedValueOnce("offline");
    await checkForUpdates({ inBackground: true });
    await checkForUpdates({ inBackground: true });
    expect(useUpdateStore.getState().update).toEqual(UPDATE);
  });

  it("shows the state in the settings", async () => {
    adapter.checkForUpdate.mockResolvedValueOnce(null).mockResolvedValueOnce(UPDATE);
    render(<GeneralTab />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Check now" })));
    expect(screen.getByText("You have the latest version.")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Check now" })));
    expect(screen.getByText("Version 9.1.0 is available.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "See the update" })).toBeTruthy();
  });
});

describe("installing an update", () => {
  const open = (update = UPDATE) => {
    useUpdateStore.setState({ update, isDialogOpen: true });
    render(<UpdateDialog />);
  };

  it("shows the notes, the download and stays open until the restart", async () => {
    let report: (progress: UpdateProgress) => void = () => undefined;
    adapter.onUpdateProgress.mockImplementation((handler) => {
      report = handler;
      return () => undefined;
    });
    adapter.installUpdate.mockReturnValue(new Promise(() => undefined));
    open();
    expect(screen.getByRole("heading", { name: "Library" })).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Update and restart" }));
    act(() => report({ downloaded: 2_100_000, total: 8_400_000 }));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
    expect(screen.getByText("Downloading 2.1 of 8.4 MB")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    void installUpdate();
    expect(adapter.installUpdate).toHaveBeenCalledTimes(1);
    act(() => report({ downloaded: 8_400_000, total: 8_400_000 }));
    expect(screen.getByText("Installing, the app is about to restart…")).toBeTruthy();
  });

  it("explains a failure and offers another try or the download page", async () => {
    adapter.installUpdate.mockRejectedValue("No space left");
    open();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Update and restart" })));
    expect(screen.getByRole("alert").textContent).toBe("No space left");
    // Another try reads the release again: it may have been corrected.
    const corrected = { ...UPDATE, version: "9.1.1" };
    adapter.checkForUpdate.mockResolvedValue(corrected);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(adapter.checkForUpdate).toHaveBeenCalledTimes(1);
    expect(adapter.installUpdate).toHaveBeenCalledTimes(2);
    expect(useUpdateStore.getState().update).toEqual(corrected);
    expect(screen.getByRole("button", { name: "Open the download page" })).toBeTruthy();
  });

  it("asks to move the app first when it runs from its disk image", () => {
    open({ ...UPDATE, canInstall: false });
    expect(screen.queryByRole("button", { name: "Update and restart" })).toBeNull();
    expect(screen.getByText(/move DiscoBalls to the Applications folder/)).toBeTruthy();
  });

  it("warns about unsaved tags", () => {
    const track = { id: "1", path: "/a.mp3", title: "A", artist: "", album: "", tracknumber: "", year: "", genre: "", hasCover: false };
    useLibraryStore.setState({ tracks: [track], selectedTrackId: "1" });
    useTagEditorStore.setState({ trackDraft: { ...track, title: "B" } });
    open();
    expect(screen.getByText(/changes you have not saved/)).toBeTruthy();
  });
});
