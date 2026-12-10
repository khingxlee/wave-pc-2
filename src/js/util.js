/** Tiny DOM helper: el('div', {class:'x', onclick: fn}, child, 'text', ...) */
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return n;
}
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function fmtTime(ms) {
  const s = Math.max(0, Math.floor((ms || 0) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(r).padStart(2, '0');
}
export const fmtSize = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB');
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const convert = (p, scheme) => window.__TAURI__.core.convertFileSrc(p, scheme);
/** Picture of a song (served by the app itself); needs the song's path, which the bridge remembers by id. */
export const coverUrl = (id, v = 0) => convert((window.__songPaths && window.__songPaths.get(id)) || id, 'wavecover') + `?id=${encodeURIComponent(id)}&v=${v}`;
export const audioUrl = (p) => convert(p, 'waveaudio');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/** Minimal event bus. */
const handlers = new Map();
export const bus = {
  on(name, fn) { (handlers.get(name) || handlers.set(name, new Set()).get(name)).add(fn); return () => handlers.get(name).delete(fn); },
  emit(name, ...a) { (handlers.get(name) || []).forEach((fn) => { try { fn(...a); } catch (e) { console.error(e); } }); }
};

export function toast(msg, ms = 2600) {
  const host = document.getElementById('toasts');
  const n = el('div', { class: 'toast' }, msg);
  host.append(n);
  requestAnimationFrame(() => n.classList.add('show'));
  setTimeout(() => { n.classList.remove('show'); setTimeout(() => n.remove(), 300); }, ms);
}
