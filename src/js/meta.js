import { t } from './i18n.js';
export const titleOf = (s) => (s && s.title) || t('unknown_title');
export const artistOf = (s) => (s && s.artist) || t('unknown_artist');
export const albumOf = (s) => (s && s.album) || t('unknown_album');
export const lc = (s) => (s || '').toLocaleLowerCase();

import { el, coverUrl } from './util.js';
import { ic } from './icons.js';
import { player } from './player.js';

/** A cover picture box: the picture if the song has one, a music note otherwise. */
export function coverBox(id, { cls = 'cover', size = 20, lazy = true } = {}) {
  const box = el('div', { class: cls }, ic('note', size));
  setCover(box, id, lazy);
  return box;
}
export function setCover(box, id, lazy = true) {
  const old = box.querySelector('img'); if (old) old.remove();
  if (!id) return;
  const img = el('img', { alt: '', draggable: 'false', src: coverUrl(id, player.coverVersion) });
  if (lazy) img.loading = 'lazy';
  img.onerror = () => img.remove();
  box.append(img);
}

/** The cover shrunk to 32x32 (blurred by CSS): a soft wash of its colours, like the Android BlurredBackdrop. */
export function softCanvas() { const c = document.createElement('canvas'); c.width = c.height = 32; return c; }
export function paintSoft(canvas, id) {
  const ctx = canvas.getContext('2d'), tok = (canvas._t = (canvas._t || 0) + 1);
  if (!id) { ctx.clearRect(0, 0, 32, 32); return; }
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => { if (canvas._t === tok) { ctx.clearRect(0, 0, 32, 32); ctx.drawImage(img, 0, 0, 32, 32); } };
  img.onerror = () => { if (canvas._t === tok) ctx.clearRect(0, 0, 32, 32); };
  img.src = coverUrl(id, player.coverVersion);
}
