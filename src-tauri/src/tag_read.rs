//! Reading audio files that are not quite right: a wrong extension, or damaged tags.
//!
//! Lofty reads the tags, but refuses a whole file over one broken part. A real case: a good ID3 tag followed by
//! truncated copies of it, left by an interrupted write. When it refuses, Symphonia (more forgiving) recovers the
//! good fields and the cover, so the track shows up complete and saving it does not wipe them.

use lofty::config::WriteOptions;
use lofty::error::LoftyError;
use lofty::file::{TaggedFile, TaggedFileExt};
use lofty::id3::v2::{CommentFrame, Frame, Id3v2Tag, UnsynchronizedTextFrame};
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::items::Timestamp;
use lofty::tag::{ItemKey, ItemValue, Tag, TagExt, TagItem, TagType};
use std::fs::{File, OpenOptions};
use std::io::{Cursor, Write};
use std::path::Path;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::{MetadataRevision, StandardTagKey, StandardVisualKey};
use symphonia::core::probe::Hint;

/// Files that are not music even though their name ends like one: macOS keeps extra data of `Song.flac` in
/// `._Song.flac` on drives that cannot store it (network shares, FAT and exFAT disks).
pub fn is_apple_double(path: &Path) -> bool {
    path.file_name().is_some_and(|name| name.to_string_lossy().starts_with("._"))
}

/// Reads a file by what it contains; the extension only decides when the content is not recognised.
pub fn read_tagged_file(path: &Path) -> Result<TaggedFile, LoftyError> {
    Probe::open(path)?.guess_file_type()?.read()
}

/// The main tag of a file, recovered as far as possible when it is damaged.
pub fn read_tag(path: &Path) -> Option<Tag> {
    match read_tagged_file(path) {
        Ok(file) => file.primary_tag().or_else(|| file.first_tag()).cloned(),
        Err(_) => recover(path).map(|recovered| recovered.tag),
    }
}

/// What could be read of a file Lofty refuses.
pub struct Recovered {
    pub tag: Tag,
    pub duration_seconds: Option<f64>,
    pub sample_rate_hz: Option<u32>,
}

pub fn recover(path: &Path) -> Option<Recovered> {
    let file_type = Probe::open(path).ok()?.guess_file_type().ok()?.file_type()?;
    let stream = MediaSourceStream::new(Box::new(File::open(path).ok()?), Default::default());
    let mut probed = symphonia::default::get_probe()
        .format(&Hint::new(), stream, &Default::default(), &Default::default())
        .ok()?;

    let mut tag = Tag::new(file_type.primary_tag_type());
    // Tags in front of the audio (ID3) and tags inside the container (FLAC, MP4) come from different places.
    if let Some(revision) = probed.metadata.get().as_ref().and_then(|metadata| metadata.current()) {
        copy_revision(revision, &mut tag);
    }
    if let Some(revision) = probed.format.metadata().current() {
        copy_revision(revision, &mut tag);
    }

    let params = probed.format.default_track().map(|track| track.codec_params.clone());
    let sample_rate_hz = params.as_ref().and_then(|params| params.sample_rate);
    let duration_seconds = params
        .and_then(|params| params.n_frames)
        .zip(sample_rate_hz)
        .map(|(frames, rate)| frames as f64 / f64::from(rate));
    Some(Recovered { tag, duration_seconds, sample_rate_hz })
}

fn copy_revision(revision: &MetadataRevision, tag: &mut Tag) {
    for item in revision.tags() {
        let value = item.value.to_string();
        let value = value.trim();
        // Private frames are binary data without a place in a text field.
        if value.is_empty() || item.key.starts_with("PRIV") {
            continue;
        }
        match item.std_key {
            Some(StandardTagKey::TrackNumber) => insert_number(tag, value, ItemKey::TrackNumber, ItemKey::TrackTotal),
            Some(StandardTagKey::DiscNumber) => insert_number(tag, value, ItemKey::DiscNumber, ItemKey::DiscTotal),
            std_key => insert(tag, item_key(std_key, &item.key, tag.tag_type()), value),
        }
    }
    for visual in revision.visuals() {
        let picture_type = match visual.usage {
            Some(StandardVisualKey::FrontCover) | None => PictureType::CoverFront,
            Some(StandardVisualKey::BackCover) => PictureType::CoverBack,
            Some(_) => PictureType::Other,
        };
        let mime = MimeType::from_str(&visual.media_type);
        tag.push_picture(Picture::new_unchecked(picture_type, Some(mime), None, visual.data.to_vec()));
    }
}

fn item_key(std_key: Option<StandardTagKey>, key: &str, tag_type: TagType) -> ItemKey {
    match std_key {
        Some(StandardTagKey::TrackTitle) => ItemKey::TrackTitle,
        Some(StandardTagKey::Artist) => ItemKey::TrackArtist,
        Some(StandardTagKey::Album) => ItemKey::AlbumTitle,
        Some(StandardTagKey::AlbumArtist) => ItemKey::AlbumArtist,
        Some(StandardTagKey::Composer) => ItemKey::Composer,
        Some(StandardTagKey::Genre) => ItemKey::Genre,
        Some(StandardTagKey::Date) => ItemKey::RecordingDate,
        // Custom ID3 fields arrive as "TXXX:Name"; Lofty knows them by name.
        _ => ItemKey::from_key(tag_type, key.strip_prefix("TXXX:").unwrap_or(key)),
    }
}

fn insert(tag: &mut Tag, key: ItemKey, value: &str) {
    // A custom name as short as a frame id (such as "ASIN") would be written as a frame, and refused on saving.
    if matches!(&key, ItemKey::Unknown(name) if name.len() <= 4) {
        return;
    }
    tag.insert_unchecked(TagItem::new(key, ItemValue::Text(value.to_string())));
}

/// "3/12" is track 3 of 12.
fn insert_number(tag: &mut Tag, value: &str, number: ItemKey, total: ItemKey) {
    let mut parts = value.splitn(2, '/').map(str::trim);
    if let Some(part) = parts.next().filter(|part| !part.is_empty()) {
        insert(tag, number, part);
    }
    if let Some(part) = parts.next().filter(|part| !part.is_empty()) {
        insert(tag, total, part);
    }
}

/// The type to play a file as, from its first bytes: players trust it more than the content.
/// `None` when the content does not say (the extension decides then).
pub fn sniff_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"fLaC") {
        return Some("audio/flac");
    }
    if bytes.starts_with(b"OggS") {
        return Some("audio/ogg");
    }
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WAVE") {
        return Some("audio/wav");
    }
    if bytes.get(4..8) == Some(b"ftyp") {
        return Some("audio/mp4");
    }
    // An MPEG frame starts with eleven set bits.
    if bytes.len() > 1 && bytes[0] == 0xff && bytes[1] & 0xe0 == 0xe0 {
        return Some("audio/mpeg");
    }
    None
}

/// The tag to edit when saving: the one in the file, so nothing the editor does not show is lost.
pub fn tag_for_editing(path: &Path) -> Result<Tag, String> {
    // A file that cannot be opened at all must not look like one without tags.
    File::open(path).map_err(|e| format!("Audio read error: {e}"))?;
    match read_tagged_file(path) {
        Ok(file) => Ok(file
            .primary_tag()
            .cloned()
            .unwrap_or_else(|| Tag::new(file.file_type().primary_tag_type()))),
        Err(_) => match recover(path) {
            Some(recovered) => Ok(recovered.tag),
            // Nothing readable: a clean tag still lets the user save the new fields.
            None => crate::primary_tag_type_for_path(path).map(Tag::new),
        },
    }
}

/// Size of the ID3 tag at the start of `bytes`, 0 when there is none.
fn id3_len(bytes: &[u8]) -> usize {
    match bytes.get(..10) {
        Some([b'I', b'D', b'3', _, _, flags, size @ ..]) if size.iter().all(|byte| byte & 0x80 == 0) => {
            let size = size.iter().fold(0, |total, byte| (total << 7) | usize::from(*byte));
            10 + size + if flags & 0x10 != 0 { 10 } else { 0 }
        }
        _ => 0,
    }
}

/// Length of the MPEG layer II or III frame at the start of `bytes`.
fn mpeg_frame_len(bytes: &[u8]) -> Option<usize> {
    const V1_LAYER2: [usize; 14] = [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384];
    const V1_LAYER3: [usize; 14] = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
    const V2: [usize; 14] = [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
    let [0xff, b1, b2, _] = *bytes.get(..4)? else { return None };
    if b1 & 0xe0 != 0xe0 {
        return None;
    }
    let (version, layer) = ((b1 >> 3) & 3, (b1 >> 1) & 3);
    let divisor = match version {
        3 => 1,
        2 => 2,
        0 => 4,
        _ => return None,
    };
    let rates = match (version, layer) {
        (3, 2) => V1_LAYER2,
        (3, 1) => V1_LAYER3,
        (_, 1 | 2) => V2,
        _ => return None,
    };
    let bitrate = *rates.get(usize::from(b2 >> 4).checked_sub(1)?)? * 1000;
    let sample_rate = [44_100, 48_000, 32_000].get(usize::from((b2 >> 2) & 3))? / divisor;
    let samples_per_bit = if version != 3 && layer == 1 { 72 } else { 144 };
    Some(samples_per_bit * bitrate / sample_rate + usize::from((b2 >> 1) & 1))
}

/// True when several frames follow each other from here: a cover can contain bytes that look like one, not a chain.
fn is_mpeg_audio(mut bytes: &[u8]) -> bool {
    (0..4).all(|_| match mpeg_frame_len(bytes) {
        Some(len) if len <= bytes.len() => {
            bytes = &bytes[len..];
            true
        }
        _ => false,
    })
}

/// Where the audio of an MP3 starts, when only leftovers separate it from the first tag: empty space, or more tags.
/// Lofty cannot save such a file. `None` when there is nothing to clean, or when it is not certain what is there.
fn audio_after_leftovers(bytes: &[u8]) -> Option<usize> {
    let tag_end = id3_len(bytes);
    let gap = bytes.get(tag_end..).filter(|_| tag_end > 0)?;
    let empty = gap.iter().take_while(|byte| **byte == 0).count();
    let audio = if gap[empty..].starts_with(b"ID3") {
        empty + (0..gap.len() - empty).find(|offset| is_mpeg_audio(&gap[empty + offset..]))?
    } else {
        empty
    };
    (audio > 0 && is_mpeg_audio(&gap[audio..])).then_some(tag_end + audio)
}

/// Saves `tag` in the file. The new content is prepared in memory, so an error leaves the file as it was.
pub fn write_tag(tag: &Tag, path: &Path) -> Result<(), String> {
    let error = |e: &dyn std::fmt::Display| format!("Metadata save error: {e}");
    let original = std::fs::read(path).map_err(|e| error(&e))?;
    // `tag` already holds what the leftover tags say; left in the file, they would hide the new values.
    let start = match tag.tag_type() {
        TagType::Id3v2 => audio_after_leftovers(&original).unwrap_or(0),
        _ => 0,
    };
    let mut content = Cursor::new(original[start..].to_vec());
    match tag.tag_type() {
        // Saved as it is, the generic tag drops the MusicBrainz recording id and some repeated values.
        TagType::Id3v2 => to_id3(tag.clone()).save_to(&mut content, WriteOptions::default()),
        _ => tag.save_to(&mut content, WriteOptions::default()),
    }
    .map_err(|e| error(&e))?;
    overwrite(path, content.get_ref()).map_err(|e| {
        let _ = overwrite(path, &original);
        error(&e)
    })
}

/// The full ID3 tag of `tag`, with the damaged details Lofty refuses to write put right.
fn to_id3(tag: Tag) -> Id3v2Tag {
    let mut id3 = Id3v2Tag::default();
    for mut frame in Id3v2Tag::from(join_repeated(tag)) {
        match &mut frame {
            Frame::Comment(CommentFrame { language, .. })
            | Frame::UnsynchronizedText(UnsynchronizedTextFrame { language, .. })
                if !language.iter().all(u8::is_ascii_alphabetic) =>
            {
                *language = *b"XXX"; // "unknown" in ID3
            }
            // An impossible date, such as 2014-19-05: only the year can be trusted.
            Frame::Timestamp(date) if date.as_bytes().is_err() => {
                date.timestamp = Timestamp { year: date.timestamp.year, ..Timestamp::default() };
                if date.as_bytes().is_err() {
                    continue;
                }
            }
            _ => {}
        }
        id3.insert(frame);
    }
    id3
}

/// ID3 keeps several values of a field in one frame, separated by a zero. Lofty joins only some fields and keeps
/// one value of the others (ISRC, catalog number, custom fields), so they are joined here.
fn join_repeated(mut tag: Tag) -> Tag {
    // These have a frame, or a list entry, for each value.
    let separate = [
        ItemKey::Comment, ItemKey::Lyrics, ItemKey::MusicBrainzRecordingId, ItemKey::Producer,
        ItemKey::Arranger, ItemKey::Engineer, ItemKey::MixDj, ItemKey::MixEngineer,
    ];
    let mut keys: Vec<ItemKey> = Vec::new();
    for item in tag.items() {
        if !separate.contains(item.key()) && !keys.contains(item.key()) {
            keys.push(item.key().clone());
        }
    }
    for key in keys {
        let values: Vec<String> = tag.get_strings(&key).map(str::to_string).collect();
        if values.len() > 1 && tag.get_items(&key).count() == values.len() {
            tag.remove_key(&key);
            tag.insert_unchecked(TagItem::new(key, ItemValue::Text(values.join("\0"))));
        }
    }
    tag
}

/// Writes in place: replacing the file would lose its creation date, shown as "Added".
fn overwrite(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut file = OpenOptions::new().write(true).open(path)?;
    file.write_all(bytes)?;
    file.set_len(bytes.len() as u64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use lofty::prelude::Accessor;

    /// Fresh file in a temporary folder; removed by the caller's `TempFile`.
    struct TempFile(std::path::PathBuf);
    impl TempFile {
        fn new(name: &str, bytes: &[u8]) -> Self {
            let path = std::env::temp_dir().join(format!("discoballs-{}-{name}", std::process::id()));
            std::fs::write(&path, bytes).unwrap();
            Self(path)
        }
    }
    impl Drop for TempFile {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    fn frame(id: &str, body: &[u8]) -> Vec<u8> {
        let mut out = id.as_bytes().to_vec();
        out.extend((body.len() as u32).to_be_bytes());
        out.extend([0, 0]);
        out.extend(body);
        out
    }

    fn text(value: &str) -> Vec<u8> {
        [&[3u8], value.as_bytes()].concat()
    }

    fn id3_header(size: usize) -> Vec<u8> {
        let byte = |shift: usize| (size >> shift) as u8 & 0x7f;
        [&b"ID3\x04\0\0"[..], &[byte(21), byte(14), byte(7), byte(0)]].concat()
    }

    /// An MP3 with a good ID3 tag followed by a truncated one, like the files that used to show up empty.
    fn damaged_mp3() -> Vec<u8> {
        let mut frames = Vec::new();
        frames.extend(frame("TIT2", &text("Too Long")));
        frames.extend(frame("TPE1", &text("Daft Punk")));
        frames.extend(frame("TRCK", &text("14/14")));
        frames.extend(frame("TXXX", &[&[3u8][..], b"MusicBrainz Album Id\0d073287b"].concat()));
        frames.extend(frame("TXXX", &[&[3u8][..], b"ASIN\0B000059MEK"].concat()));
        frames.extend(frame("APIC", &[&[3u8][..], b"image/png\0\x03\0", b"\x89PNG-cover"].concat()));

        let mut out = id3_header(frames.len());
        out.extend(&frames);
        // The second tag was cut, so other bytes sit where its next field should be: no valid name, absurd length.
        out.extend(id3_header(400));
        out.extend(b"\x01\x02\x03\x04\0\0\x27\x08\0\0");
        out.extend([0u8; 100]);
        out.extend(audio());
        out
    }

    /// Silent MPEG-1 layer III frames (128 kbps, 44.1 kHz).
    fn audio() -> Vec<u8> {
        [&[0xff, 0xfb, 0x90, 0x64][..], &[0u8; 413]].concat().repeat(20)
    }

    fn tag_block(title: &str) -> Vec<u8> {
        let frames = frame("TIT2", &text(title));
        [id3_header(frames.len()), frames].concat()
    }

    #[test]
    fn apple_double_files_are_not_music() {
        assert!(is_apple_double(Path::new("/m/._Song.flac")));
        assert!(!is_apple_double(Path::new("/m/Song.flac")));
        assert!(!is_apple_double(Path::new("/m/...Baby One More Time.mp3")));
    }

    #[test]
    fn a_truncated_second_tag_does_not_hide_the_good_one() {
        let file = TempFile::new("damaged.mp3", &damaged_mp3());
        assert!(read_tagged_file(&file.0).is_err(), "the sample must be one Lofty refuses");
        let tag = read_tag(&file.0).unwrap();
        assert_eq!(tag.title().as_deref(), Some("Too Long"));
        assert_eq!(tag.artist().as_deref(), Some("Daft Punk"));
        assert_eq!(tag.track(), Some(14));
        assert_eq!(tag.pictures().len(), 1);
    }

    #[test]
    fn editing_a_damaged_tag_keeps_its_cover_and_other_fields() {
        let file = TempFile::new("edited.mp3", &damaged_mp3());
        let mut tag = tag_for_editing(&file.0).unwrap();
        tag.set_title("New title".to_string());
        write_tag(&tag, &file.0).unwrap();

        // One clean tag is left, so the file no longer needs recovering.
        let saved = read_tagged_file(&file.0).unwrap().primary_tag().unwrap().clone();
        assert_eq!(saved.title().as_deref(), Some("New title"));
        assert_eq!(saved.artist().as_deref(), Some("Daft Punk"));
        assert_eq!(saved.get_string(&ItemKey::MusicBrainzReleaseId), Some("d073287b"));
        assert_eq!(saved.pictures()[0].data(), b"\x89PNG-cover");
    }

    #[test]
    fn saving_works_past_empty_space_and_extra_tags() {
        // Real cases: 2048 empty bytes after the tag, or two whole tags in a row (the second one wins when reading).
        let samples = [
            [tag_block("Old"), vec![0; 2048], audio()].concat(),
            [tag_block("Old"), tag_block(&"Older ".repeat(300)), audio()].concat(),
            [tag_block("Old"), vec![0; 1044], tag_block("Older"), vec![0; 3000], audio()].concat(),
            [tag_block("Old"), audio()].concat(),
        ];
        for (index, sample) in samples.iter().enumerate() {
            let file = TempFile::new(&format!("gap-{index}.mp3"), sample);
            let mut tag = tag_for_editing(&file.0).unwrap();
            tag.set_title("New".to_string());
            write_tag(&tag, &file.0).unwrap();
            assert_eq!(read_tag(&file.0).unwrap().title().as_deref(), Some("New"), "sample {index}");
            let saved = std::fs::read(&file.0).unwrap();
            assert_eq!(saved[id3_len(&saved)..], audio(), "sample {index}: the audio must not change");
        }
    }

    #[test]
    fn saving_keeps_fields_the_editor_does_not_show() {
        let frames = [
            frame("TIT2", &text("Old")),
            frame("TSRC", &text("GBBKS0562682\0GBBKS0900484")),
            frame("UFID", b"http://musicbrainz.org\x003dabfc40-33b4"),
            frame("PRIV", b"WM/Provider\0secret"),
        ]
        .concat();
        let file = TempFile::new("fields.mp3", &[id3_header(frames.len()), frames, audio()].concat());
        let mut tag = tag_for_editing(&file.0).unwrap();
        tag.set_title("New".to_string());
        write_tag(&tag, &file.0).unwrap();

        let saved = read_tag(&file.0).unwrap();
        assert_eq!(saved.title().as_deref(), Some("New"));
        assert_eq!(saved.get_strings(&ItemKey::Isrc).collect::<Vec<_>>(), ["GBBKS0562682", "GBBKS0900484"]);
        assert_eq!(saved.get_string(&ItemKey::MusicBrainzRecordingId), Some("3dabfc40-33b4"));
        let bytes = std::fs::read(&file.0).unwrap();
        assert!(bytes.windows(18).any(|part| part == b"WM/Provider\0secret"));
    }

    #[test]
    fn damaged_details_do_not_block_saving() {
        let frames = [
            frame("TIT2", &text("Old")),
            frame("COMM", b"\x03\0\0\0\0a comment"),
            frame("TDRC", &text("2014-19-05T07:00:00")),
        ]
        .concat();
        let file = TempFile::new("details.mp3", &[id3_header(frames.len()), frames, audio()].concat());
        let mut tag = tag_for_editing(&file.0).unwrap();
        tag.set_title("New".to_string());
        write_tag(&tag, &file.0).unwrap();
        let saved = read_tag(&file.0).unwrap();
        assert_eq!(saved.title().as_deref(), Some("New"));
        assert_eq!(saved.comment().as_deref(), Some("a comment"));
        assert_eq!(saved.year(), Some(2014));
    }

    #[test]
    fn unknown_bytes_before_the_audio_are_not_cut() {
        assert_eq!(audio_after_leftovers(&[tag_block("A"), b"something".to_vec(), audio()].concat()), None);
        assert_eq!(audio_after_leftovers(&[tag_block("A"), audio()].concat()), None);
        assert_eq!(audio_after_leftovers(&audio()), None);
        assert_eq!(audio_after_leftovers(&[tag_block("A"), vec![0; 5000]].concat()), None);
    }

    #[test]
    fn a_failed_save_leaves_the_file_alone() {
        let file = TempFile::new("not-audio.mp3", b"this is not audio at all");
        assert!(write_tag(&Tag::new(TagType::Id3v2), &file.0).is_err());
        assert_eq!(std::fs::read(&file.0).unwrap(), b"this is not audio at all");
    }

    /// Manual check on real files: edits a copy of each and compares it with the original.
    /// `TAG_FILES=/copies/of/songs cargo test edit_real_files -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn edit_real_files() {
        let mut failures = Vec::new();
        for entry in std::fs::read_dir(std::env::var("TAG_FILES").expect("set TAG_FILES")).unwrap() {
            let path = entry.unwrap().path();
            if is_apple_double(&path) {
                continue;
            }
            let bytes = std::fs::read(&path).unwrap();
            let name = path.file_name().unwrap().to_string_lossy().to_string();
            let copy = TempFile::new(&name, &bytes);
            let before = read_tag(&path).unwrap_or_else(|| Tag::new(TagType::Id3v2));
            let mut tag = tag_for_editing(&copy.0).unwrap();
            tag.set_title("Edited".to_string());
            tag.set_album("Edited album".to_string());
            let saved = write_tag(&tag, &copy.0);
            let after = read_tag(&copy.0).unwrap_or_else(|| Tag::new(TagType::Id3v2));
            let same_audio = audio_part(&bytes) == audio_part(&std::fs::read(&copy.0).unwrap());
            let quiet = std::env::var("TAG_QUIET").is_ok();
            let good = saved.is_ok()
                && after.title().as_deref() == Some("Edited")
                && after.album().as_deref() == Some("Edited album")
                && after.artist() == before.artist()
                && after.pictures().len() == before.pictures().len()
                && same_audio;
            if !quiet || !good {
                println!(
                "{} {name}: {:?} · {:?} · {} cover(s), {} -> {} fields, title now {:?}, same audio {same_audio}, {saved:?}",
                if good { "ok  " } else { "FAIL" },
                before.title(), before.artist(), before.pictures().len(), before.item_count(), after.item_count(), after.title()
                );
            }
            let fields = |tag: &Tag| -> Vec<String> { tag.items().map(|item| format!("{:?} = {:?}", item.key(), item.value())).collect() };
            let (old, mut new) = (fields(&before), fields(&after));
            for field in old {
                match new.iter().position(|other| *other == field) {
                    Some(index) => drop(new.remove(index)),
                    None => println!("       gone: {} ({name})", field.chars().take(150).collect::<String>()),
                }
            }
            for field in new {
                println!("       new:  {} ({name})", field.chars().take(150).collect::<String>());
            }
            if !good {
                failures.push(name);
            }
        }
        assert!(failures.is_empty(), "{failures:?}");
    }

    /// Everything from the first MPEG frame on; empty for other formats.
    fn audio_part(bytes: &[u8]) -> &[u8] {
        let start = audio_after_leftovers(bytes).unwrap_or(id3_len(bytes));
        if is_mpeg_audio(&bytes[start..]) { &bytes[start..] } else { &[] }
    }

    #[test]
    fn a_missing_file_is_an_error_not_an_empty_tag() {
        assert!(tag_for_editing(Path::new("/nowhere/song.mp3")).is_err());
    }

    #[test]
    fn content_decides_the_type_to_play() {
        assert_eq!(sniff_mime(b"\0\0\0\x1cftypM4A "), Some("audio/mp4"));
        assert_eq!(sniff_mime(b"fLaC\0\0"), Some("audio/flac"));
        assert_eq!(sniff_mime(b"RIFF\0\0\0\0WAVE"), Some("audio/wav"));
        assert_eq!(sniff_mime(&[0xff, 0xfb, 0x90, 0x64]), Some("audio/mpeg"));
        assert_eq!(sniff_mime(b"ID3\x04"), None);
        assert_eq!(sniff_mime(b""), None);
    }
}
