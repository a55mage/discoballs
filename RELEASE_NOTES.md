DiscoBalls 2.0.1 fixes libraries on network drives and the way tags are saved. If you edit MP3 tags, please update: version 2.0.0 could drop some fields when saving.

## Saving tags
- Saving an MP3 no longer drops the MusicBrainz recording id, the ISRC, catalog numbers, comments and repeated values. Fields already lost with an earlier version cannot be recovered by the app.
- "No format could be determined from the provided file" no longer blocks saving on MP3 files that have empty space or leftover tags before the audio.
- Files with an invalid comment language or an impossible date can be saved again.

## Library
- Opening a folder on a network drive no longer freezes the window, and scanning is faster.
- New loading indicator with the tracks read, the percentage and the time left. When a library is already open, a thin bar at the top shows the progress while you keep using the app.
- The hidden companion files that macOS leaves on network drives (`._name.mp3`) no longer appear as tracks.
- Tracks with damaged or unusual headers show their tags and cover again; files that really cannot be opened now say why.

## Updates
- From this version on, DiscoBalls updates itself: it tells you when a new version is out, shows what changed, and one click downloads it, installs it and restarts the app. You can also check by hand, or turn the automatic check off, in Settings → General. This version still has to be downloaded by hand.

## Playback
- Large files, such as long or high-resolution FLAC, now play.
- Playback errors can be read in full in the player bar.
