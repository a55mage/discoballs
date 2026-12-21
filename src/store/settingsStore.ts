import { create } from "zustand";
import { VISUALIZER_PRESETS, normalizeNowPlayingParts, type NowPlayingPart, type VisualizerPresetId } from "../domain/visualizer";
import { ACCENT_THEMES, buildSoftAccent, buildStrongAccent, type AccentTheme } from "../domain/theme";
import { RENAME_FIELD_KEYS } from "../domain/rename";
import type { RenameField, StartupScreen } from "../types";

type PlayerColumnVisibility = { library: boolean; visualizer: boolean; queue: boolean };
import { readJson, readString, writeJson, writeString } from "./storage";

export type ColorMode = "light" | "dark";
/** How the library lists tracks: a table (its row size is `listScale`), or a wall of covers. */
export type ListDensity = "list" | "grid";

const KEYS = {
  colorMode: "musicmanager-color-mode",
  playerColumns: "musicmanager-player-columns",
  nowPlayingShow: "musicmanager-now-playing-show",
  nowPlayingQueue: "musicmanager-now-playing-queue",
  visualizerPreset: "musicmanager-player-visualizer-preset",
  showLyrics: "musicmanager-player-show-lyrics",
  startupScreen: "musicmanager-startup-screen",
  startupScreenReset: "musicmanager-startup-screen-reset-v2",
  accentIndex: "musicmanager-accent-index",
  accentThemes: "musicmanager-accent-themes",
  accentRotate: "musicmanager-accent-rotate-on-launch",
  renameFields: "musicmanager-rename-fields",
  renameSeparator: "musicmanager-rename-separator",
  autoOpen: "musicmanager-auto-open-default-folder",
  defaultFolder: "musicmanager-default-folder-path",
  normalizeVolume: "musicmanager-audio-normalize-volume",
  autoEq: "musicmanager-audio-auto-eq",
  smartCrossfade: "musicmanager-audio-smart-crossfade",
  dynamicBackground: "musicmanager-dynamic-background",
  backgroundIntensity: "musicmanager-background-intensity",
  listDensity: "musicmanager-list-density",
  sidebarCollapsed: "musicmanager-sidebar-collapsed",
  listScale: "musicmanager-library-list-scale",
  gridCardSize: "musicmanager-library-grid-card-size",
  autoCheckUpdates: "musicmanager-auto-check-updates",
} as const;

/** Zoom limits of the library: rows in percent of the default size, covers in pixels. */
export const LIST_SCALE = { min: 70, max: 150, step: 10, default: 100 } as const;
/** Below this row size the list drops the artist line, like the old compact rows. */
export const LIST_SCALE_SINGLE_LINE = 80;
export const GRID_CARD_SIZE = { min: 120, max: 280, step: 20, default: 160 } as const;

function readBounded(value: string | null, limits: { min: number; max: number; default: number }): number {
  const number = Number(value);
  return value !== null && Number.isFinite(number) ? Math.min(limits.max, Math.max(limits.min, number)) : limits.default;
}

const VISUALIZER_IDS: VisualizerPresetId[] = VISUALIZER_PRESETS.map((preset) => preset.id);
const STARTUP_SCREENS: StartupScreen[] = ["tagging", "library", "dashboard", "player"];

function readListDensity(value: string | null): ListDensity {
  // "comfortable" and "compact" (before 2.1) are both the list now; compact became a smaller row size.
  return value === "grid" ? "grid" : "list";
}

export const DEFAULT_RENAME_FIELDS: RenameField[] = ["tracknumber", "artist", "title"];
export const DEFAULT_RENAME_SEPARATOR = " - ";
const NEW_ACCENT_THEME: AccentTheme = { accent: "#4f8cff", soft: "#dce8ff", strong: "#3b6fd1" };

function cloneDefaultAccents(): AccentTheme[] {
  return ACCENT_THEMES.map((theme) => ({ ...theme }));
}

export function normalizeAccentThemes(value: unknown): AccentTheme[] | null {
  if (!Array.isArray(value) || !value.length) {
    return null;
  }
  const normalized = value
    .map((item) => {
      if (!item || typeof item !== "object") {
        return null;
      }
      const candidate = item as Record<string, unknown>;
      const accent = typeof candidate.accent === "string" ? candidate.accent : "";
      const soft = typeof candidate.soft === "string" ? candidate.soft : "";
      const strong = typeof candidate.strong === "string" ? candidate.strong : "";
      if (!accent || !soft || !strong) {
        return null;
      }
      return { accent, soft, strong } satisfies AccentTheme;
    })
    .filter((item): item is AccentTheme => Boolean(item));
  return normalized.length ? normalized : null;
}

/**
 * Layout of the Now Playing screen. Versions before 2.0 stored column toggles (`player-columns`,
 * `player-show-lyrics`); they are mapped to the new "parts" so nobody has to set it up again.
 */
function loadNowPlayingLayout(): Pick<SettingsState, "nowPlayingShow" | "nowPlayingQueue"> {
  const savedShow = readJson(KEYS.nowPlayingShow);
  const savedQueue = readString(KEYS.nowPlayingQueue);
  if (Array.isArray(savedShow)) {
    return { nowPlayingShow: normalizeNowPlayingParts(savedShow), nowPlayingQueue: savedQueue !== "false" };
  }
  const legacy = normalizePlayerColumns(readJson(KEYS.playerColumns));
  const legacyLyrics = readString(KEYS.showLyrics) !== "false";
  const parts: NowPlayingPart[] = ["cover"];
  if (legacyLyrics) parts.push("lyrics");
  if (legacy?.visualizer) parts.push("viz");
  return { nowPlayingShow: normalizeNowPlayingParts(parts), nowPlayingQueue: legacy ? legacy.queue : savedQueue !== "false" };
}

function normalizePlayerColumns(value: unknown): PlayerColumnVisibility | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const parsed = value as Partial<PlayerColumnVisibility>;
  const next: PlayerColumnVisibility = {
    library: parsed.library !== false,
    visualizer: parsed.visualizer !== false,
    queue: parsed.queue !== false,
  };
  if (!next.library && !next.visualizer && !next.queue) {
    next.visualizer = true;
  }
  return next;
}

export function normalizeRenameFields(value: unknown): RenameField[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const valid = value
    .map((item) => String(item))
    .filter((item): item is RenameField => RENAME_FIELD_KEYS.has(item as RenameField));
  return valid.length ? valid : null;
}

export type SettingsState = {
  colorMode: ColorMode;
  startupScreen: StartupScreen;
  autoOpenDefaultFolder: boolean;
  defaultFolderPath: string;
  accentThemes: AccentTheme[];
  accentIndex: number;
  accentRotateOnLaunch: boolean;
  renameFields: RenameField[];
  renameSeparator: string;
  /** Which parts the Now Playing screen shows (at least one). */
  nowPlayingShow: NowPlayingPart[];
  nowPlayingQueue: boolean;
  playerVisualizerPresetId: VisualizerPresetId;
  audioAutoEq: boolean;
  audioNormalizeVolume: boolean;
  audioSmartCrossfade: boolean;
  dynamicBackground: boolean;
  /** 0-100: how strongly the cover tints the interface. */
  backgroundIntensity: number;
  listDensity: ListDensity;
  /** Sidebar reduced to icons, leaving more room to the screen. */
  sidebarCollapsed: boolean;
  /** Library rows, in percent of the default height. */
  listScale: number;
  /** Smallest width of a library grid card, in pixels. */
  gridCardSize: number;
  /** Looks for a new version at launch and every few hours. */
  autoCheckUpdates: boolean;

  setColorMode: (mode: ColorMode) => void;
  setStartupScreen: (screen: StartupScreen) => void;
  setAutoOpenDefaultFolder: (value: boolean) => void;
  setDefaultFolderPath: (path: string) => void;
  setAccentIndex: (index: number) => void;
  setAccentRotateOnLaunch: (value: boolean) => void;
  addAccentTheme: () => void;
  removeAccentTheme: (index: number) => void;
  changeAccentColor: (index: number, color: string) => void;
  resetAccentThemes: () => void;
  rotateAccent: () => void;
  setRenameSeparator: (separator: string) => void;
  toggleRenameField: (field: RenameField) => void;
  moveRenameField: (field: RenameField, direction: -1 | 1) => void;
  setNowPlayingShow: (parts: NowPlayingPart[]) => void;
  setNowPlayingQueue: (value: boolean) => void;
  setPlayerVisualizerPresetId: (id: VisualizerPresetId) => void;
  setAudioAutoEq: (value: boolean) => void;
  setAudioNormalizeVolume: (value: boolean) => void;
  setAudioSmartCrossfade: (value: boolean) => void;
  setDynamicBackground: (value: boolean) => void;
  setBackgroundIntensity: (value: number) => void;
  setListDensity: (value: ListDensity) => void;
  setSidebarCollapsed: (value: boolean) => void;
  setListScale: (value: number) => void;
  setGridCardSize: (value: number) => void;
  setAutoCheckUpdates: (value: boolean) => void;
};

export const DEFAULT_BACKGROUND_INTENSITY = 70;

export function readIntensity(raw: string | null): number {
  const value = Number(raw);
  if (raw === null || raw.trim() === "" || !Number.isFinite(value)) {
    return DEFAULT_BACKGROUND_INTENSITY;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

function loadInitialState(): Pick<
  SettingsState,
  | "colorMode"
  | "startupScreen"
  | "autoOpenDefaultFolder"
  | "defaultFolderPath"
  | "accentThemes"
  | "accentIndex"
  | "accentRotateOnLaunch"
  | "renameFields"
  | "renameSeparator"
  | "nowPlayingShow"
  | "nowPlayingQueue"
  | "playerVisualizerPresetId"
  | "audioAutoEq"
  | "audioNormalizeVolume"
  | "audioSmartCrossfade"
  | "dynamicBackground"
  | "backgroundIntensity"
  | "listDensity"
  | "sidebarCollapsed"
  | "listScale"
  | "gridCardSize"
  | "autoCheckUpdates"
> {
  const savedColorMode = readString(KEYS.colorMode);
  // Versions before 2.1 opened on the Tag Editor and saved that default for everybody: start once on the
  // Library, then the user's choice in Settings counts again.
  const resetStartup = readString(KEYS.startupScreenReset) !== "done";
  if (resetStartup) {
    writeString(KEYS.startupScreenReset, "done");
  }
  const savedStartup = resetStartup ? "library" : readString(KEYS.startupScreen);
  const savedVisualizer = readString(KEYS.visualizerPreset);

  const accentThemes = normalizeAccentThemes(readJson(KEYS.accentThemes)) ?? cloneDefaultAccents();
  let accentIndex = 0;
  const savedAccentIndex = Number(readString(KEYS.accentIndex));
  if (readString(KEYS.accentIndex) !== null && Number.isInteger(savedAccentIndex) && savedAccentIndex >= 0) {
    accentIndex = savedAccentIndex % accentThemes.length;
  }
  const accentRotateOnLaunch = readString(KEYS.accentRotate) === "true";
  if (accentRotateOnLaunch) {
    accentIndex = (accentIndex + 1) % Math.max(1, accentThemes.length);
  }

  return {
    colorMode: savedColorMode === "dark" ? "dark" : "light",
    startupScreen: STARTUP_SCREENS.includes(savedStartup as StartupScreen) ? (savedStartup as StartupScreen) : "library",
    autoOpenDefaultFolder: readString(KEYS.autoOpen) === "true",
    defaultFolderPath: readString(KEYS.defaultFolder) ?? "",
    accentThemes,
    accentIndex,
    accentRotateOnLaunch,
    renameFields: normalizeRenameFields(readJson(KEYS.renameFields)) ?? [...DEFAULT_RENAME_FIELDS],
    renameSeparator: readString(KEYS.renameSeparator) ?? DEFAULT_RENAME_SEPARATOR,
    ...loadNowPlayingLayout(),
    playerVisualizerPresetId: VISUALIZER_IDS.includes(savedVisualizer as VisualizerPresetId)
      ? (savedVisualizer as VisualizerPresetId)
      : "scope",
    audioAutoEq: readString(KEYS.autoEq) === "true",
    audioNormalizeVolume: readString(KEYS.normalizeVolume) === "true",
    audioSmartCrossfade: readString(KEYS.smartCrossfade) === "true",
    dynamicBackground: readString(KEYS.dynamicBackground) !== "false",
    backgroundIntensity: readIntensity(readString(KEYS.backgroundIntensity)),
    listDensity: readListDensity(readString(KEYS.listDensity)),
    sidebarCollapsed: readString(KEYS.sidebarCollapsed) === "true",
    listScale: readBounded(readString(KEYS.listScale) ?? (readString(KEYS.listDensity) === "compact" ? String(LIST_SCALE.min) : null), LIST_SCALE),
    gridCardSize: readBounded(readString(KEYS.gridCardSize), GRID_CARD_SIZE),
    autoCheckUpdates: readString(KEYS.autoCheckUpdates) !== "false",
  };
}

export const useSettingsStore = create<SettingsState>()((set) => ({
  ...loadInitialState(),

  setColorMode: (colorMode) => set({ colorMode }),
  setStartupScreen: (startupScreen) => set({ startupScreen }),
  setAutoOpenDefaultFolder: (autoOpenDefaultFolder) => set({ autoOpenDefaultFolder }),
  setDefaultFolderPath: (defaultFolderPath) => set({ defaultFolderPath }),
  setAccentIndex: (accentIndex) => set({ accentIndex }),
  setAccentRotateOnLaunch: (accentRotateOnLaunch) => set({ accentRotateOnLaunch }),

  addAccentTheme: () =>
    set((state) => {
      const accentThemes = [...state.accentThemes, { ...NEW_ACCENT_THEME }];
      return { accentThemes, accentIndex: accentThemes.length - 1 };
    }),
  removeAccentTheme: (index) =>
    set((state) => {
      if (state.accentThemes.length <= 1 || index < 0 || index >= state.accentThemes.length) {
        return state;
      }
      const accentThemes = state.accentThemes.filter((_, itemIndex) => itemIndex !== index);
      let accentIndex = state.accentIndex;
      if (accentIndex === index) {
        accentIndex = 0;
      } else if (accentIndex > index) {
        accentIndex -= 1;
      }
      return { accentThemes, accentIndex };
    }),
  changeAccentColor: (index, color) => {
    const normalized = color.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(normalized)) {
      return;
    }
    set((state) => ({
      accentThemes: state.accentThemes.map((theme, itemIndex) =>
        itemIndex === index
          ? { accent: normalized, soft: buildSoftAccent(normalized), strong: buildStrongAccent(normalized) }
          : theme
      ),
    }));
  },
  resetAccentThemes: () => set({ accentThemes: cloneDefaultAccents(), accentIndex: 0 }),
  rotateAccent: () =>
    set((state) => ({ accentIndex: (state.accentIndex + 1) % Math.max(1, state.accentThemes.length) })),

  setRenameSeparator: (renameSeparator) => set({ renameSeparator }),
  toggleRenameField: (field) =>
    set((state) => {
      if (state.renameFields.includes(field)) {
        if (state.renameFields.length === 1) {
          return state;
        }
        return { renameFields: state.renameFields.filter((item) => item !== field) };
      }
      return { renameFields: [...state.renameFields, field] };
    }),
  moveRenameField: (field, direction) =>
    set((state) => {
      const index = state.renameFields.indexOf(field);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= state.renameFields.length) {
        return state;
      }
      const renameFields = [...state.renameFields];
      [renameFields[index], renameFields[nextIndex]] = [renameFields[nextIndex], renameFields[index]];
      return { renameFields };
    }),

  setNowPlayingShow: (parts) => set({ nowPlayingShow: normalizeNowPlayingParts(parts) }),
  setNowPlayingQueue: (nowPlayingQueue) => set({ nowPlayingQueue }),
  setPlayerVisualizerPresetId: (playerVisualizerPresetId) => set({ playerVisualizerPresetId }),

  setAudioAutoEq: (audioAutoEq) => set({ audioAutoEq }),
  setAudioNormalizeVolume: (audioNormalizeVolume) => set({ audioNormalizeVolume }),
  setAudioSmartCrossfade: (audioSmartCrossfade) => set({ audioSmartCrossfade }),
  setDynamicBackground: (dynamicBackground) => set({ dynamicBackground }),
  setBackgroundIntensity: (value) => set({ backgroundIntensity: readIntensity(String(value)) }),
  setListDensity: (listDensity) => set({ listDensity }),
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  setListScale: (value) => set({ listScale: readBounded(String(value), LIST_SCALE) }),
  setGridCardSize: (value) => set({ gridCardSize: readBounded(String(value), GRID_CARD_SIZE) }),
  setAutoCheckUpdates: (autoCheckUpdates) => set({ autoCheckUpdates }),
}));

function persistAll(state: SettingsState): void {
  writeString(KEYS.colorMode, state.colorMode);
  writeString(KEYS.startupScreen, state.startupScreen);
  writeString(KEYS.autoOpen, String(state.autoOpenDefaultFolder));
  writeString(KEYS.defaultFolder, state.defaultFolderPath);
  writeJson(KEYS.accentThemes, state.accentThemes);
  writeString(KEYS.accentIndex, String(state.accentIndex));
  writeString(KEYS.accentRotate, String(state.accentRotateOnLaunch));
  writeJson(KEYS.renameFields, state.renameFields);
  writeString(KEYS.renameSeparator, state.renameSeparator);
  writeJson(KEYS.nowPlayingShow, state.nowPlayingShow);
  writeString(KEYS.nowPlayingQueue, String(state.nowPlayingQueue));
  writeString(KEYS.visualizerPreset, state.playerVisualizerPresetId);
  writeString(KEYS.autoEq, String(state.audioAutoEq));
  writeString(KEYS.normalizeVolume, String(state.audioNormalizeVolume));
  writeString(KEYS.smartCrossfade, String(state.audioSmartCrossfade));
  writeString(KEYS.dynamicBackground, String(state.dynamicBackground));
  writeString(KEYS.backgroundIntensity, String(state.backgroundIntensity));
  writeString(KEYS.listDensity, state.listDensity);
  writeString(KEYS.sidebarCollapsed, String(state.sidebarCollapsed));
  writeString(KEYS.listScale, String(state.listScale));
  writeString(KEYS.gridCardSize, String(state.gridCardSize));
  writeString(KEYS.autoCheckUpdates, String(state.autoCheckUpdates));
}

// Persist the initial snapshot (it may include the rotated accent), then every change.
persistAll(useSettingsStore.getState());
useSettingsStore.subscribe((state, previous) => {
  if (state === previous) {
    return;
  }
  if (state.colorMode !== previous.colorMode) writeString(KEYS.colorMode, state.colorMode);
  if (state.startupScreen !== previous.startupScreen) writeString(KEYS.startupScreen, state.startupScreen);
  if (state.autoOpenDefaultFolder !== previous.autoOpenDefaultFolder) writeString(KEYS.autoOpen, String(state.autoOpenDefaultFolder));
  if (state.defaultFolderPath !== previous.defaultFolderPath) writeString(KEYS.defaultFolder, state.defaultFolderPath);
  if (state.accentThemes !== previous.accentThemes) writeJson(KEYS.accentThemes, state.accentThemes);
  if (state.accentIndex !== previous.accentIndex) writeString(KEYS.accentIndex, String(state.accentIndex));
  if (state.accentRotateOnLaunch !== previous.accentRotateOnLaunch) writeString(KEYS.accentRotate, String(state.accentRotateOnLaunch));
  if (state.renameFields !== previous.renameFields) writeJson(KEYS.renameFields, state.renameFields);
  if (state.renameSeparator !== previous.renameSeparator) writeString(KEYS.renameSeparator, state.renameSeparator);
  if (state.nowPlayingShow !== previous.nowPlayingShow) writeJson(KEYS.nowPlayingShow, state.nowPlayingShow);
  if (state.nowPlayingQueue !== previous.nowPlayingQueue) writeString(KEYS.nowPlayingQueue, String(state.nowPlayingQueue));
  if (state.playerVisualizerPresetId !== previous.playerVisualizerPresetId) writeString(KEYS.visualizerPreset, state.playerVisualizerPresetId);
  if (state.audioAutoEq !== previous.audioAutoEq) writeString(KEYS.autoEq, String(state.audioAutoEq));
  if (state.audioNormalizeVolume !== previous.audioNormalizeVolume) writeString(KEYS.normalizeVolume, String(state.audioNormalizeVolume));
  if (state.audioSmartCrossfade !== previous.audioSmartCrossfade) writeString(KEYS.smartCrossfade, String(state.audioSmartCrossfade));
  if (state.dynamicBackground !== previous.dynamicBackground) writeString(KEYS.dynamicBackground, String(state.dynamicBackground));
  if (state.backgroundIntensity !== previous.backgroundIntensity) writeString(KEYS.backgroundIntensity, String(state.backgroundIntensity));
  if (state.listDensity !== previous.listDensity) writeString(KEYS.listDensity, state.listDensity);
  if (state.sidebarCollapsed !== previous.sidebarCollapsed) writeString(KEYS.sidebarCollapsed, String(state.sidebarCollapsed));
  if (state.listScale !== previous.listScale) writeString(KEYS.listScale, String(state.listScale));
  if (state.gridCardSize !== previous.gridCardSize) writeString(KEYS.gridCardSize, String(state.gridCardSize));
  if (state.autoCheckUpdates !== previous.autoCheckUpdates) writeString(KEYS.autoCheckUpdates, String(state.autoCheckUpdates));
});
