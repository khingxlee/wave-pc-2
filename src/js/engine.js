import { audioUrl } from './util.js';

export const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_RANGE_MB = 1200;              // +-12 dB, in millibels like the Android equalizer
/** Equalizer presets in dB per band. */
export const EQ_PRESETS = {
  'Bass boost': [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  'Treble boost': [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  Rock: [5, 4, 3, 1, -1, -1, 1, 3, 4, 5],
  Pop: [-1, 1, 3, 4, 3, 0, -1, -1, 1, 2],
  Jazz: [3, 2, 1, 2, -2, -2, 0, 1, 2, 3],
  Classical: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4],
  Dance: [6, 5, 2, 0, 0, -2, -3, -3, 0, 0],
  Vocal: [-3, -2, -1, 1, 3, 3, 2, 1, 0, -1],
  Electronic: [5, 4, 1, 0, -2, 2, 1, 1, 4, 5]
};

/**
 * Plays decoded songs through the Wave worklet (tempo, pitch, effects) and the equalizer.
 * It owns no playlist logic: PlayerState tells it what to load, play, seek and change.
 */
export class Engine {
  constructor() {
    this.ctx = null; this.node = null;
    this.buffers = new Map();            // path -> Promise<AudioBuffer>  (current + next song)
    this.durationMs = 0;
    this.loaded = false;
    this.playing = false;
    this.token = 0;
    this.posMs = 0; this.posAt = 0; this.speed = 1;
    this.volume = 1;
    this.onEnded = () => {};
    this.onLoaded = () => {};
    this.eqEnabled = false; this.eqLevels = new Array(10).fill(0); this.bass = 0; this.loud = 0;
  }

  init() { return this._init || (this._init = this._doInit()); }

  async _doInit() {
    this.ctx = new AudioContext({ latencyHint: 'playback' });
    await this.ctx.audioWorklet.addModule(new URL('./worklet/wave-processor.js', import.meta.url).href);
    this.node = new AudioWorkletNode(this.ctx, 'wave-processor', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    this.node.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'pos') { this.posMs = (m.frame / this.ctx.sampleRate) * 1000; this.posAt = performance.now(); }
      else if (m.type === 'ended') { this.playing = false; this.onEnded(); }
    };
    const c = this.ctx;
    this.filters = EQ_FREQS.map((f, i) => {
      const b = c.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f; b.Q.value = 1.1; b.gain.value = 0;
      return b;
    });
    this.bassShelf = c.createBiquadFilter(); this.bassShelf.type = 'lowshelf'; this.bassShelf.frequency.value = 110;
    this.loudGain = c.createGain();
    this.limiter = c.createDynamicsCompressor();
    this.limiter.threshold.value = -2; this.limiter.knee.value = 0; this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.003; this.limiter.release.value = 0.12;
    this.master = c.createGain();
    let prev = this.node;
    for (const n of [...this.filters, this.bassShelf, this.loudGain, this.limiter, this.master]) { prev.connect(n); prev = n; }
    prev.connect(c.destination);
    this._applyEq();
    this.setVolume(this.volume);
  }

  /* -------------------------------------------------------- loading */
  _decode(path) {
    if (!this.buffers.has(path)) {
      const p = (async () => {
        const res = await fetch(audioUrl(path));
        if (!res.ok) throw new Error('read ' + res.status);
        return this.ctx.decodeAudioData(await res.arrayBuffer());
      })();
      p.catch(() => this.buffers.delete(path));
      this.buffers.set(path, p);
      while (this.buffers.size > 3) this.buffers.delete(this.buffers.keys().next().value);
    }
    return this.buffers.get(path);
  }

  /** Decodes and starts a song. Returns false if a newer load replaced this one (or the file can't be decoded). */
  async load(song, { startMs = 0, autoplay = true } = {}) {
    await this.init();
    const my = ++this.token;
    this.loaded = false;
    let buf;
    try { buf = await this._decode(song.path); } catch (e) { if (my === this.token) throw e; return false; }
    if (my !== this.token) return false;
    const channels = [];
    for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) channels.push(buf.getChannelData(c).slice());
    this.durationMs = buf.duration * 1000;
    this.posMs = startMs; this.posAt = performance.now();
    this.node.port.postMessage({ type: 'load', channels, startFrame: Math.round(startMs / 1000 * buf.sampleRate), play: autoplay }, channels.map((c) => c.buffer));
    this.loaded = true;
    this.playing = autoplay;
    if (autoplay && this.ctx.state !== 'running') await this.ctx.resume();
    this.onLoaded();
    return true;
  }

  /** Decode the next song in the background so it starts at once. */
  preload(song) { if (song && this.ctx) this._decode(song.path).catch(() => {}); }

  unload() { this.token++; this.loaded = false; this.playing = false; if (this.node) this.node.port.postMessage({ type: 'unload' }); }

  /* -------------------------------------------------------- transport */
  async play() { if (!this.loaded) return; if (this.ctx.state !== 'running') await this.ctx.resume(); this.posAt = performance.now(); this.playing = true; this.node.port.postMessage({ type: 'play' }); }
  pause() { if (!this.loaded) return; this.playing = false; this.node.port.postMessage({ type: 'pause' }); }
  seek(ms) {
    if (!this.loaded) return;
    ms = Math.max(0, Math.min(this.durationMs, ms));
    this.posMs = ms; this.posAt = performance.now();
    this.node.port.postMessage({ type: 'seek', frame: Math.round(ms / 1000 * this.ctx.sampleRate) });
  }
  /** Current position of the original song, smoothed between the worklet's updates. */
  currentMs() {
    if (!this.loaded) return 0;
    const v = this.playing ? this.posMs + (performance.now() - this.posAt) * this.speed : this.posMs;
    return Math.max(0, Math.min(this.durationMs, v));
  }

  setParams(speed, pitchRatio) {
    this.speed = speed;
    if (this.node) this.node.port.postMessage({ type: 'params', speed, pitch: pitchRatio });
  }
  setFx(target) { if (this.node) this.node.port.postMessage({ type: 'fx', target }); }
  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.015);
  }

  /* -------------------------------------------------------- equalizer */
  setEq({ enabled, levels, bass, loud }) {
    if (enabled != null) this.eqEnabled = enabled;
    if (levels) this.eqLevels = levels.slice();
    if (bass != null) this.bass = bass;
    if (loud != null) this.loud = loud;
    this._applyEq();
  }
  _applyEq() {
    if (!this.filters) return;
    const t = this.ctx.currentTime, on = this.eqEnabled;
    this.filters.forEach((f, i) => f.gain.setTargetAtTime(on ? (this.eqLevels[i] || 0) / 100 : 0, t, 0.02));
    this.bassShelf.gain.setTargetAtTime(on ? (this.bass / 1000) * 12 : 0, t, 0.02);
    this.loudGain.gain.setTargetAtTime(on ? Math.pow(10, this.loud / 2000) : 1, t, 0.02);
  }
}
