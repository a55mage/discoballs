import { create } from "zustand";
import type { ScanTiming } from "../domain/scanProgress";
import type { Track } from "../types";
import { fieldSetter, type Setter } from "./util";

export type LibraryState = {
  tracks: Track[];
  folderPath: string;
  selectedTrackId: string;
  /** The library is empty until the running scan ends. */
  isLoadingScan: boolean;
  /** Set while a folder is scanned, also in the background with a library already on screen. */
  scanProgress: ScanTiming | null;
  setTracks: Setter<Track[]>;
  setFolderPath: Setter<string>;
  setSelectedTrackId: Setter<string>;
  setIsLoadingScan: Setter<boolean>;
  setScanProgress: Setter<ScanTiming | null>;
};

export const useLibraryStore = create<LibraryState>()((set) => ({
  tracks: [],
  folderPath: "",
  selectedTrackId: "",
  isLoadingScan: false,
  scanProgress: null,
  setTracks: fieldSetter(set, "tracks"),
  setFolderPath: fieldSetter(set, "folderPath"),
  setSelectedTrackId: fieldSetter(set, "selectedTrackId"),
  setIsLoadingScan: fieldSetter(set, "isLoadingScan"),
  setScanProgress: fieldSetter(set, "scanProgress"),
}));
