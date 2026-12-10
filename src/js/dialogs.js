import { el, bus, toast, fmtTime, fmtSize, clamp, coverUrl } from './util.js';
import { icon, ic } from './icons.js';
import { t } from './i18n.js';
import { player } from './player.js';
import { EQ_FREQS, EQ_PRESETS, EQ_RANGE_MB } from './engine.js';
import { titleOf, artistOf, albumOf } from './meta.js';

const overlay = () => document.getElementById('overlay');

/** Shows [content] in a centered dialog over a dimmed backdrop. Returns the close function. */
export function modal(content, { wide = false, onClose } = {}) {
  const scrim = el('div', { class: 'scrim' });
  const box = el('div', { class: 'dialog' + (wide ? ' wide' : '') }, content);
  scrim.append(box);
  const close = () => { document.removeEventListener('keydown', onKey, true); scrim.remove(); if (onClose) onClose(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  scrim.addEventListener('mousedown', (e) => { if (e.target === scrim) close(); });
  document.addEventListener('keydown', onKey, true);
  overlay().append(scrim);
  return close;
}

export function confirmDialog({ title, msg, ok = t('delete'), danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; close(); resolve(v); } };
    const close = modal([
      el('h2', {}, title), el('div', { class: 'msg' }, msg),
      el('div', { class: 'btns' },
        el('button', { class: 'btn', onclick: () => fin(false) }, t('cancel')),
        el('button', { class: 'btn primary' + (danger ? ' danger' : ''), onclick: () => fin(true) }, ok))
    ], { onClose: () => { if (!done) { done = true; resolve(false); } } });
  });
}

export function promptDialog({ title, placeholder = '', ok = t('create'), value = '' }) {
  return new Promise((resolve) => {
    let done = false;
    const input = el('input', { type: 'text', placeholder, value });
    const fin = (v) => { if (!done) { done = true; close(); resolve(v); } };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') fin(input.value.trim() || null); });
    const close = modal([
      el('h2', {}, title), input,
      el('div', { class: 'btns' },
        el('button', { class: 'btn', onclick: () => fin(null) }, t('cancel')),
        el('button', { class: 'btn primary', onclick: () => fin(input.value.trim() || null) }, ok))
    ], { onClose: () => { if (!done) { done = true; resolve(null); } } });
    setTimeout(() => input.focus(), 30);
  });
}

/** Context menu at (x, y). items: [{label, icon, onClick, danger} | 'sep'] */
export function showMenu(x, y, items, anchor = null) {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const menu = el('div', { class: 'menu' });
  const close = () => { menu.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', onKey, true); window.removeEventListener('blur', close); window.removeEventListener('resize', close); };
  const outside = (e) => { if (!menu.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  for (const it of items) {
    if (it === 'sep') { menu.append(el('hr')); continue; }
    menu.append(el('button', { class: it.danger ? 'danger' : '', onclick: () => { close(); it.onClick(); } }, it.icon ? ic(it.icon, 18) : el('span', { style: { width: '18px' } }), it.label));
  }
  menu.style.visibility = 'hidden';
  overlay().append(menu);
  /* measure the real layout size (not the animated, scaled one) and keep the whole menu inside the window */
  const M = 12, W = window.innerWidth, H = window.innerHeight, maxH = H - 2 * M;
  if (menu.offsetHeight > maxH) { menu.style.maxHeight = maxH + 'px'; menu.style.overflowY = 'auto'; }
  const w = menu.offsetWidth, h = Math.min(menu.offsetHeight, maxH);
  let left = x, top = y, originY = 'top';
  if (anchor && anchor.right - w >= M && x + w > W - M) left = anchor.right - w;       // line up with the button's right edge
  if (left + w > W - M) left = W - w - M;
  if (left < M) left = M;
  if (top + h > H - M) { top = anchor ? anchor.top - h - 6 : H - h - M; originY = 'bottom'; }
  if (top < M) top = M;
  menu.style.left = left + 'px'; menu.style.top = top + 'px';
  menu.style.transformOrigin = `${x + w / 2 > W / 2 ? 'right' : 'left'} ${originY}`;
  menu.style.visibility = '';
  setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', onKey, true); window.addEventListener('blur', close); window.addEventListener('resize', close); }, 0);
  return close;
}

export function menuAtButton(btn, items) { const r = btn.getBoundingClientRect(); return showMenu(r.left, r.bottom + 4, items, r); }

/* ------------------------------------------------------------ song menu */
export function songMenuItems(song) {
  return [
    { label: t('menu_play_next'), icon: 'next', onClick: () => player.playNext(song) },
    { label: t('menu_add_queue'), icon: 'playlist', onClick: () => { player.addToQueue(song); toast(t('menu_add_queue')); } },
    { label: t('menu_add_playlist'), icon: 'add', onClick: () => openPlaylistPicker(song) },
    'sep',
    { label: t('menu_go_album'), icon: 'album', onClick: () => bus.emit('nav', { page: 'album', key: albumOf(song) + '\u0000' + (song.albumArtist || artistOf(song)) }) },
    { label: t('menu_go_artist'), icon: 'person', onClick: () => bus.emit('nav', { page: 'artist', key: artistOf(song) }) },
    'sep',
    { label: t('menu_tag_editor'), icon: 'edit', onClick: () => openTagEditor(song) },
    { label: t('menu_save_cover'), icon: 'image', onClick: () => saveCover(song) },
    { label: t('menu_details'), icon: 'info', onClick: () => openDetails(song) },
    { label: t('menu_reveal'), icon: 'reveal', onClick: () => window.wave.song.reveal(song.id) },
    'sep',
    { label: t('menu_trash'), icon: 'delete', danger: true, onClick: () => trashSong(song) }
  ];
}

export async function saveCover(song) {
  const r = await window.wave.song.saveCover(song.id);
  toast(r.ok ? t('cover_saved_pc') : r.reason === 'none' ? t('cover_none') : t('cover_failed'));
}

export async function trashSong(song) {
  const ok = await confirmDialog({ title: t('trash_title'), msg: t('trash_msg', titleOf(song)), ok: t('delete'), danger: true });
  if (!ok) return;
  if (await window.wave.song.trash(song.id)) { player.removeSong(song); toast(t('trashed_toast')); } else toast(t('delete_failed'));
}

export async function openPlaylistPicker(song) {
  await player.refreshPlaylists();
  const list = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '8px', maxHeight: '300px', overflow: 'auto' } });
  let close;
  const fill = () => {
    list.replaceChildren();
    if (!player.playlists.length) list.append(el('div', { class: 'msg' }, t('no_playlists')));
    for (const p of player.playlists) list.append(el('button', { class: 'list-row', style: { height: '46px' }, onclick: async () => { await player.addToPlaylist(p, song); close(); toast(p.name); } }, ic('playlist', 20), el('span', { class: 'grow' }, p.name), el('span', { class: 'r-dur' }, String(p.count))));
  };
  fill();
  close = modal([
    el('h2', {}, t('add_to_playlist')), list,
    el('div', { class: 'btns', style: { justifyContent: 'space-between' } },
      el('button', { class: 'btn', onclick: async () => { const name = await promptDialog({ title: t('new_playlist'), placeholder: t('playlist_name') }); if (name) { const id = await player.createPlaylist(name); const p = player.playlists.find((x) => x.id === id); if (p) { await player.addToPlaylist(p, song); close(); toast(p.name); } } } }, ic('add', 18), t('new_playlist')),
      el('button', { class: 'btn', onclick: () => close() }, t('cancel')))
  ]);
}

export async function openDetails(song) {
  const d = (await window.wave.song.details(song.id)) || {};
  const kv = el('div', { class: 'kv' });
  const add = (k, v) => kv.append(el('span', {}, k), el('span', {}, v));
  add(t('tag_title'), titleOf(song)); add(t('tag_artist'), artistOf(song)); add(t('tag_album'), albumOf(song));
  add(t('detail_duration'), fmtTime(song.durationMs));
  add(t('detail_format'), (d.ext || song.ext || '').toUpperCase() + (d.bitrate ? ` · ${d.bitrate} kbps` : '') + (d.sampleRate ? ` · ${(d.sampleRate / 1000).toFixed(1)} kHz` : ''));
  add(t('detail_size'), fmtSize(d.sizeBytes || song.sizeBytes || 0));
  add(t('detail_modified'), new Date(d.modified || song.modified || 0).toLocaleString());
  add(t('detail_path'), d.path || song.path);
  const close = modal([el('h2', {}, t('menu_details')), kv, el('div', { class: 'btns' }, el('button', { class: 'btn primary', onclick: () => close() }, t('close')))]);
}

/* ------------------------------------------------------------- equalizer */
export function openEqualizer() {
  const p = player;
  const levels = p.prefs.eqLevels.length === 10 ? p.prefs.eqLevels.slice() : new Array(10).fill(0);
  const sliders = [], dbs = [];
  const setFill = (inp) => inp.style.setProperty('--p', ((inp.value - inp.min) / (inp.max - inp.min)) * 100 + '%');
  const refresh = () => levels.forEach((v, i) => { sliders[i].value = v; setFill(sliders[i]); dbs[i].textContent = (v / 100 > 0 ? '+' : '') + (v / 100).toFixed(0); });
  const commit = () => p.setEqState({ levels: levels.slice() });
  let activePreset = null;
  const chips = el('div', { class: 'chips' });
  const markChips = () => [...chips.children].forEach((c) => c.classList.toggle('on', c.dataset.k === activePreset));
  const addChip = (label, key, arr) => chips.append(el('button', { class: 'chip', dataset: { k: key }, onclick: () => { arr.forEach((db, i) => { levels[i] = Math.round(db * 100); }); activePreset = key; refresh(); commit(); markChips(); } }, label));
  addChip(t('eq_flat'), 'flat', new Array(10).fill(0));
  Object.entries(EQ_PRESETS).forEach(([name, arr]) => addChip(name, name, arr));

  const bands = el('div', { class: 'eq-bands' });
  EQ_FREQS.forEach((f, i) => {
    const s = el('input', { type: 'range', min: -EQ_RANGE_MB, max: EQ_RANGE_MB, step: 50, value: levels[i] });
    s.addEventListener('input', () => { levels[i] = +s.value; setFill(s); dbs[i].textContent = (s.value / 100 > 0 ? '+' : '') + (s.value / 100).toFixed(0); activePreset = null; markChips(); commit(); });
    s.addEventListener('dblclick', () => { levels[i] = 0; refresh(); commit(); });
    sliders.push(s);
    const db = el('span', { class: 'db' }, '0'); dbs.push(db);
    bands.append(el('div', { class: 'eq-band' }, db, s, el('small', {}, f >= 1000 ? (f / 1000) + 'k' : String(f))));
  });
  refresh();

  const mk = (label, min, max, step, get, set, fmt) => {
    const s = el('input', { type: 'range', min, max, step, value: get() });
    const v = el('span', { style: { color: 'var(--accent)', width: '56px', textAlign: 'end' } }, fmt(get()));
    const fill = () => s.style.setProperty('--p', ((s.value - min) / (max - min)) * 100 + '%'); fill();
    s.addEventListener('input', () => { set(+s.value); v.textContent = fmt(+s.value); fill(); });
    return el('div', { class: 'fx-slider' }, el('span', { style: { color: 'var(--text)', width: '120px', textAlign: 'start' } }, label), s, v);
  };
  const sw = el('button', { class: 'switch' + (p.prefs.eqEnabled ? ' on' : ''), onclick: () => { const on = !p.prefs.eqEnabled; p.setEqState({ enabled: on }); sw.classList.toggle('on', on); } });
  const close = modal([
    el('div', { style: { display: 'flex', alignItems: 'center' } }, el('h2', { style: { flex: 1, margin: 0 } }, t('eq_title')), sw),
    el('div', { style: { height: '14px' } }), chips, bands,
    mk(t('eq_bass'), 0, 1000, 10, () => p.prefs.eqBass, (v) => p.setEqState({ bass: v }), (v) => Math.round(v / 10) + '%'),
    mk(t('eq_loudness'), 0, 1500, 50, () => p.prefs.eqLoud, (v) => p.setEqState({ loud: v }), (v) => '+' + (v / 100).toFixed(1) + ' dB'),
    el('div', { class: 'btns' }, el('button', { class: 'btn primary', onclick: () => close() }, t('close')))
  ], { wide: true });
}

/* --------------------------------------------------------------- effects */
export function openEffects() {
  const names = ['fx_underwater', 'fx_muffle', 'fx_reverb', 'fx_echo', 'fx_8d'];
  const state = player.fxList();
  const list = el('div');
  names.forEach((key, i) => {
    const sw = el('button', { class: 'switch' + (state[i].on ? ' on' : '') });
    const s = el('input', { type: 'range', min: 5, max: 100, step: 1, value: Math.round(state[i].amount * 100) });
    const v = el('span', {}, Math.round(state[i].amount * 100) + '%');
    const fill = () => s.style.setProperty('--p', ((s.value - 5) / 95) * 100 + '%'); fill();
    const slider = el('div', { class: 'fx-slider', style: { display: state[i].on ? 'flex' : 'none' } }, s, v);
    sw.addEventListener('click', () => { state[i].on = !state[i].on; sw.classList.toggle('on', state[i].on); slider.style.display = state[i].on ? 'flex' : 'none'; player.setFx(i, state[i].on, null); });
    s.addEventListener('input', () => { v.textContent = s.value + '%'; fill(); player.setFx(i, null, +s.value / 100); });
    list.append(el('div', { class: 'fx-item' }, el('div', { class: 'fx-head' }, el('div', { class: 't' }, el('b', {}, t(key)), el('div', {}, t(key + '_sub'))), sw), slider));
  });
  const close = modal([el('h2', {}, t('fx_title')), list, el('div', { class: 'btns' }, el('button', { class: 'btn primary', onclick: () => close() }, t('close')))]);
}

/* ------------------------------------------------------------ tag editor */
export function openTagEditor(song) {
  const f = {};
  const field = (key, label, type = 'text', cls = '') => {
    const v = key === 'year' || key === 'track' ? (song[key] > 0 ? (key === 'track' ? song.track : song.year) : '') : (song[key] || '');
    f[key] = el('input', { type, value: String(v), class: 'field', min: type === 'number' ? 0 : undefined });
    return el('div', { class: cls }, el('label', {}, label), f[key]);
  };
  let cover = { action: 'keep', dataUrl: null };
  const art = el('div', { class: 'tag-art' }, ic('note', 56));
  const img = el('img', { src: coverUrl(song.id, player.coverVersion), onerror: () => { img.style.display = 'none'; } });
  art.append(img);
  const writable = song.ext === 'mp3';
  const form = el('div', { class: 'tag-grid' },
    el('div', {},
      art,
      el('div', { style: { display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' } },
        el('button', { class: 'btn sm', onclick: async () => { const r = await window.wave.song.pickCover(); if (r) { cover = { action: 'set', dataUrl: r.dataUrl }; img.style.display = ''; img.src = r.dataUrl; } } }, ic('image', 16), t('tag_change_cover')),
        el('button', { class: 'btn sm', title: t('cd_remove_cover'), onclick: () => { cover = { action: 'remove' }; img.style.display = 'none'; } }, ic('close', 16), t('cd_remove_cover')))),
    el('div', { class: 'tag-fields' },
      field('title', t('tag_title'), 'text', 'full'), field('artist', t('tag_artist')), field('album', t('tag_album')),
      field('genre', t('tag_genre')), field('year', t('tag_year'), 'number'), field('track', t('tag_track'), 'number'),
      el('div', { class: 'full note', style: { marginTop: 0 } }, t('tag_track_hint'))));
  const close = modal([
    el('h2', {}, t('menu_tag_editor')), form,
    writable ? null : el('div', { class: 'note' }, t('tag_note_app')),
    el('div', { class: 'btns' },
      el('button', { class: 'btn', onclick: () => close() }, t('cancel')),
      el('button', { class: 'btn primary', onclick: async () => {
        const tags = {}; for (const k of Object.keys(f)) tags[k] = f[k].value;
        const r = await window.wave.song.writeTags({ id: song.id, tags, cover });
        close();
        if (r && r.ok) { player.updateSong(r.song); toast(r.mode === 'file' ? t('tags_saved') : t('tags_saved_app')); }
      } }, t('save')))
  ], { wide: true });
}
