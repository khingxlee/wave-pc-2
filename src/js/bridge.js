/* Connects the interface to the small Rust backend (Tauri commands) and keeps Wave's data
 * (settings, playlists, per-song tempo/pitch, lyrics cache ...) in JSON files in the app data folder.
 * Everything the UI uses lives under window.wave. */
const T = window.__TAURI__;
const invoke = (cmd, args) => T.core.invoke(cmd, args);

/* ids are derived from the path so they stay the same between runs */
export function idFor(path) {
  const s = path.toLowerCase();
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0').slice(0, 4);
}

class Store {
  constructor(name, defaults) { this.name = name; this.data = JSON.parse(JSON.stringify(defaults)); this.timer = null; }
  async load() {
    try { const raw = await invoke('store_read', { name: this.name }); if (raw) { const p = JSON.parse(raw); if (p && typeof p === 'object') Object.assign(this.data, p); } } catch (_) { /* first run */ }
  }
  save() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 500); }
  flush() { clearTimeout(this.timer); return invoke('store_write', { name: this.name, data: JSON.stringify(this.data) }).catch(() => {}); }
}

const prefs = new Store('prefs', {});
const db = new Store('db', { playlists: [], songSettings: {}, tagOverrides: {}, waveforms: {}, lyrics: {}, plays: {}, nextPlaylist: 1 });
const lib = new Store('library', { folders: null, songs: [] });
const external = new Map();
const paths = new Map();                 // id -> path, used to build cover URLs
window.__songPaths = paths;
const openHandlers = new Set(), progressHandlers = new Set(), foldersHandlers = new Set(), dragHandlers = new Set(), mediaHandlers = new Set();

const withIds = (list) => list.map((s) => ({ ...s, id: idFor(s.path) }));
const remember = (list) => { list.forEach((s) => paths.set(s.id, s.path)); return list; };
const find = (id) => lib.data.songs.find((s) => s.id === id) || external.get(id) || null;
function decorate(s) {
  const o = db.data.tagOverrides[s.id];
  if (!o) return s;
  return { ...s, title: o.title || s.title, artist: o.artist || s.artist, album: o.album || s.album, genre: o.genre || s.genre, year: o.year > 0 ? o.year : s.year, track: o.track > 0 ? o.track : s.track };
}
const all = () => remember(lib.data.songs.map(decorate));

async function readExternal(list) {
  const out = [];
  const parsed = withIds(await invoke('read_tags', { paths: list }));
  for (const s of parsed) {
    const known = lib.data.songs.find((x) => x.id === s.id);
    const song = known || s; if (!known) external.set(s.id, s);
    out.push(decorate(song));
  }
  return remember(out);
}

export const ready = (async () => {
  await Promise.all([prefs.load(), db.load(), lib.load()]);
  if (!lib.data.folders) { const m = await invoke('default_music_dir').catch(() => null); lib.data.folders = m ? [m] : []; lib.save(); }
  remember(lib.data.songs);
  /* keyboard media keys (Play/Pause, Next, Previous), sent by the Rust side even when Wave is in the background */
  T.event.listen('media-key', (e) => mediaHandlers.forEach((f) => f(e.payload)));
  /* files dropped on the window */
  T.event.listen('tauri://drag-enter', () => dragHandlers.forEach((f) => f('enter')));
  T.event.listen('tauri://drag-leave', () => dragHandlers.forEach((f) => f('leave')));
  T.event.listen('tauri://drag-drop', async (e) => {
    dragHandlers.forEach((f) => f('leave'));
    const items = await invoke('classify_paths', { paths: (e.payload && e.payload.paths) || [] });
    let added = false; const files = [];
    for (const [p, isDir] of items) { if (isDir) { if (!lib.data.folders.includes(p)) { lib.data.folders.push(p); added = true; } } else files.push(p); }
    if (added) { lib.save(); foldersHandlers.forEach((f) => f()); }
    if (files.length) { const songs = await readExternal(files); if (songs.length) openHandlers.forEach((f) => f(songs)); }
  });
})();

const unsub = (set, fn) => { set.add(fn); return () => set.delete(fn); };
const b64 = (dataUrl) => (dataUrl || '').split(',')[1] || '';

window.wave = {
  version: () => T.app.getVersion(),
  prefs: { all: async () => prefs.data, set: async (o) => { Object.assign(prefs.data, o); prefs.save(); return true; } },
  lib: {
    cache: async () => ({ songs: all(), folders: lib.data.folders }),
    folders: async () => lib.data.folders,
    scan: async () => {
      const stats = await invoke('list_audio_files', { folders: lib.data.folders });
      const old = new Map(lib.data.songs.map((s) => [s.path, s]));
      const keep = [], need = [];
      for (const st of stats) { const p = old.get(st.path); if (p && p.modified === st.modified && p.sizeBytes === st.sizeBytes) keep.push(p); else need.push(st.path); }
      let done = keep.length; const total = stats.length, parsed = [];
      const emit = () => progressHandlers.forEach((f) => f({ done, total }));
      emit();
      for (let i = 0; i < need.length; i += 40) {
        const chunk = withIds(await invoke('read_tags', { paths: need.slice(i, i + 40) }));
        parsed.push(...chunk); done += chunk.length; emit();
      }
      lib.data.songs = [...keep, ...parsed]; lib.save();
      return all();
    },
    addFolder: async () => { const picked = await invoke('pick_folders'); for (const f of picked) if (!lib.data.folders.includes(f)) lib.data.folders.push(f); lib.save(); return lib.data.folders; },
    removeFolder: async (p) => { lib.data.folders = lib.data.folders.filter((f) => f !== p); lib.save(); return lib.data.folders; },
    onProgress: (fn) => unsub(progressHandlers, fn),
    onFoldersAdded: (fn) => unsub(foldersHandlers, fn),
    onDragState: (fn) => unsub(dragHandlers, fn)
  },
  song: {
    writeTags: async ({ id, tags, cover }) => {
      const s = find(id); if (!s) return { ok: false };
      const clean = { title: String(tags.title || '').trim(), artist: String(tags.artist || '').trim(), album: String(tags.album || '').trim(), genre: String(tags.genre || '').trim(), year: parseInt(tags.year, 10) || 0, track: parseInt(tags.track, 10) || 0 };
      const action = (cover && cover.action) || 'keep';
      let mode = 'file';
      try {
        await invoke('write_tags', { path: s.path, tags: clean, coverAction: action, coverB64: action === 'set' ? b64(cover.dataUrl) : null });
        delete db.data.tagOverrides[id];
        await invoke('set_app_cover', { id, action: 'clear', dataB64: null });
        const [fresh] = withIds(await invoke('read_tags', { paths: [s.path] }));
        if (fresh) { const i = lib.data.songs.findIndex((x) => x.id === id); if (i >= 0) lib.data.songs[i] = fresh; else external.set(id, fresh); lib.save(); }
      } catch (_) {                 // the file can't be written (read-only ...): keep the edit inside Wave
        mode = 'app';
        db.data.tagOverrides[id] = clean;
        if (action !== 'keep') await invoke('set_app_cover', { id, action, dataB64: action === 'set' ? b64(cover.dataUrl) : null }).catch(() => {});
      }
      db.save();
      return { ok: true, mode, song: decorate(find(id)) };
    },
    pickCover: async () => { const r = await invoke('pick_image'); return r ? { dataUrl: `data:${r.mime};base64,${r.dataB64}`, mime: r.mime } : null; },
    saveCover: async (id) => {
      const s = find(id); if (!s) return { ok: false, reason: 'failed' };
      try { const p = await invoke('save_cover', { path: s.path, id, title: decorate(s).title }); return { ok: true, path: p }; }
      catch (e) { return { ok: false, reason: String(e) === 'none' ? 'none' : 'failed' }; }
    },
    reveal: async (id) => { const s = find(id); if (s) await invoke('reveal', { path: s.path }).catch(() => {}); return !!s; },
    trash: async (id) => {
      const s = find(id); if (!s) return false;
      try { await invoke('trash_file', { path: s.path }); lib.data.songs = lib.data.songs.filter((x) => x.id !== id); external.delete(id); lib.save(); return true; } catch (_) { return false; }
    },
    details: async (id) => { const s = find(id); return s ? { path: s.path, sizeBytes: s.sizeBytes, modified: s.modified, ext: s.ext, bitrate: s.bitrate, sampleRate: s.sampleRate, durationMs: s.durationMs } : null; }
  },
  pl: {
    list: async () => db.data.playlists.map((p) => ({ id: p.id, name: p.name, count: p.songs.length })),
    create: async (name) => {
      const n = String(name || '').trim(); if (!n) return null;
      let p = db.data.playlists.find((x) => x.name === n);
      if (!p) { p = { id: db.data.nextPlaylist++, name: n, songs: [] }; db.data.playlists.push(p); db.save(); }
      return p.id;
    },
    remove: async (id) => { db.data.playlists = db.data.playlists.filter((p) => p.id !== id); db.save(); return true; },
    add: async (id, songId) => { const p = db.data.playlists.find((x) => x.id === id); if (p && !p.songs.includes(songId)) { p.songs.push(songId); db.save(); } return true; },
    removeSong: async (id, songId) => { const p = db.data.playlists.find((x) => x.id === id); if (p) { p.songs = p.songs.filter((s) => s !== songId); db.save(); } return true; },
    songs: async (id) => { const p = db.data.playlists.find((x) => x.id === id); return p ? p.songs : []; }
  },
  db: {
    songSettings: async (id) => db.data.songSettings[id] || null,
    saveSongSettings: async (id, tempo, pitch) => { db.data.songSettings[id] = { tempo, pitch }; db.save(); return true; },
    waveform: async (id) => db.data.waveforms[id] || null,
    saveWaveform: async (id, bars) => { db.data.waveforms[id] = bars; db.save(); return true; },
    recordPlay: async (id) => { db.data.plays[id] = (db.data.plays[id] || 0) + 1; db.save(); return true; }
  },
  lyrics: {
    load: async (song, force) => {
      if (force) delete db.data.lyrics[song.id];
      const cached = db.data.lyrics[song.id];
      if (cached) return cached;
      const r = await invoke('fetch_lyrics', { title: song.title, artist: song.artist || '', album: song.album || '', durationSec: Math.round((song.durationMs || 0) / 1000) });
      if (r.error) return { error: r.error };
      const out = { synced: r.synced, plain: r.plain };
      db.data.lyrics[song.id] = out; db.save();
      return out;
    },
    translate: (lines) => invoke('translate_lines', { lines })
  },
  backup: {
    export: async () => {
      const file = await invoke('pick_json_save', { name: 'wave-backup.json' });
      if (!file) return { ok: false, canceled: true };
      const pathOf = (id) => (find(id) || {}).path;
      const out = {
        playlists: db.data.playlists.map((p) => ({ name: p.name, songs: p.songs.map(pathOf).filter(Boolean) })),
        songSettings: Object.entries(db.data.songSettings).map(([id, v]) => ({ path: pathOf(id), tempo: v.tempo, pitch: v.pitch })).filter((x) => x.path)
      };
      await invoke('write_text', { path: file, text: JSON.stringify(out, null, 2) });
      return { ok: true };
    },
    import: async () => {
      const file = await invoke('pick_json_open');
      if (!file) return { ok: false, canceled: true };
      try {
        const root = JSON.parse(await invoke('read_text', { path: file }));
        for (const p of root.playlists || []) {
          let pl = db.data.playlists.find((x) => x.name === p.name);
          if (!pl) { pl = { id: db.data.nextPlaylist++, name: String(p.name), songs: [] }; db.data.playlists.push(pl); }
          for (const sp of p.songs || []) { const id = idFor(String(sp)); if (!pl.songs.includes(id)) pl.songs.push(id); }
        }
        for (const s of root.songSettings || []) db.data.songSettings[idFor(String(s.path))] = { tempo: Math.round(s.tempo), pitch: Number(s.pitch) };
        db.save();
        return { ok: true };
      } catch (_) { return { ok: false }; }
    }
  },
  win: { titleBar: async () => true, openMail: () => invoke('open_mail') },
  takePendingFiles: async () => { const p = await invoke('take_pending'); return p.length ? readExternal(p) : []; },
  onOpenFiles: (fn) => unsub(openHandlers, fn),
  onMediaKey: (fn) => unsub(mediaHandlers, fn)
};

/* make sure nothing is lost when the window closes */
window.addEventListener('beforeunload', () => { prefs.flush(); db.flush(); lib.flush(); });
