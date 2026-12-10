import { Engine } from './engine.js';
import { bus, clamp, toast } from './util.js';
import { setLang, t } from './i18n.js';
import { applyTheme } from './theme.js';

export const LYR = { IDLE: 0, LOADING: 1, SYNCED: 2, PLAIN: 3, NONE: 4, ERROR: 5 };

export const DEFAULTS = {
  minDurationSec: 15, sortMode: 0, themeMode: 0, darkGreen: false, amoled: false, accentDarkIdx: 2, accentLightIdx: 3, seekSeconds: 10,
  lyricsStyle: 0, lyricsLevel: 2, lyricsCenter: false, eqEnabled: false, eqLevels: [], eqBass: 0, eqLoud: 0,
  fxState: '0,60;0,60;0,60;0,60;0,60', volume: 1, language: 'auto', shuffle: false, repeat: 0
};

const shuffled = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function parseLrc(text) {
  const out = [];
  const stamp = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?]/g;
  for (const raw of (text || '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(stamp)];
    if (!stamps.length) continue;
    const last = stamps[stamps.length - 1];
    const body = raw.slice(last.index + last[0].length).trim();
    for (const m of stamps) {
      const ms = m[3] ? parseInt(m[3].padEnd(3, '0').slice(0, 3), 10) : 0;
      out.push({ timeMs: parseInt(m[1], 10) * 60000 + parseInt(m[2], 10) * 1000 + ms, text: body });
    }
  }
  return out.sort((a, b) => a.timeMs - b.timeMs);
}

class Player {
  constructor() {
    this.engine = new Engine();
    this.prefs = { ...DEFAULTS };
    this.songs = []; this.playlists = []; this.folders = [];
    this.queue = []; this.orig = []; this.qi = -1;
    this.current = null; this.isPlaying = false; this.loading = false; this.positionMs = 0; this.durationMs = 0;
    this.repeat = 0; this.shuffle = false;
    this.lyricsStatus = LYR.IDLE; this.lyricLines = []; this.lyricsPlain = ''; this.lyricsError = ''; this.translated = null;
    this.coverVersion = 0; this.scanning = null; this.songsSeen = 0; this.failures = 0;
    this._lastTrackId = null; this._lyricsToken = 0;
  }

  /* ------------------------------------------------------------- boot */
  async boot() {
    this.prefs = { ...DEFAULTS, ...(await window.wave.prefs.all()) };
    this.version = await window.wave.version();
    setLang(this.prefs.language);
    this.applyTheme();
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.applyTheme());
    this.shuffle = !!this.prefs.shuffle; this.repeat = this.prefs.repeat | 0;

    const e = this.engine;
    e.volume = this.prefs.volume;
    e.eqEnabled = !!this.prefs.eqEnabled;
    if (this.prefs.eqLevels.length) e.eqLevels = this.prefs.eqLevels.slice();
    e.bass = this.prefs.eqBass; e.loud = this.prefs.eqLoud;
    e.onEnded = () => this._ended();
    window.wave.onMediaKey((k) => { if (k === 'toggle') this.toggle(); else if (k === 'next') this.next(); else if (k === 'prev') this.prev(); else if (k === 'pause') this.pause(); });
    window.wave.onOpenFiles((list) => this.playList(list, 0));
    window.wave.lib.onProgress((p) => { this.scanning = p; bus.emit('scan'); });

    const cache = await window.wave.lib.cache();
    this.folders = cache.folders; this.songs = cache.songs; this.songsLoaded = cache.songs.length > 0;
    bus.emit('songs');
    await this.refreshPlaylists();
    const pending = await window.wave.takePendingFiles();
    if (pending.length) this.playList(pending, 0);
    this.rescan();

    setInterval(() => this.tick(), 50);
  }

  async rescan() {
    this.scanning = { done: 0, total: 0 }; bus.emit('scan');
    try { this.songs = await window.wave.lib.scan(); } catch (_) { /* keep the cached list */ }
    this.scanning = null; this.songsLoaded = true;
    this.folders = await window.wave.lib.folders();
    this._refreshCurrentFromSongs();
    bus.emit('songs'); bus.emit('scan');
  }
  _refreshCurrentFromSongs() {
    if (!this.current) return;
    const s = this.songs.find((x) => x.id === this.current.id);
    if (s) { this.current = s; bus.emit('track'); }
  }

  visibleSongs() {
    const min = this.prefs.minDurationSec * 1000;
    return this.songs.filter((s) => s.durationMs >= min);
  }

  /* ------------------------------------------------------------ prefs */
  pref(k) { return this.prefs[k]; }
  setPref(k, v) {
    this.prefs[k] = v;
    window.wave.prefs.set({ [k]: v });
    if (['themeMode', 'darkGreen', 'amoled', 'accentDarkIdx', 'accentLightIdx'].includes(k)) this.applyTheme();
    if (k === 'language') { setLang(v); }
    bus.emit('prefs', k);
  }
  applyTheme() { applyTheme(this.prefs); bus.emit('theme'); }

  /* -------------------------------------------------------- transport */
  playList(list, index) {
    if (!list || !list.length) return;
    this.orig = list.slice();
    if (this.shuffle) { const first = list[index]; this.queue = [first, ...shuffled(list.filter((_, i) => i !== index))]; this.qi = 0; }
    else { this.queue = list.slice(); this.qi = index; }
    this._startCurrent(0);
  }
  shuffleAll() {
    const v = this.visibleSongs(); if (!v.length) return;
    this.shuffle = true; this.setPref('shuffle', true);
    this.playList(v, Math.floor(Math.random() * v.length));
  }

  async _startCurrent(startMs) {
    const song = this.queue[this.qi];
    if (!song) return;
    const changed = !this.current || this.current.id !== song.id || this._lastTrackId !== song.id;
    this.current = song; this.loading = true; this.positionMs = startMs; this.durationMs = song.durationMs || 0;
    if (changed) { this._onSongChanged(song); }
    bus.emit('track'); bus.emit('playstate'); bus.emit('queue');
    try {
      await this.initAudio();
      const ok = await this.engine.load(song, { startMs, autoplay: true });
      if (!ok) return;
      this.loading = false; this.failures = 0; this.isPlaying = true;
      this.durationMs = this.engine.durationMs;
      this.engine.preload(this.queue[this.qi + 1] || (this.repeat === 1 ? this.queue[0] : null));
      bus.emit('playstate'); bus.emit('track');
    } catch (e) {
      this.loading = false; this.isPlaying = false; bus.emit('playstate');
      toast(t('cant_play') + ': ' + song.title);
      if (this.failures++ < 3 && this.qi + 1 < this.queue.length) setTimeout(() => this.next(), 400);
    }
  }

  _onSongChanged(song) {
    this._lastTrackId = song.id;
    this.translated = null;
    if (this.lyricsStatus !== LYR.IDLE || this.lyricsWanted) this.loadLyrics(song);
    window.wave.db.recordPlay(song.id);
    this.songsSeen++;
  }

  toggle() { if (!this.current) return; if (this.engine.playing) this.pause(); else this.play(); }
  async play() { if (!this.current) return; if (this.engine.loaded) { await this.engine.play(); this.isPlaying = true; bus.emit('playstate'); } }
  pause() { this.engine.pause(); this.isPlaying = false; bus.emit('playstate'); }

  next() {
    if (!this.queue.length) return;
    if (this.qi + 1 < this.queue.length) this.qi++;
    else if (this.repeat === 1 || this.shuffle) this.qi = 0;
    else { this.engine.seek(0); return; }
    this._startCurrent(0);
  }
  prev() {
    if (!this.queue.length) return;
    if (this.engine.currentMs() > 3000 || this.qi === 0) { this.seek(0); return; }
    this.qi--;
    this._startCurrent(0);
  }
  _ended() {
    if (this.repeat === 2) { this._startCurrent(0); return; }
    if (this.qi + 1 < this.queue.length) { this.qi++; this._startCurrent(0); }
    else if (this.repeat === 1) { this.qi = 0; this._startCurrent(0); }
    else { this.isPlaying = false; this.engine.seek(0); this.positionMs = 0; bus.emit('playstate'); }
  }
  seek(ms) { this.positionMs = Math.max(0, ms); this.engine.seek(ms); bus.emit('tick'); }
  skip(delta) { this.seek(clamp(this.engine.currentMs() + delta, 0, this.durationMs || 1e12)); }

  tick() {
    if (!this.engine.loaded) return;
    const pos = this.engine.currentMs();
    this.positionMs = pos;
    bus.emit('tick');
  }

  cycleRepeat() { this.repeat = (this.repeat + 1) % 3; this.setPref('repeat', this.repeat); bus.emit('playstate'); }
  toggleShuffle() {
    this.shuffle = !this.shuffle; this.setPref('shuffle', this.shuffle);
    if (this.queue.length && this.current) {
      if (this.shuffle) { this.orig = this.queue.slice(); const rest = this.queue.filter((_, i) => i !== this.qi); this.queue = [this.current, ...shuffled(rest)]; this.qi = 0; }
      else { this.queue = (this.orig.length ? this.orig : this.queue).slice(); this.qi = Math.max(0, this.queue.findIndex((s) => s.id === this.current.id)); }
    }
    bus.emit('playstate'); bus.emit('queue');
  }

  /* ----------------------------------------------------------- queue */
  upNext() { return this.qi < 0 ? [] : this.queue.slice(this.qi); }
  playNext(song) { if (!this.queue.length) return this.playList([song], 0); this.queue.splice(this.qi + 1, 0, song); bus.emit('queue'); }
  addToQueue(song) { if (!this.queue.length) return this.playList([song], 0); this.queue.push(song); bus.emit('queue'); }
  moveInQueue(from, to) {
    if (from === to || from < 1 || to < 1) return;
    const base = this.qi;
    if (base + from >= this.queue.length || base + to >= this.queue.length) return;
    const [m] = this.queue.splice(base + from, 1); this.queue.splice(base + to, 0, m); bus.emit('queue');
  }
  removeFromQueue(pos) { if (pos < 1) return; this.queue.splice(this.qi + pos, 1); bus.emit('queue'); }
  playQueueItem(pos) { const target = this.qi + pos; if (target < this.queue.length) { this.qi = target; this._startCurrent(0); } }

  /* --------------------------------------------------------- lyrics */
  async loadLyrics(song = this.current, force = false) {
    this.lyricsWanted = true;
    const my = ++this._lyricsToken;
    this.lyricLines = []; this.lyricsPlain = ''; this.translated = null;
    if (!song) { this.lyricsStatus = LYR.NONE; bus.emit('lyrics'); return; }
    this.lyricsStatus = LYR.LOADING; bus.emit('lyrics');
    const r = await window.wave.lyrics.load({ id: song.id, title: song.title, artist: song.artist, album: song.album, durationMs: song.durationMs }, force);
    if (my !== this._lyricsToken) return;
    if (r.error) { this.lyricsError = r.error; this.lyricsStatus = LYR.ERROR; }
    else {
      const lines = parseLrc(r.synced);
      if (lines.length) { this.lyricLines = lines; this.lyricsStatus = LYR.SYNCED; }
      else if ((r.plain || '').trim()) { this.lyricsPlain = r.plain; this.lyricsStatus = LYR.PLAIN; }
      else this.lyricsStatus = LYR.NONE;
    }
    bus.emit('lyrics');
  }
  /** Translates the shown lyrics to English; resolves to 'ok' | 'english' | 'failed'. */
  async translateLyrics() {
    const lines = this.lyricsStatus === LYR.SYNCED ? this.lyricLines.map((l) => l.text) : this.lyricsPlain.split(/\r?\n/);
    const r = await window.wave.lyrics.translate(lines);
    if (r.kind === 0) { this.translated = r.lines; bus.emit('lyrics'); return 'ok'; }
    return r.kind === 1 ? 'english' : 'failed';
  }

  /* ------------------------------------------------------- playlists */
  async refreshPlaylists() { this.playlists = await window.wave.pl.list(); bus.emit('playlists'); }
  async createPlaylist(name) { if (!name.trim()) return null; const id = await window.wave.pl.create(name); await this.refreshPlaylists(); return id; }
  async deletePlaylist(p) { await window.wave.pl.remove(p.id); await this.refreshPlaylists(); }
  async addToPlaylist(p, s) { await window.wave.pl.add(p.id, s.id); await this.refreshPlaylists(); }
  async removeFromPlaylist(p, s) { await window.wave.pl.removeSong(p.id, s.id); await this.refreshPlaylists(); }
  async playlistSongs(p) { const ids = await window.wave.pl.songs(p.id); const by = new Map(this.songs.map((s) => [s.id, s])); return ids.map((i) => by.get(i)).filter(Boolean); }
  async playPlaylist(p) { const l = await this.playlistSongs(p); if (l.length) this.playList(l, 0); }

  /* ------------------------------------------------------ song edits */
  updateSong(song) {
    this.songs = this.songs.map((s) => (s.id === song.id ? song : s));
    this.queue = this.queue.map((s) => (s.id === song.id ? song : s));
    if (this.current && this.current.id === song.id) this.current = song;
    this.coverVersion++;
    bus.emit('songs'); bus.emit('track'); bus.emit('queue');
  }
  removeSong(song) {
    this.songs = this.songs.filter((s) => s.id !== song.id);
    const cur = this.current && this.current.id === song.id;
    const idxBefore = this.queue.findIndex((s, i) => s.id === song.id && i < this.qi);
    this.queue = this.queue.filter((s) => s.id !== song.id);
    if (cur) { if (this.qi >= this.queue.length) this.qi = this.queue.length - 1; if (this.qi >= 0) this._startCurrent(0); else { this.engine.unload(); this.current = null; this.isPlaying = false; } }
    else if (idxBefore >= 0) this.qi--;
    bus.emit('songs'); bus.emit('track'); bus.emit('queue'); bus.emit('playstate');
  }

  /* ----------------------------------------------------- eq / effects */
  fxList() { return this.prefs.fxState.split(';').map((p) => { const [o, a] = p.split(','); return { on: o === '1', amount: clamp((parseInt(a, 10) || 60) / 100, 0, 1) }; }); }
  pushFx() { const f = this.fxList(); this.engine.setFx(f.map((x) => (x.on ? x.amount : 0))); }
  setFx(i, on, amount) { const f = this.fxList(); if (on != null) f[i].on = on; if (amount != null) f[i].amount = amount; this.setPref('fxState', f.map((x) => (x.on ? '1' : '0') + ',' + Math.round(x.amount * 100)).join(';')); this.pushFx(); }
  setEqState(patch) {
    const e = this.engine;
    if ('enabled' in patch) this.setPref('eqEnabled', patch.enabled);
    if ('levels' in patch) this.setPref('eqLevels', patch.levels);
    if ('bass' in patch) this.setPref('eqBass', patch.bass);
    if ('loud' in patch) this.setPref('eqLoud', patch.loud);
    e.setEq({ enabled: this.prefs.eqEnabled, levels: this.prefs.eqLevels.length ? this.prefs.eqLevels : new Array(10).fill(0), bass: this.prefs.eqBass, loud: this.prefs.eqLoud });
  }
  async initAudio() { await this.engine.init(); this.pushFx(); this.setEqState({}); }
}

export const player = new Player();
