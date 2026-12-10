/* Motion toolkit: the same springs and curves as the Android app (Motion.kt, App.kt, DockShape.kt). */

/** CSS linear() easing that traces a spring (Compose spring(dampingRatio, stiffness)). Returns {css, ms}. */
const cache = new Map();
export function springCurve(zeta, k) {
  const key = zeta + ':' + k;
  if (cache.has(key)) return cache.get(key);
  const c = 2 * zeta * Math.sqrt(k), dt = 1 / 480;
  let x = 0, v = 0, t = 0, calm = 0; const pts = []; let n = 0;
  while (t < 3) {
    v += (-k * (x - 1) - c * v) * dt; x += v * dt; t += dt;
    if (++n % 8 === 0) pts.push(+x.toFixed(4));
    if (Math.abs(x - 1) < 0.0006 && Math.abs(v) < 0.003) { if (++calm > 12) break; } else calm = 0;
  }
  const out = { css: `linear(0, ${pts.join(', ')}, 1)`, ms: Math.max(220, Math.round(t * 1000)) };
  cache.set(key, out);
  return out;
}

export function installMotionVars() {
  const r = document.documentElement.style;
  const set = (name, z, k) => { const s = springCurve(z, k); r.setProperty('--' + name, s.css); r.setProperty('--' + name + '-d', s.ms + 'ms'); };
  set('sp-press', 0.5, 1500);      // bounceClick
  set('sp-pop', 0.6, 1500);        // play / pause pop
  set('sp-enter', 0.8, 400);       // mini player entrance
  set('sp-route', 0.9, 380);       // screens sliding in
  set('sp-cover', 0.6, 200);       // player cover grows / shrinks with play state
  set('sp-line', 0.8, 260);        // lyric lines
  set('sp-hero', 0.7, 260);        // album cover
  set('sp-knob', 0.6, 700);        // text-size knob
  r.setProperty('--ease-fos', 'cubic-bezier(0.4, 0, 0.2, 1)');      // FastOutSlowIn
  r.setProperty('--ease-rise', 'cubic-bezier(0.22, 1, 0.36, 1)');   // Rise()
}

/** A number that springs towards a target (like Compose's Animatable). */
export class Spring {
  constructor(value, onUpdate) { this.v = value; this.vel = 0; this.target = value; this.cb = onUpdate; this.raf = 0; this.zeta = 0.88; this.k = 380; }
  to(target, zeta = 0.88, k = 380) { this.target = target; this.zeta = zeta; this.k = k; this._run(); }
  snap(v) { cancelAnimationFrame(this.raf); this.raf = 0; this.v = v; this.target = v; this.vel = 0; this.cb(v); }
  _run() {
    if (this.raf) return;
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
      const c = 2 * this.zeta * Math.sqrt(this.k);
      this.vel += (-this.k * (this.v - this.target) - c * this.vel) * dt;
      this.v += this.vel * dt;
      if (Math.abs(this.v - this.target) < 0.0004 && Math.abs(this.vel) < 0.01) { this.v = this.target; this.vel = 0; this.raf = 0; this.cb(this.v); return; }
      this.cb(this.v); this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
}

/** Staggered rise-in (Rise): slides up 36px and fades, one row after another. */
export function rise(node, index = 0) {
  node.style.animation = `rise 450ms var(--ease-rise) ${Math.min(index, 10) * 45}ms both`;
}

/** Swap an icon with the quick fade-and-pop used for play / pause. */
export function popSwap(holder, svgNode) {
  const old = holder.firstElementChild;
  svgNode.classList.add('pop-in');
  if (old) { old.classList.add('pop-out'); setTimeout(() => old.remove(), 90); }
  holder.append(svgNode);
}
