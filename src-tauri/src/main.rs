// Wave: the small native part. The interface and the audio engine are in ../src (HTML / JS).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::Engine as _;
use lofty::config::{ParseOptions, WriteOptions};
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::prelude::*;
use lofty::probe::Probe;
use lofty::tag::{ItemKey, Tag};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

const EXTS: [&str; 8] = ["mp3", "flac", "wav", "ogg", "oga", "opus", "m4a", "aac"];
const COVER_NAMES: [&str; 5] = ["cover", "folder", "front", "album", "albumart"];

fn is_audio(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn mime_for(ext: &str) -> &'static str {
    match ext {
        "mp3" => "audio/mpeg",
        "flac" => "audio/flac",
        "wav" => "audio/wav",
        "ogg" | "oga" => "audio/ogg",
        "opus" => "audio/opus",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        _ => "",
    }
}

/* ------------------------------------------------------------ library */

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileStat {
    path: String,
    modified: u64,
    size_bytes: u64,
}

fn mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Every audio file below the folders, with size and modification time (cheap; tags are read later).
#[tauri::command]
async fn list_audio_files(folders: Vec<String>) -> Vec<FileStat> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = Vec::new();
        for f in folders {
            let walker = walkdir::WalkDir::new(&f).follow_links(false).into_iter().filter_entry(|e| {
                let n = e.file_name().to_string_lossy();
                !(n.starts_with('.') || n == "$RECYCLE.BIN" || n == "System Volume Information")
            });
            for e in walker.filter_map(|e| e.ok()) {
                if e.file_type().is_file() && is_audio(e.path()) {
                    if let Ok(meta) = e.metadata() {
                        out.push(FileStat {
                            path: e.path().to_string_lossy().to_string(),
                            modified: mtime_ms(&meta),
                            size_bytes: meta.len(),
                        });
                    }
                }
            }
        }
        out
    })
    .await
    .unwrap_or_default()
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct Song {
    path: String,
    folder: String,
    title: String,
    artist: String,
    album: String,
    album_artist: String,
    duration_ms: u64,
    size_bytes: u64,
    ext: String,
    mime: String,
    modified: u64,
    year: u32,
    track: u32,
    genre: String,
    bitrate: u32,
    sample_rate: u32,
}

fn read_song(p: &str) -> Song {
    let path = Path::new(p);
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let mut s = Song {
        path: p.to_string(),
        folder: path.parent().map(|d| d.to_string_lossy().to_string()).unwrap_or_default(),
        title: path.file_stem().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        mime: mime_for(&ext).to_string(),
        ext,
        ..Default::default()
    };
    if let Ok(meta) = fs::metadata(path) {
        s.size_bytes = meta.len();
        s.modified = mtime_ms(&meta);
    }
    let parsed = Probe::open(path).and_then(|pr| pr.options(ParseOptions::new().read_cover_art(false)).read());
    if let Ok(tagged) = parsed {
        let props = tagged.properties();
        s.duration_ms = props.duration().as_millis() as u64;
        s.bitrate = props.audio_bitrate().unwrap_or(0);
        s.sample_rate = props.sample_rate().unwrap_or(0);
        if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
            if let Some(t) = tag.title() {
                if !t.trim().is_empty() {
                    s.title = t.to_string();
                }
            }
            s.artist = tag.artist().map(|v| v.to_string()).unwrap_or_default();
            s.album = tag.album().map(|v| v.to_string()).unwrap_or_default();
            s.album_artist = tag.get_string(&ItemKey::AlbumArtist).unwrap_or("").to_string();
            s.genre = tag.genre().map(|v| v.to_string()).unwrap_or_default();
            s.year = tag.year().unwrap_or(0);
            s.track = tag.track().unwrap_or(0);
        }
    }
    s
}

/// Reads the tags of many files at once (four worker threads), in the order given.
#[tauri::command]
async fn read_tags(paths: Vec<String>) -> Vec<Song> {
    tauri::async_runtime::spawn_blocking(move || {
        let workers = 4usize;
        let chunk = ((paths.len() + workers - 1) / workers).max(1);
        let mut out: Vec<Song> = Vec::with_capacity(paths.len());
        std::thread::scope(|sc| {
            let handles: Vec<_> = paths
                .chunks(chunk)
                .map(|c| sc.spawn(move || c.iter().map(|p| read_song(p)).collect::<Vec<Song>>()))
                .collect();
            for h in handles {
                if let Ok(v) = h.join() {
                    out.extend(v);
                }
            }
        });
        out
    })
    .await
    .unwrap_or_default()
}

/* -------------------------------------------------------------- covers */

fn data_dir(app: &AppHandle) -> PathBuf {
    app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("Wave"))
}

fn sniff_mime(data: &[u8]) -> &'static str {
    if data.starts_with(&[0x89, 0x50, 0x4E, 0x47]) {
        "image/png"
    } else {
        "image/jpeg"
    }
}

/// Picture of a song: a custom one saved by the tag editor, the embedded one, or cover.jpg next to the file.
fn cover_for(app: &AppHandle, path: &str, id: &str) -> Option<(Vec<u8>, String)> {
    let covers = data_dir(app).join("covers");
    if !id.is_empty() {
        if covers.join(format!("{id}.none")).exists() {
            return None;
        }
        if let Ok(b) = fs::read(covers.join(format!("{id}.img"))) {
            let m = sniff_mime(&b).to_string();
            return Some((b, m));
        }
    }
    if let Ok(tagged) = Probe::open(path).and_then(|p| p.read()) {
        for tag in tagged.tags() {
            if let Some(pic) = tag.pictures().first() {
                let mime = pic.mime_type().map(|m| m.to_string()).unwrap_or_else(|| sniff_mime(pic.data()).to_string());
                return Some((pic.data().to_vec(), mime));
            }
        }
    }
    let dir = Path::new(path).parent()?;
    let names: Vec<_> = fs::read_dir(dir).ok()?.filter_map(|e| e.ok()).collect();
    for want in COVER_NAMES {
        for e in &names {
            let p = e.path();
            let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
            let stem = p.file_stem().and_then(|x| x.to_str()).unwrap_or("").to_ascii_lowercase();
            if stem == want && ["jpg", "jpeg", "png"].contains(&ext.as_str()) {
                if let Ok(b) = fs::read(&p) {
                    let m = sniff_mime(&b).to_string();
                    return Some((b, m));
                }
            }
        }
    }
    None
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 3 <= b.len() {
            if let Some(Ok(v)) = s.get(i + 1..i + 3).map(|h| u8::from_str_radix(h, 16)) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn query_param(q: &str, key: &str) -> String {
    for part in q.split('&') {
        if let Some((k, v)) = part.split_once('=') {
            if k == key {
                return percent_decode(v);
            }
        }
    }
    String::new()
}

#[tauri::command]
async fn save_cover(app: AppHandle, path: String, id: String, title: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (data, mime) = cover_for(&app, &path, &id).ok_or("none")?;
        let dir = app.path().picture_dir().map_err(|e| e.to_string())?.join("Wave");
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let safe: String = title
            .chars()
            .map(|c| if "\\/:*?\"<>|".contains(c) { '_' } else { c })
            .take(80)
            .collect();
        let file = dir.join(format!("{}.{}", if safe.is_empty() { "cover" } else { &safe }, if mime == "image/png" { "png" } else { "jpg" }));
        fs::write(&file, data).map_err(|e| e.to_string())?;
        let _ = tauri_plugin_opener::reveal_item_in_dir(&file);
        Ok(file.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/* ---------------------------------------------------------------- tags */

#[derive(Deserialize)]
struct TagsIn {
    title: String,
    artist: String,
    album: String,
    genre: String,
    year: u32,
    track: u32,
}

/// Writes tags (and a new or removed cover) straight into the file. Works for mp3, flac, m4a, ogg, opus, wav.
#[tauri::command]
async fn write_tags(path: String, tags: TagsIn, cover_action: String, cover_b64: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut tagged = Probe::open(&path)
            .and_then(|p| p.read())
            .map_err(|e| e.to_string())?;
        if tagged.primary_tag().is_none() {
            let tt = tagged.primary_tag_type();
            tagged.insert_tag(Tag::new(tt));
        }
        let tag = tagged.primary_tag_mut().ok_or("no tag")?;
        let set = |tag: &mut Tag, key: ItemKey, v: &str| {
            tag.remove_key(&key);
            if !v.is_empty() {
                tag.insert_text(key, v.to_string());
            }
        };
        set(tag, ItemKey::TrackTitle, &tags.title);
        set(tag, ItemKey::TrackArtist, &tags.artist);
        set(tag, ItemKey::AlbumTitle, &tags.album);
        set(tag, ItemKey::Genre, &tags.genre);
        if tags.year > 0 { tag.set_year(tags.year); } else { tag.remove_year(); }
        if tags.track > 0 { tag.set_track(tags.track); } else { tag.remove_track(); }
        match cover_action.as_str() {
            "remove" => {
                tag.remove_picture_type(PictureType::CoverFront);
            }
            "set" => {
                if let Some(b64) = cover_b64 {
                    let raw = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
                    let mime = if sniff_mime(&raw) == "image/png" { MimeType::Png } else { MimeType::Jpeg };
                    tag.remove_picture_type(PictureType::CoverFront);
                    tag.push_picture(Picture::new_unchecked(PictureType::CoverFront, Some(mime), None, raw));
                }
            }
            _ => {}
        }
        tag.save_to_path(&path, WriteOptions::default()).map_err(|e| e.to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Used when a file can't be written to: remembers the cover inside Wave's own folder.
#[tauri::command]
fn set_app_cover(app: AppHandle, id: String, action: String, data_b64: Option<String>) -> Result<(), String> {
    let dir = data_dir(&app).join("covers");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let (img, none) = (dir.join(format!("{id}.img")), dir.join(format!("{id}.none")));
    let _ = fs::remove_file(&img);
    let _ = fs::remove_file(&none);
    match action.as_str() {
        "remove" => fs::write(none, b"").map_err(|e| e.to_string()),
        "set" => {
            let raw = base64::engine::general_purpose::STANDARD
                .decode(data_b64.unwrap_or_default())
                .map_err(|e| e.to_string())?;
            fs::write(img, raw).map_err(|e| e.to_string())
        }
        _ => Ok(()),
    }
}

/* -------------------------------------------------------- files, dialogs */

#[tauri::command]
fn trash_file(path: String) -> Result<(), String> {
    trash::delete(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn reveal(path: String) -> Result<(), String> {
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_mail(app: AppHandle) {
    let _ = app.opener().open_url("mailto:vellora099@gmail.com?subject=Wave%20support", None::<&str>);
}

#[tauri::command]
fn default_music_dir(app: AppHandle) -> Option<String> {
    app.path().audio_dir().ok().map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
async fn pick_folders(app: AppHandle) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .blocking_pick_folders()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|p| p.into_path().ok())
            .map(|p| p.to_string_lossy().to_string())
            .collect()
    })
    .await
    .unwrap_or_default()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImageOut {
    data_b64: String,
    mime: String,
}

#[tauri::command]
async fn pick_image(app: AppHandle) -> Option<ImageOut> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = app
            .dialog()
            .file()
            .add_filter("Images", &["jpg", "jpeg", "png"])
            .blocking_pick_file()?
            .into_path()
            .ok()?;
        let raw = fs::read(p).ok()?;
        Some(ImageOut { mime: sniff_mime(&raw).to_string(), data_b64: base64::engine::general_purpose::STANDARD.encode(raw) })
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
async fn pick_json_save(app: AppHandle, name: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog().file().set_file_name(name).add_filter("JSON", &["json"]).blocking_save_file()?.into_path().ok().map(|p| p.to_string_lossy().to_string())
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
async fn pick_json_open(app: AppHandle) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog().file().add_filter("JSON", &["json"]).blocking_pick_file()?.into_path().ok().map(|p| p.to_string_lossy().to_string())
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
fn write_text(path: String, text: String) -> Result<(), String> {
    fs::write(path, text).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    fs::read_to_string(path).map_err(|e| e.to_string())
}

/// Audio files given on the command line ("Open with Wave"), handed over once.
#[tauri::command]
fn take_pending() -> Vec<String> {
    static TAKEN: AtomicBool = AtomicBool::new(false);
    if TAKEN.swap(true, Ordering::SeqCst) {
        return Vec::new();
    }
    std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with("--") && is_audio(Path::new(a)) && Path::new(a).exists())
        .collect()
}

/// Which of these paths are folders (for dropped items).
#[tauri::command]
fn classify_paths(paths: Vec<String>) -> Vec<(String, bool)> {
    paths.into_iter().map(|p| { let d = Path::new(&p).is_dir(); (p, d) }).collect()
}

/* ------------------------------------------------------ small JSON store */

#[tauri::command]
fn store_read(app: AppHandle, name: String) -> Option<String> {
    fs::read_to_string(data_dir(&app).join(format!("{name}.json"))).ok()
}

#[tauri::command]
fn store_write(app: AppHandle, name: String, data: String) -> Result<(), String> {
    let dir = data_dir(&app);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("{name}.json"));
    let tmp = dir.join(format!("{name}.json.tmp"));
    fs::write(&tmp, data).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &file).map_err(|e| e.to_string())
}

/* ------------------------------------------------------ lyrics (LRCLIB) */

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout(Duration::from_secs(15))
        .user_agent("Wave/7.1 (Windows)")
        .build()
}

fn enc(s: &str) -> String {
    let mut o = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            o.push(b as char);
        } else {
            o.push_str(&format!("%{:02X}", b));
        }
    }
    o
}

/// Ok(None) = "not found" (a normal answer), Err = network problem.
fn http_get(url: &str) -> Result<Option<String>, String> {
    let ag = agent();
    let mut last = String::from("network");
    for attempt in 0..3 {
        match ag.get(url).set("Accept", "application/json").call() {
            Ok(r) => return r.into_string().map(Some).map_err(|e| e.to_string()),
            Err(ureq::Error::Status(code, _)) if (400..500).contains(&code) && code != 408 && code != 429 => return Ok(None),
            Err(ureq::Error::Status(code, _)) => last = format!("HTTP {code}"),
            Err(e) => last = e.to_string().chars().take(80).collect(),
        }
        if attempt < 2 {
            std::thread::sleep(Duration::from_millis(500 * (attempt + 1)));
        }
    }
    Err(last)
}

#[derive(Serialize, Default)]
struct LyricsOut {
    synced: String,
    plain: String,
    error: Option<String>,
}

fn lyr_from(v: &serde_json::Value) -> (String, String) {
    let g = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    (g("syncedLyrics"), g("plainLyrics"))
}

#[tauri::command]
async fn fetch_lyrics(title: String, artist: String, album: String, duration_sec: u32) -> LyricsOut {
    tauri::async_runtime::spawn_blocking(move || {
        const BASE: &str = "https://lrclib.net/api/";
        let mut failed: Option<String> = None;
        if !artist.is_empty() && !album.is_empty() && duration_sec > 0 {
            let url = format!("{BASE}get?track_name={}&artist_name={}&album_name={}&duration={}", enc(&title), enc(&artist), enc(&album), duration_sec);
            match http_get(&url) {
                Ok(Some(body)) => {
                    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&body) {
                        let (s, p) = lyr_from(&v);
                        if !s.trim().is_empty() || !p.trim().is_empty() {
                            return LyricsOut { synced: s, plain: p, error: None };
                        }
                    }
                }
                Ok(None) => {}
                Err(e) => failed = Some(e),
            }
        }
        let q = if artist.is_empty() { title.clone() } else { format!("{artist} {title}") };
        match http_get(&format!("{BASE}search?q={}", enc(&q))) {
            Ok(body) => {
                let arr: Vec<serde_json::Value> = body.and_then(|b| serde_json::from_str(&b).ok()).unwrap_or_default();
                let mut best: Option<(String, String)> = None;
                for item in &arr {
                    let (s, p) = lyr_from(item);
                    if s.trim().is_empty() && p.trim().is_empty() { continue; }
                    if !s.trim().is_empty() { return LyricsOut { synced: s, plain: p, error: None }; }
                    if best.is_none() { best = Some((s, p)); }
                }
                let (s, p) = best.unwrap_or_default();
                LyricsOut { synced: s, plain: p, error: None }
            }
            Err(e) => LyricsOut { error: Some(failed.unwrap_or(e)), ..Default::default() },
        }
    })
    .await
    .unwrap_or_default()
}

#[derive(Serialize, Default)]
struct TransOut {
    kind: u8, // 0 ok, 1 already English, 2 failed
    lines: Vec<String>,
}

fn translate_request(text: &str) -> Result<(String, String), String> {
    let url = format!("https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q={}", enc(text));
    let v: serde_json::Value = agent().get(&url).call().map_err(|e| e.to_string())?.into_json().map_err(|e| e.to_string())?;
    let mut out = String::new();
    if let Some(segs) = v.get(0).and_then(|s| s.as_array()) {
        for s in segs {
            out.push_str(s.get(0).and_then(|x| x.as_str()).unwrap_or(""));
        }
    }
    let src = v.get(2).and_then(|x| x.as_str()).unwrap_or("").to_string();
    Ok((out.trim_end_matches('\n').to_string(), src))
}

#[tauri::command]
async fn translate_lines(lines: Vec<String>) -> TransOut {
    tauri::async_runtime::spawn_blocking(move || {
        let mut out: Vec<String> = Vec::with_capacity(lines.len());
        let mut i = 0;
        while i < lines.len() {
            let end = (i + 12).min(lines.len());
            let group = &lines[i..end];
            if group.iter().all(|l| l.trim().is_empty()) {
                out.extend(group.iter().cloned());
            } else {
                let (text, src) = match translate_request(&group.join("\n")) { Ok(v) => v, Err(_) => return TransOut { kind: 2, lines: vec![] } };
                if src == "en" && i == 0 { return TransOut { kind: 1, lines: vec![] }; }
                let parts: Vec<&str> = text.split('\n').collect();
                if parts.len() == group.len() {
                    out.extend(parts.iter().map(|s| s.to_string()));
                } else {
                    for l in group {
                        if l.trim().is_empty() { out.push(String::new()); }
                        else { match translate_request(l) { Ok((t, _)) => out.push(t), Err(_) => return TransOut { kind: 2, lines: vec![] } } }
                    }
                }
            }
            i = end;
        }
        TransOut { kind: 0, lines: out }
    })
    .await
    .unwrap_or(TransOut { kind: 2, lines: vec![] })
}

/* ----------------------------------------------------------------- main */

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    let key = match shortcut.key {
                        Code::MediaPlayPause => "toggle",
                        Code::MediaTrackNext => "next",
                        Code::MediaTrackPrevious => "prev",
                        Code::MediaStop => "pause",
                        _ => return,
                    };
                    let _ = app.emit("media-key", key);
                })
                .build(),
        )
        // pictures and audio are served on worker threads, so the window never waits for a file read
        .register_asynchronous_uri_scheme_protocol("wavecover", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let uri = request.uri().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let path = percent_decode(uri.path().trim_start_matches('/'));
                let id = query_param(uri.query().unwrap_or(""), "id");
                let resp = match cover_for(&app, &path, &id) {
                    Some((data, mime)) => tauri::http::Response::builder()
                        .header("Content-Type", mime)
                        .header("Access-Control-Allow-Origin", "*")
                        .header("Cache-Control", "no-store")
                        .body(data)
                        .unwrap(),
                    None => tauri::http::Response::builder().status(404).header("Access-Control-Allow-Origin", "*").body(Vec::new()).unwrap(),
                };
                responder.respond(resp);
            });
        })
        .register_asynchronous_uri_scheme_protocol("waveaudio", |_ctx, request, responder| {
            let uri = request.uri().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let path = percent_decode(uri.path().trim_start_matches('/'));
                let p = Path::new(&path);
                let bytes = if is_audio(p) { fs::read(p).ok() } else { None };
                let resp = match bytes {
                    Some(data) => tauri::http::Response::builder()
                        .header("Content-Type", mime_for(&p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase()))
                        .header("Access-Control-Allow-Origin", "*")
                        .header("Cache-Control", "no-store")
                        .body(data)
                        .unwrap(),
                    None => tauri::http::Response::builder().status(404).header("Access-Control-Allow-Origin", "*").body(Vec::new()).unwrap(),
                };
                responder.respond(resp);
            });
        })
        .setup(|app| {
            // Open inside the usable screen area (never under the taskbar), centred.
            if let Some(w) = app.get_webview_window("main") {
                let monitor = w.current_monitor().ok().flatten().or_else(|| w.primary_monitor().ok().flatten());
                if let Some(m) = monitor {
                    let sf = m.scale_factor();
                    let wa = m.work_area();
                    let (aw, ah) = (wa.size.width as f64 / sf, wa.size.height as f64 / sf);
                    let width = (aw - 40.0).min(1240.0).max(640.0).min(aw);
                    let height = (ah - 40.0).min(800.0).max(480.0).min(ah);
                    let _ = w.set_size(tauri::LogicalSize::new(width, height));
                    let x = wa.position.x + (((wa.size.width as f64) - width * sf) / 2.0) as i32;
                    let y = wa.position.y + (((wa.size.height as f64) - height * sf) / 2.0) as i32;
                    let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
                }
                let _ = w.show();
            }
            // keyboard media keys work even while Wave is in the background (ignored if another app already owns them)
            for code in [Code::MediaPlayPause, Code::MediaTrackNext, Code::MediaTrackPrevious, Code::MediaStop] {
                let _ = app.global_shortcut().register(Shortcut::new(None, code));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_audio_files, read_tags, save_cover, write_tags, set_app_cover, trash_file, reveal, open_mail,
            default_music_dir, pick_folders, pick_image, pick_json_save, pick_json_open, write_text, read_text,
            take_pending, classify_paths, store_read, store_write, fetch_lyrics, translate_lines
        ])
        .run(tauri::generate_context!())
        .expect("error while running Wave");
}
