import type {
  AlbumQuery,
  AlbumRelease,
  AlbumSummary,
  AppUpdate,
  Beatmap,
  MediaControlEvent,
  NavidromeConnectionInput,
  NavidromeConnectionResult,
  NowPlayingInfo,
  OnlineMatch,
  RenameConfig,
  SaveTrackResult,
  ScanProgress,
  ScanResult,
  SearchQuery,
  Track,
  TrackTechnicalInfo,
  TrackUpdate,
  UpdateProgress,
} from "../types";

export interface MusicAdapter {
  scanFolder(path: string): Promise<ScanResult>;
  /** Calls `handler` while a folder is being scanned; returns the unsubscribe function. */
  onScanProgress(handler: (progress: ScanProgress) => void): () => void;
  pickFolder(): Promise<string | null>;
  saveTrack(
    trackId: string,
    path: string,
    update: TrackUpdate,
    coverUrl?: string,
    renameConfig?: RenameConfig,
    removeCover?: boolean
  ): Promise<SaveTrackResult>;
  renameTrack(path: string, update: TrackUpdate, renameConfig: RenameConfig): Promise<SaveTrackResult>;
  /** Renames a file inside its folder to an exact name (used to restore a name when undoing). */
  renameFile(path: string, fileName: string): Promise<SaveTrackResult>;
  getAudioSource(track: Track): Promise<string>;
  getTrackTechnicalInfo(path: string): Promise<TrackTechnicalInfo | null>;
  getTrackCoverSource(track: Track): Promise<string | null>;
  searchOnline(query: SearchQuery): Promise<OnlineMatch[]>;
  /** Releases (albums) matching an artist and album title. */
  searchAlbums(query: AlbumQuery): Promise<AlbumSummary[]>;
  /** The track list and front cover of one release. */
  getAlbumRelease(releaseId: string): Promise<AlbumRelease>;
  connectNavidrome(input: NavidromeConnectionInput): Promise<NavidromeConnectionResult>;
  scanNavidromeLibrary(input: NavidromeConnectionInput): Promise<ScanResult>;
  openTrackInFileManager(path: string): Promise<void>;
  /** Analyses a whole track for the rhythm game (cached; `force` analyses again). */
  analyzeBeatmap(track: Track, force?: boolean): Promise<Beatmap>;
  /** Native media controls (macOS): calls `handler` for each command; returns the unsubscribe function. */
  onMediaControl(handler: (event: MediaControlEvent) => void): () => void;
  /** Shows the current track in the system's Now Playing (macOS); `null` clears it. */
  updateNowPlaying(info: NowPlayingInfo | null): Promise<void>;
  /** The newer version of the app, or `null` when this one is the latest. */
  checkForUpdate(): Promise<AppUpdate | null>;
  /** Installs the update found by the last check and restarts the app; only returns by failing. */
  installUpdate(): Promise<void>;
  /** Calls `handler` while an update is downloaded; returns the unsubscribe function. */
  onUpdateProgress(handler: (progress: UpdateProgress) => void): () => void;
}
