'use strict';
const assert = require('assert');
const { Stretcher, Effects } = require('../src/js/worklet/wave-processor.js');

const FS = 48000;
function sine(freq, secs, nc = 2) {
  const n = Math.round(FS * secs), ch = [];
  for (let c = 0; c < nc; c++) { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = 0.5 * Math.sin(2 * Math.PI * freq * i / FS); ch.push(a); }
  return ch;
}
function run(src, speed, pitch) {
  const st = new Stretcher(FS, src.length);
  st.setTargets(speed, pitch);
  const out = src.map(() => []);
  const n = src[0].length;
  for (let p = 0; p < n; p += 1024) {
    const take = Math.min(1024, n - p);
    st.process(src, p, take);
    for (let c = 0; c < src.length; c++) for (let i = 0; i < st.outLen; i++) out[c].push(st.out[c][i]);
  }
  st.finish();
  for (let c = 0; c < src.length; c++) for (let i = 0; i < st.outLen; i++) out[c].push(st.out[c][i]);
  return { st, out };
}
// frequency from rising zero crossings in the middle of the signal
function freq(sig) {
  const a = Math.floor(sig.length * 0.3), b = Math.floor(sig.length * 0.7);
  let first = -1, last = -1, count = 0;
  for (let i = a + 1; i < b; i++) if (sig[i - 1] <= 0 && sig[i] > 0) { if (first < 0) first = i; last = i; count++; }
  return (count - 1) * FS / (last - first);
}
const close = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} +-${tol}`);

// 1. neutral settings leave the audio alone
{
  const src = sine(440, 3);
  const { out } = run(src, 1, 1);
  close(freq(out[0]), 440, 3, 'neutral frequency');
  close(out[0].length / FS, 3, 0.2, 'neutral length (+ the silent tail)');
}
// 2. tempo changes speed, not pitch
{
  const { out } = run(sine(440, 6), 1.5, 1);
  close(freq(out[0]), 440, 6, 'tempo 1.5x keeps pitch');
  close((out[0].length - 3 * 2048) / FS, 6 / 1.5, 0.25, 'tempo 1.5x length');
  const slow = run(sine(440, 4), 0.5, 1);
  close(freq(slow.out[0]), 440, 6, 'tempo 0.5x keeps pitch');
  close((slow.out[0].length - 3 * 2048) / FS, 8, 0.3, 'tempo 0.5x length');
}
// 3. pitch changes pitch, not speed
{
  const ratio = Math.pow(2, 5 / 12);
  const { out } = run(sine(440, 5), ratio, ratio);   // speed = ratio makes duration unchanged only via tempo=1 below
  void out;
  const r = run(sine(440, 5), 1, ratio);
  close(freq(r.out[0]), 440 * ratio, 8, 'pitch +5 semitones');
  close((r.out[0].length - 3 * 2048 / ratio) / FS, 5, 0.3, 'pitch shift keeps duration');
  const down = run(sine(440, 5), 1, Math.pow(2, -12 / 12));
  close(freq(down.out[0]), 220, 5, 'pitch -12 semitones');
}
// 4. the reported position of the original song is right
{
  const src = sine(440, 6);
  const st = new Stretcher(FS, 2); st.setTargets(2, 1);
  let produced = 0;
  for (let p = 0; p < src[0].length; p += 1024) {
    st.process(src, p, Math.min(1024, src[0].length - p));
    produced += st.outLen;
    if (produced > FS) break;
  }
  // after producing ~1 s of output at 2x, we should be ~2 s into the song
  close(st.mediaPosFrames(FS) / FS, 2, 0.15, 'position tracking at 2x');
}
// 5. gliding: changing targets mid-stream never makes a jump (no samples beyond range, no NaN)
{
  const src = sine(300, 6);
  const st = new Stretcher(FS, 2); st.setTargets(1, 1);
  let maxStep = 0, prev = 0, bad = 0;
  for (let p = 0, k = 0; p < src[0].length; p += 1024, k++) {
    if (k === 50) st.setTargets(1.8, Math.pow(2, 7 / 12));
    if (k === 150) st.setTargets(0.6, Math.pow(2, -5 / 12));
    st.process(src, p, Math.min(1024, src[0].length - p));
    for (let i = 0; i < st.outLen; i++) {
      const v = st.out[0][i];
      if (!Number.isFinite(v) || Math.abs(v) > 1.5) bad++;
      maxStep = Math.max(maxStep, Math.abs(v - prev)); prev = v;
    }
  }
  assert.strictEqual(bad, 0, 'no invalid samples while gliding');
  assert(maxStep < 0.5, 'no clicks while gliding (max step ' + maxStep.toFixed(3) + ')');
}
// 6. mono works
{
  const { out } = run(sine(440, 3, 1), 1.25, 1);
  close(freq(out[0]), 440, 6, 'mono tempo keeps pitch');
}
// 7. effects: every one on, stays finite and inside the clip limit, and switches off cleanly
{
  const fx = new Effects(FS);
  let bad = 0, peak = 0;
  for (let i = 0; i < FS * 3; i++) {
    if (i === 0) fx.target.set([0.6, 0.6, 0.6, 0.6, 0.6]);
    if (i === FS * 2) fx.target.set([0, 0, 0, 0, 0]);
    const v = 0.8 * Math.sin(2 * Math.PI * 330 * i / FS);
    fx.frame(v, v * 0.9);
    if (!Number.isFinite(fx.l) || !Number.isFinite(fx.r)) bad++;
    peak = Math.max(peak, Math.abs(fx.l), Math.abs(fx.r));
  }
  assert.strictEqual(bad, 0, 'effects produce valid samples');
  assert(peak <= 1.0001, 'soft clip keeps peak below 1 (' + peak + ')');
  const fx2 = new Effects(FS);   // all off: passes audio through untouched
  fx2.frame(0.3, -0.2);
  assert.strictEqual(fx2.l, 0.3); assert.strictEqual(fx2.r, -0.2);
}
console.log('All DSP tests passed');
