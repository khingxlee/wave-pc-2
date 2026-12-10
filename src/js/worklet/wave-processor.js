/* Wave audio engine (runs inside an AudioWorklet).
 *
 *  - Stretcher: tempo + pitch, independent, glides live (WSOLA time-scaling followed by a cubic resampler).
 *    This is a port of the Android Stretcher (service/Stretcher.kt) / dsp/stretch_ref.py.
 *  - Effects:   underwater, muffle, reverb, echo, 8D. Port of EffectsProcessor.kt / dsp/fx_ref.py.
 *  - WaveProcessor: plays a decoded song through both, reports the position of the ORIGINAL song.
 *
 * The file also works under Node (module.exports) so the DSP can be tested without a browser.
 */
'use strict';

/* ------------------------------------------------------------------ Fifo */
class Fifo {
  constructor(channels, initial) {
    this.ch = channels;
    this.data = [];
    for (let c = 0; c < channels; c++) this.data.push(new Float32Array(initial));
    this.base = 0;
    this.len = 0;
  }
  end() { return this.base + this.len; }
  ensure(extra) {
    if (this.len + extra > this.data[0].length) {
      const size = Math.max(this.data[0].length * 2, this.len + extra);
      for (let c = 0; c < this.ch; c++) {
        const nd = new Float32Array(size);
        nd.set(this.data[c].subarray(0, this.len));
        this.data[c] = nd;
      }
    }
  }
  drop(count) {
    if (count <= 0) return;
    const n = Math.min(count, this.len);
    for (let c = 0; c < this.ch; c++) this.data[c].copyWithin(0, n, this.len);
    this.base += n;
    this.len -= n;
  }
  clear() { this.base = 0; this.len = 0; }
}

/* ------------------------------------------------------------- Stretcher */
class Stretcher {
  constructor(fs, nc) {
    this.fs = fs;
    this.nc = nc;
    let size = 1024;
    while (size < 0.04 * fs) size *= 2;
    this.n = size;
    this.hs = size >> 1;
    this.d = this.hs >> 1;
    this.win = new Float32Array(size);
    for (let i = 0; i < size; i++) this.win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size);
    this.win0 = this.win.slice();
    for (let i = 0; i < this.hs; i++) this.win0[i] = 1;
    const tau = 0.07;
    this.aF = 1 - Math.exp(-(this.hs / fs) / tau);
    this.aP = 1 - Math.exp(-1 / (tau * fs));
    this.speedT = 1; this.pitchT = 1;
    this.x = new Fifo(nc, 16384);
    this.s1 = new Fifo(nc, 16384);
    this.acc = [];
    for (let c = 0; c < nc; c++) this.acc.push(new Float32Array(size));
    this.out = [];
    for (let c = 0; c < nc; c++) this.out.push(new Float32Array(8192));
    this.outLen = 0;
    this.cpOut = new Float64Array(256);
    this.cpIn = new Float64Array(256);
    this.mon = new Float32Array(2 * this.d + this.hs + 8);
    this.ref = new Float32Array(this.hs);
    this.frameIn = [];
    this.reset();
  }

  reset() {
    this.x.clear();
    this.s1.clear();
    for (let c = 0; c < this.nc; c++) this.acc[c].fill(0);
    this.a = 0; this.prev = -1; this.k = 0;
    this.frameIn.length = 0; this.frameBase = 0;
    this.rp = 0;
    this.speedC = this.speedT; this.pitchC = this.pitchT; this.p = this.pitchT;
    this.started = false;
    this.outTotal = 0; this.outLen = 0;
    this.cpCount = 0; this.lastCp = 0;
  }

  setTargets(speed, pitch) {
    this.speedT = speed;
    this.pitchT = pitch;
    if (!this.started) { this.speedC = speed; this.pitchC = pitch; this.p = pitch; }
  }

  /** Feeds [frames] frames starting at [start] of the per-channel arrays [src]. Output is left in out / outLen. */
  process(src, start, frames) {
    this.started = true;
    this.outLen = 0;
    const x = this.x;
    x.ensure(frames);
    for (let c = 0; c < this.nc; c++) x.data[c].set(src[c].subarray(start, start + frames), x.len);
    x.len += frames;
    this._processFrames();
    this._resample();
  }

  /** Pushes silence through so everything still inside comes out. */
  finish() {
    const frames = 3 * this.n;
    const pad = [];
    for (let c = 0; c < this.nc; c++) pad.push(new Float32Array(frames));
    this.process(pad, 0, frames);
  }

  _processFrames() {
    const { n, hs, d, nc, x, s1, acc } = this;
    for (;;) {
      const inEnd = x.end();
      const center = Math.round(this.a);
      if (inEnd < center + d + n) break;
      const first = this.k === 0;
      if (!first) {
        this.speedC += (this.speedT - this.speedC) * this.aF;
        this.pitchC += (this.pitchT - this.pitchC) * this.aF;
      }
      const t = this.speedC / Math.max(this.p, 1e-3);
      let s;
      if (first) {
        s = Math.max(0, center);
      } else {
        const lo = Math.max(0, center - d);
        const hi = center + d;
        if (Math.abs(t - 1) < 1e-4) s = Math.max(0, Math.min(center, hi));
        else s = this._bestStart(lo, hi);
      }
      const off = s - x.base;
      const w = first ? this.win0 : this.win;
      s1.ensure(hs);
      for (let c = 0; c < nc; c++) {
        const src = x.data[c];
        const ac = acc[c];
        for (let i = 0; i < n; i++) ac[i] += src[off + i] * w[i];
        s1.data[c].set(ac.subarray(0, hs), s1.len);
        ac.copyWithin(0, hs, n);
        ac.fill(0, hs, n);
      }
      s1.len += hs;
      this.frameIn.push(s);
      this.prev = s;
      this.a += hs * t;
      this.k++;
    }
    const keepFrom = Math.max(0, Math.min(this.prev >= 0 ? this.prev : 0, Math.round(this.a) - d) - n);
    if (keepFrom - x.base > 4 * n) x.drop(keepFrom - x.base);
  }

  /** Where between lo and hi the song continues most smoothly from the previous window. */
  _bestStart(lo, hi) {
    const { hs, mon, ref } = this;
    const cont = this.prev + hs;
    const total = (hi - lo) + hs;
    for (let i = 0; i < total; i++) mon[i] = this._mono(lo + i);
    for (let i = 0; i < hs; i++) ref[i] = this._mono(cont + i);
    let best = -1e30, bs = lo;
    const span = hi - lo;
    for (let cnd = 0; cnd <= span; cnd += 4) {
      let dot = 0, en = 0;
      for (let j = 0; j < hs; j += 4) { const v = mon[cnd + j]; dot += v * ref[j]; en += v * v; }
      const sc = dot / Math.sqrt(en + 1e-9);
      if (sc > best) { best = sc; bs = lo + cnd; }
    }
    best = -1e30;
    let chosen = bs;
    const from = Math.max(lo, bs - 3), to = Math.min(hi, bs + 3);
    for (let c = from; c <= to; c++) {
      const o = c - lo;
      let dot = 0, en = 0;
      for (let j = 0; j < hs; j++) { const v = mon[o + j]; dot += v * ref[j]; en += v * v; }
      const sc = dot / Math.sqrt(en + 1e-9);
      if (sc > best) { best = sc; chosen = c; }
    }
    return chosen;
  }

  _mono(absIndex) {
    const i = absIndex - this.x.base;
    return this.nc === 2 ? (this.x.data[0][i] + this.x.data[1][i]) * 0.5 : this.x.data[0][i];
  }

  _inPos(s1Index) {
    const f = Math.floor(s1Index / this.hs);
    let j = f - this.frameBase;
    if (j < 0) j = 0;
    if (j >= this.frameIn.length) j = this.frameIn.length - 1;
    if (j < 0) return 0;
    return this.frameIn[j] + (s1Index - f * this.hs);
  }

  _addCheckpoint(outFrame, position) {
    if (this.cpCount === this.cpOut.length) {
      const h = this.cpOut.length >> 1;
      this.cpOut.copyWithin(0, h); this.cpIn.copyWithin(0, h);
      this.cpCount = h;
    }
    this.cpOut[this.cpCount] = outFrame;
    this.cpIn[this.cpCount] = position;
    this.cpCount++;
  }

  _ensureOut(extra) {
    if (this.outLen + extra > this.out[0].length) {
      const size = Math.max(this.out[0].length * 2, this.outLen + extra);
      for (let c = 0; c < this.nc; c++) {
        const nd = new Float32Array(size);
        nd.set(this.out[c].subarray(0, this.outLen));
        this.out[c] = nd;
      }
    }
  }

  /** Stage 2: read stage 1 at the (gliding) pitch ratio, cubic interpolation. */
  _resample() {
    const { s1, nc } = this;
    const s1End = s1.end();
    let rpl = this.rp, pc = this.p;
    const pt = this.pitchT, ap = this.aP;
    const need = Math.trunc((s1End - rpl) / Math.max(pc, 0.05)) + 16;
    if (need > 0) this._ensureOut(need);
    for (;;) {
      const i = Math.floor(rpl);
      if (i + 2 >= s1End) break;
      const o = i - s1.base;
      if (o < 0) { rpl = s1.base + 1; continue; }
      if (this.outLen >= this.out[0].length) this._ensureOut(4096);
      const tt = rpl - i;
      for (let c = 0; c < nc; c++) {
        const dd = s1.data[c];
        const y1 = dd[o];
        const y0 = o >= 1 ? dd[o - 1] : y1;
        const y2 = dd[o + 1], y3 = dd[o + 2];
        this.out[c][this.outLen] = y1 + 0.5 * tt * (y2 - y0 + tt * (2 * y0 - 5 * y1 + 4 * y2 - y3 + tt * (3 * (y1 - y2) + y3 - y0)));
      }
      this.outLen++;
      this.outTotal++;
      if (this.outTotal - this.lastCp >= 256) {
        this._addCheckpoint(this.outTotal, this._inPos(rpl));
        this.lastCp = this.outTotal;
      }
      rpl += pc;
      pc += (pt - pc) * ap;
    }
    this.rp = rpl; this.p = pc;
    const drop = Math.floor(this.rp) - 2 - s1.base;
    if (drop > 4 * this.n) {
      s1.drop(drop);
      const fdrop = Math.trunc(s1.base / this.hs) - this.frameBase;
      if (fdrop > 2) { this.frameIn.splice(0, fdrop - 2); this.frameBase += fdrop - 2; }
    }
  }

  /** Position (frames) in the ORIGINAL song of a frame of output counted since the stream began. */
  mediaPosFrames(outFrame) {
    const n = this.cpCount;
    if (n === 0) return outFrame;
    if (outFrame <= this.cpOut[0]) return this.cpIn[0] - (this.cpOut[0] - outFrame) * this.speedC;
    for (let i = 1; i < n; i++) {
      if (outFrame <= this.cpOut[i]) {
        const f0 = this.cpOut[i - 1], f1 = this.cpOut[i];
        return this.cpIn[i - 1] + (this.cpIn[i] - this.cpIn[i - 1]) * (outFrame - f0) / Math.max(1, f1 - f0);
      }
    }
    return this.cpIn[n - 1] + (outFrame - this.cpOut[n - 1]) * this.speedC;
  }
}

/* --------------------------------------------------------------- Effects */
const UNDERWATER = 0, MUFFLE = 1, REVERB = 2, ECHO = 3, EIGHT_D = 4;
const EPS = 0.0005;
const COMB = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLP = [556, 441, 341, 225];
const SPREAD = 23;
const mod = (a, m) => ((a % m) + m) % m;

class Biquad {
  constructor(fs, fc, q) {
    const w0 = 2 * Math.PI * fc / fs;
    const c = Math.cos(w0), alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = (1 - c) / 2 / a0; this.b1 = (1 - c) / a0; this.b2 = this.b0;
    this.a1 = -2 * c / a0; this.a2 = (1 - alpha) / a0;
    this.z1 = 0; this.z2 = 0;
  }
  run(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
  clear() { this.z1 = 0; this.z2 = 0; }
}
const onePole = (fs, fc) => 1 - Math.exp(-2 * Math.PI * fc / fs);

class Effects {
  constructor(fs) {
    this.fs = fs;
    this.k = 1 - Math.exp(-1 / (0.03 * fs));
    this.s = new Float64Array(5);
    this.target = new Float64Array(5);
    this.was = [false, false, false, false, false];
    this.act = [false, false, false, false, false];
    this.l = 0; this.r = 0;                      // result of frame()
    const sc = fs / 44100;
    // underwater
    this.wd = [new Float32Array(256), new Float32Array(256)]; this.wi = 0; this.wph = 0;
    this.wlp = [new Biquad(fs, 1100, 0.9), new Biquad(fs, 1100, 0.9)];
    // muffle
    this.mlp = [new Biquad(fs, 700, 0.7071), new Biquad(fs, 700, 0.7071)];
    // 8D
    this.ring = new Float32Array(128); this.ri = 0; this.theta = 0;
    this.a4k = onePole(fs, 4000); this.a25k = onePole(fs, 2500);
    this.far = [0, 0]; this.back = [0, 0];
    // echo
    this.D = Math.round(0.32 * fs);
    this.eb = [new Float32Array(this.D), new Float32Array(this.D)]; this.ei = 0;
    this.ed = [0, 0]; this.aD = onePole(fs, 3500);
    // reverb
    this.cbuf = []; this.abuf = []; this.cidx = []; this.aidx = []; this.cfil = [];
    for (let ch = 0; ch < 2; ch++) {
      this.cbuf.push(COMB.map(t => new Float32Array(Math.round(t * sc) + SPREAD * ch)));
      this.abuf.push(ALLP.map(t => new Float32Array(Math.round(t * sc) + SPREAD * ch)));
      this.cidx.push(new Int32Array(8)); this.aidx.push(new Int32Array(4)); this.cfil.push(new Float64Array(8));
    }
  }
  clearWater() { this.wd[0].fill(0); this.wd[1].fill(0); this.wi = 0; this.wlp.forEach(b => b.clear()); }
  clearMuffle() { this.mlp.forEach(b => b.clear()); }
  clear8d() { this.ring.fill(0); this.far[0] = this.far[1] = 0; this.back[0] = this.back[1] = 0; }
  clearEcho() { this.eb[0].fill(0); this.eb[1].fill(0); this.ed[0] = this.ed[1] = 0; }
  clearReverb() {
    for (let ch = 0; ch < 2; ch++) {
      this.cbuf[ch].forEach(b => b.fill(0)); this.abuf[ch].forEach(b => b.fill(0));
      this.cfil[ch].fill(0);
    }
  }
  static softClip(x) {
    const a = Math.abs(x);
    if (a <= 0.9) return x;
    const y = 0.9 + 0.1 * Math.tanh((a - 0.9) / 0.1);
    return x > 0 ? y : -y;
  }
  _tap(dly) {
    const pos = this.ri - dly;
    const f0 = Math.floor(pos), fr = pos - f0;
    const i0 = mod(f0, 128), i1 = (i0 + 1) % 128;
    return this.ring[i0] * (1 - fr) + this.ring[i1] * fr;
  }
  /** Processes one stereo frame; result in this.l / this.r. */
  frame(l, r) {
    const fs = this.fs, k = this.k, s = this.s, t = this.target, act = this.act;
    let any = false;
    for (let i = 0; i < 5; i++) {
      s[i] += (t[i] - s[i]) * k;
      act[i] = s[i] > EPS || t[i] > 0;
      if (this.was[i] && !act[i]) {
        if (i === 0) this.clearWater(); else if (i === 1) this.clearMuffle();
        else if (i === 2) this.clearReverb(); else if (i === 3) this.clearEcho(); else this.clear8d();
      }
      this.was[i] = act[i];
      if (act[i]) any = true;
    }
    if (!any) { this.l = l; this.r = r; return; }

    if (act[UNDERWATER]) {
      const su = s[UNDERWATER];
      this.wd[0][this.wi] = l; this.wd[1][this.wi] = r;
      this.wph += 2 * Math.PI * 0.4 / fs;
      if (this.wph > 2 * Math.PI) this.wph -= 2 * Math.PI;
      const d = su * 0.0014 * fs * (0.5 + 0.5 * Math.sin(this.wph));
      const pos = this.wi - d;
      const f0 = Math.floor(pos), fr = pos - f0;
      const i0 = mod(f0, 256), i1 = (i0 + 1) % 256;
      const dl = this.wd[0][i0] * (1 - fr) + this.wd[0][i1] * fr;
      const dr = this.wd[1][i0] * (1 - fr) + this.wd[1][i1] * fr;
      this.wi = (this.wi + 1) % 256;
      const fl = this.wlp[0].run(dl), frr = this.wlp[1].run(dr);
      l = dl * (1 - su) + fl * su; r = dr * (1 - su) + frr * su;
    }

    if (act[MUFFLE]) {
      const sm = s[MUFFLE];
      const fl = this.mlp[0].run(l), frr = this.mlp[1].run(r);
      l = l * (1 - sm) + fl * sm; r = r * (1 - sm) + frr * sm;
    }

    if (act[EIGHT_D]) {
      const s8 = s[EIGHT_D];
      const m = (l + r) * 0.5;
      this.ring[this.ri] = m;
      this.theta += 2 * Math.PI * 0.11 / fs;
      if (this.theta > 2 * Math.PI) this.theta -= 2 * Math.PI;
      const depth = 0.3 + 0.7 * s8;
      const p = Math.sin(this.theta) * depth;
      const front = Math.cos(this.theta);
      const itd = Math.abs(p) * 0.00055 * fs;
      const dlft = p > 0 ? itd : 0, drgt = p < 0 ? itd : 0;
      let left = this._tap(dlft), right = this._tap(drgt);
      this.ri = (this.ri + 1) % 128;
      const ang = (p + 1) * Math.PI / 4;
      left *= Math.cos(ang) * 1.41421356; right *= Math.sin(ang) * 1.41421356;
      this.far[0] += this.a4k * (left - this.far[0]); this.far[1] += this.a4k * (right - this.far[1]);
      if (p > 0) left += (this.far[0] - left) * 0.6 * Math.abs(p);
      if (p < 0) right += (this.far[1] - right) * 0.6 * Math.abs(p);
      this.back[0] += this.a25k * (left - this.back[0]); this.back[1] += this.a25k * (right - this.back[1]);
      if (front < 0) {
        const bk = -front * 0.5 * depth;
        left += (this.back[0] - left) * bk; right += (this.back[1] - right) * bk;
      }
      const mix = Math.min(1, s8 * 5);
      l = l * (1 - mix) + left * mix; r = r * (1 - mix) + right * mix;
    }

    if (act[ECHO]) {
      const se = s[ECHO];
      const i = this.ei;
      const eL = this.eb[0][i], eR = this.eb[1][i];
      this.ed[0] += this.aD * (eL - this.ed[0]); this.ed[1] += this.aD * (eR - this.ed[1]);
      this.eb[0][i] = l + this.ed[1] * 0.42;
      this.eb[1][i] = r + this.ed[0] * 0.42;
      this.ei = (i + 1) % this.D;
      l += se * 0.6 * eL; r += se * 0.6 * eR;
    }

    if (act[REVERB]) {
      const sr = s[REVERB];
      const inp = (l + r) * 0.015;
      let o0 = 0, o1 = 0;
      for (let ch = 0; ch < 2; ch++) {
        let acc = 0;
        for (let c = 0; c < 8; c++) {
          const buf = this.cbuf[ch][c];
          const ix = this.cidx[ch][c];
          const o = buf[ix];
          const fil = o * 0.92 + this.cfil[ch][c] * 0.08;
          this.cfil[ch][c] = fil;
          buf[ix] = inp + fil * 0.88;
          this.cidx[ch][c] = (ix + 1) % buf.length;
          acc += o;
        }
        for (let a = 0; a < 4; a++) {
          const buf = this.abuf[ch][a];
          const ix = this.aidx[ch][a];
          const bo = buf[ix];
          const out = -acc + bo;
          buf[ix] = acc + bo * 0.5;
          this.aidx[ch][a] = (ix + 1) % buf.length;
          acc = out;
        }
        if (ch === 0) o0 = acc; else o1 = acc;
      }
      l += sr * 0.6 * o0; r += sr * 0.6 * o1;
    }
    this.l = Effects.softClip(l); this.r = Effects.softClip(r);
  }
}

/* ---------------------------------------------------------- the processor */
const CHUNK = 1024;

if (typeof AudioWorkletProcessor !== 'undefined') {
  class WaveProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.chans = null; this.len = 0; this.nc = 2;
      this.speed = 1; this.pitch = 1;
      this.st = null;
      this.fx = new Effects(sampleRate);
      this.cap = 32768; this.oL = new Float32Array(this.cap); this.oR = new Float32Array(this.cap);
      this.head = 0; this.tail = 0;
      this.playing = false; this.run = 0;
      this.consumed = 0; this.sinceReport = 0;
      this.srcPos = 0; this.srcStart = 0;
      this.finishedIn = false; this.finishedOut = false; this.endedSent = false;
      this.port.onmessage = (e) => this._msg(e.data);
    }

    _msg(m) {
      switch (m.type) {
        case 'load':
          this.chans = m.channels; this.nc = m.channels.length; this.len = m.channels[0].length;
          this.st = new Stretcher(sampleRate, this.nc);
          this.st.setTargets(this.speed, this.pitch);
          this.playing = !!m.play;
          this._seek(m.startFrame || 0, true);
          break;
        case 'unload': this.chans = null; this.st = null; this.playing = false; this.run = 0; break;
        case 'play': this.playing = true; break;
        case 'pause': this.playing = false; break;
        case 'seek': this._seek(m.frame, false); break;
        case 'params':
          this.speed = m.speed; this.pitch = m.pitch;
          if (this.st) this.st.setTargets(m.speed, m.pitch);
          break;
        case 'fx': for (let i = 0; i < 5; i++) this.fx.target[i] = m.target[i] || 0; break;
      }
    }

    _seek(frame, fresh) {
      if (!this.st) return;
      frame = Math.max(0, Math.min(this.len, Math.floor(frame)));
      this.st.reset();
      this.srcPos = frame; this.srcStart = frame;
      this.head = this.tail = 0; this.consumed = 0; this.sinceReport = 0;
      this.finishedIn = false; this.finishedOut = false; this.endedSent = false;
      this.run = 0;                    // fade in again after a jump: no click
      this._report();
    }

    _report() {
      if (!this.st) return;
      const f = Math.max(0, Math.min(this.len, this.srcStart + this.st.mediaPosFrames(this.consumed)));
      this.port.postMessage({ type: 'pos', frame: f, playing: this.playing });
    }

    _avail() { return this.tail - this.head; }

    _pump() {
      if (this.srcPos < this.len) {
        const take = Math.min(CHUNK, this.len - this.srcPos);
        this.st.process(this.chans, this.srcPos, take);
        this.srcPos += take;
      } else if (!this.finishedIn) {
        this.st.finish();
        this.finishedIn = true;
      } else { this.finishedOut = true; return; }
      const n = this.st.outLen;
      if (n === 0) return;
      if (this.tail + n > this.cap) {
        this.oL.copyWithin(0, this.head, this.tail); this.oR.copyWithin(0, this.head, this.tail);
        this.tail -= this.head; this.head = 0;
        if (this.tail + n > this.cap) {
          this.cap = Math.max(this.cap * 2, this.tail + n);
          const nl = new Float32Array(this.cap), nr = new Float32Array(this.cap);
          nl.set(this.oL.subarray(0, this.tail)); nr.set(this.oR.subarray(0, this.tail));
          this.oL = nl; this.oR = nr;
        }
      }
      const a = this.st.out[0], b = this.nc > 1 ? this.st.out[1] : a;
      this.oL.set(a.subarray(0, n), this.tail); this.oR.set(b.subarray(0, n), this.tail);
      this.tail += n;
    }

    process(inputs, outputs) {
      const out = outputs[0];
      const L = out[0], R = out.length > 1 ? out[1] : null;
      const n = L.length;
      if (!this.st || (!this.playing && this.run <= 1e-4)) {
        L.fill(0); if (R) R.fill(0);
        return true;
      }
      while (this._avail() < n && !this.finishedOut) this._pump();
      const have = Math.min(n, this._avail());
      const step = 1 / (0.012 * sampleRate);
      const target = this.playing ? 1 : 0;
      const fx = this.fx;
      for (let i = 0; i < have; i++) {
        fx.frame(this.oL[this.head + i], this.oR[this.head + i]);
        const dr = target - this.run;
        this.run += dr > step ? step : (dr < -step ? -step : dr);
        L[i] = fx.l * this.run;
        if (R) R[i] = fx.r * this.run;
      }
      for (let i = have; i < n; i++) { L[i] = 0; if (R) R[i] = 0; }
      this.head += have; this.consumed += have; this.sinceReport += have;
      if (this.sinceReport >= 2048) { this.sinceReport = 0; this._report(); }
      if (this._avail() === 0 && this.finishedOut && !this.endedSent) {
        this.endedSent = true;
        this.playing = false;
        this.port.postMessage({ type: 'ended' });
      }
      return true;
    }
  }
  registerProcessor('wave-processor', WaveProcessor);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { Stretcher, Effects };
