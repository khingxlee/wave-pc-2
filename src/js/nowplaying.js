import { el, bus, fmtTime, clamp } from './util.js';
import { ic } from './icons.js';
import { t } from './i18n.js';
import { player } from './player.js';
import { titleOf, artistOf, albumOf, coverBox, setCover, softCanvas, paintSoft } from './meta.js';
import { menuAtButton, openEqualizer, openEffects, openTagEditor, saveCover, openDetails } from './dialogs.js';
import { Spring, popSwap } from './motion.js';
import { coverUrl } from './util.js';

let root, inner, prog, open = false, queueOpen = false, from = null;
export const isPlayerOpen = () => open;
export const isQueueOpen = () => queueOpen;
const lerp = (a, b, p) => a + (b - a) * p;
const dockRect = () => { const d = document.getElementById('dock'); const r = d.getBoundingClientRect(); return r.width ? r : null; };

/** One number (0..1) drives the whole thing: the window grows out of the mini bar and shrinks back into it. */
function applyP(p) {
  const pc = clamp(p, 0, 1), top0 = root.getBoundingClientRect().top;
  const W = root.clientWidth, H = root.clientHeight;
  const r = from || { left: 14, right: W - 14, top: top0 + H - 84, bottom: top0 + H - 12 };
  const radius = (() => { const a = 30, b = 28 * (1 - pc); return Math.max(0, a + (b - a) * pc); })();
  root.style.setProperty('--p', pc);
  root.style.clipPath = `inset(${lerp(r.top - top0, 0, pc)}px ${lerp(W - r.right, 0, pc)}px ${lerp(H - (r.bottom - top0), 0, pc)}px ${lerp(r.left, 0, pc)}px round ${radius}px)`;
  root.classList.toggle('live', pc > 0.001 || open);
  const dock = document.getElementById('dock');
  dock.style.opacity = clamp(1 - pc * 3, 0, 1);
  dock.style.pointerEvents = pc < 0.34 ? '' : 'none';
}

export function buildPlayer(host) {
  root = host; prog = new Spring(0, applyP);
  inner = el('div', { class: 'pane-inner' });
  const bg = el('div', { class: 'np-bg' }); const bgCanvas = softCanvas(); bg.append(bgCanvas);

  /* top bar: collapse on the left; lyrics, equalizer, effects and the menu on the right */
  const bDown = el('button', { class: 'cbtn', title: t('cd_collapse'), onclick: () => closePlayer() }, ic('down', 26));
  const bLyr = el('button', { class: 'cbtn', title: t('cd_lyrics'), onclick: () => bus.emit('open-lyrics') }, ic('lyrics', 22));
  const bEq = el('button', { class: 'cbtn', title: t('menu_equalizer'), onclick: () => openEqualizer() }, ic('eq', 22));
  const bFx = el('button', { class: 'cbtn', title: t('menu_effects'), onclick: () => openEffects() }, ic('fx', 22));
  const bMore = el('button', { class: 'cbtn', title: t('cd_more'), onclick: () => {
    const s = player.current; if (!s) return;
    menuAtButton(bMore, [
      { label: t('menu_tag_editor'), icon: 'edit', onClick: () => openTagEditor(s) },
      { label: t('menu_save_cover'), icon: 'image', onClick: () => saveCover(s) },
      { label: t('menu_details'), icon: 'info', onClick: () => openDetails(s) },
      { label: t('menu_reveal'), icon: 'reveal', onClick: () => window.wave.song.reveal(s.id) }
    ]);
  } }, ic('more', 22));
  const head = el('div', { class: 'np-head' }, bDown, el('div', { class: 'grow' }), bLyr, bEq, bFx, bMore);

  /* cover + info */
  const cover = coverBox(null, { cls: 'np-cover', size: 90, lazy: false });
  const mTitle = el('h1', { class: 'np-title' }), mAlbum = el('div', { class: 'np-album' }), mArtist = el('div', { class: 'np-artist' });
  const tPos = el('span'), tDur = el('span');
  const seek = el('input', { type: 'range', min: 0, max: 1000, value: 0 });
  let drag = false;
  seek.addEventListener('pointerdown', () => { drag = true; });
  seek.addEventListener('input', () => { seek.style.setProperty('--p', seek.value / 10 + '%'); if (player.durationMs) player.seek(seek.value / 1000 * player.durationMs); });
  seek.addEventListener('pointerup', () => { drag = false; });
  const mk = (name, title, fn, size) => el('button', { class: 'ib', title, onclick: fn }, ic(name, size));
  const bShuf = mk('shuffle', t('cd_shuffle'), () => player.toggleShuffle(), 24);
  const bPrev = mk('prev', t('cd_previous'), () => player.prev(), 30);
  const bBack = mk('rewind', '', () => player.skip(-player.prefs.seekSeconds * 1000), 30);
  const playHold = el('span', { class: 'swap' });
  const bPlay = el('button', { class: 'play-btn', title: t('cd_play_pause'), onclick: () => player.toggle() }, playHold);
  const bFwd = mk('forward', '', () => player.skip(player.prefs.seekSeconds * 1000), 30);
  const bNext = mk('next', t('cd_next'), () => player.next(), 30);
  const bRep = el('button', { class: 'ib', title: t('cd_repeat'), onclick: () => player.cycleRepeat() });
  const info = el('div', { class: 'np-info' }, mTitle, mAlbum, mArtist,
    el('div', { class: 'np-seek' }, tPos, seek, tDur),
    el('div', { class: 'np-trans' }, bShuf, bPrev, bBack, bPlay, bFwd, bNext, bRep));
  const main = el('div', { class: 'np-main' }, el('div', { class: 'np-cover-wrap' }, cover), info);

  /* "Up next": a floating pill that opens into the queue (a fixed-size sheet revealed with clip-path: no layout work, so it stays smooth) */
  const scrim = el('div', { class: 'un-scrim', onclick: () => closeQueueFn() });
  const list = el('div', { class: 'un-list' });
  const shape = el('div', { class: 'un-shape', onclick: (e) => { if (!queueOpen && !e.target.closest('.un-panel')) openQueue(); } },
    el('div', { class: 'un-pill' }, ic('play', 20, 'acc'), t('queue_up_next'), ic('more', 18)),
    el('div', { class: 'un-panel' }, el('h3', {}, t('queue_up_next')), list));
  const un = el('div', { class: 'upnext' }, shape);
  inner.append(bg, head, main, scrim, un);
  root.replaceChildren(inner);

  const sizeQueue = () => {
    const W = root.clientWidth, H = root.clientHeight;
    un.style.setProperty('--uw', Math.min(470, W - 48) + 'px'); un.style.setProperty('--uh', Math.min(Math.round(H * 0.74), 600) + 'px');
  };
  function openQueue() {
    queueOpen = true;
    un.classList.add('open'); scrim.classList.add('on');   // starts moving at once; the rows are filled in right after
    requestAnimationFrame(renderQueue);
  }
  function closeQueueFn() { queueOpen = false; un.classList.remove('open'); scrim.classList.remove('on'); }
  closeQueueRef = closeQueueFn;
  sizeQueue(); window.addEventListener('resize', sizeQueue);

  /* queue rows: tap plays and folds the panel away; the handle reorders. Rows are added 30 at a time while you scroll. */
  let upcoming = [], shown = 0;
  const makeRow = (s, i) => {
    const row = el('div', { class: 'q-item' }, coverBox(s.id), el('div', { class: 'q-t' }, el('div', { class: 'q-title' }, titleOf(s)), el('div', { class: 'r-sub' }, artistOf(s))), el('span', { class: 'grab' }, ic('drag', 22)));
    row.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.closest('.grab')) return; player.playQueueItem(i + 1); closeQueueFn(); });
    const grab = row.querySelector('.grab');
    grab.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); grab.setPointerCapture(ev.pointerId);
      const rows = [...list.children], h = row.offsetHeight, y0 = ev.clientY; let to = i; row.classList.add('lift');
      const move = (e2) => {
        const dy = e2.clientY - y0; row.style.transform = `translateY(${dy}px) scale(1.03)`;
        to = clamp(i + Math.round(dy / h), 0, rows.length - 1);
        rows.forEach((r, k) => { if (r === row) return; r.style.transform = (to > i && k > i && k <= to) ? `translateY(${-h}px)` : (to < i && k < i && k >= to) ? `translateY(${h}px)` : ''; });
      };
      const up = () => {
        grab.removeEventListener('pointermove', move); grab.removeEventListener('pointerup', up); grab.removeEventListener('pointercancel', up);
        if (to !== i) player.moveInQueue(i + 1, to + 1); else { row.classList.remove('lift'); row.style.transform = ''; rows.forEach((r) => { r.style.transform = ''; }); }
      };
      grab.addEventListener('pointermove', move); grab.addEventListener('pointerup', up); grab.addEventListener('pointercancel', up);
    });
    return row;
  };
  const more = (count) => { const frag = document.createDocumentFragment(); for (let k = 0; k < count && shown < upcoming.length; k++, shown++) frag.append(makeRow(upcoming[shown], shown)); list.append(frag); };
  list.addEventListener('scroll', () => { if (queueOpen && list.scrollTop + list.clientHeight > list.scrollHeight - 240) more(30); }, { passive: true });
  function renderQueue() {
    upcoming = player.upNext().slice(1); shown = 0; list.replaceChildren();
    if (!upcoming.length) { list.append(el('div', { class: 'empty', style: { padding: '30px 10px' } }, '—')); return; }
    more(30);
  }

  /* drag the top bar down to close, like a sheet */
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || !open) return;
    head.setPointerCapture(e.pointerId);
    const y0 = e.clientY, range = window.innerHeight * 0.7; let last = { y: y0, t: performance.now() }, vel = 0;
    const move = (m) => { const now = performance.now(); vel = (m.clientY - last.y) / Math.max(1, now - last.t) * 1000; last = { y: m.clientY, t: now }; prog.snap(clamp(1 - Math.max(0, m.clientY - y0) / range, 0, 1)); };
    const up = () => {
      head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up);
      if (prog.v < 0.72 || vel > 1800) closePlayer(); else prog.to(1, 0.8, 1500);
    };
    head.addEventListener('pointermove', move); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
  });

  /* ---- updaters */
  let lastPlaying = null, lastRepeat = -1, lastId = null;
  const upTrack = () => {
    const s = player.current;
    if (lastId !== (s && s.id)) { lastId = s && s.id; [mTitle, mAlbum, mArtist].forEach((n) => { n.classList.remove('fade-swap'); void n.offsetWidth; n.classList.add('fade-swap'); }); }
    mTitle.textContent = s ? titleOf(s) : t('nothing_playing'); mAlbum.textContent = s ? albumOf(s) : ''; mArtist.textContent = s ? artistOf(s) : '';
    setCover(cover, s && s.id, false);
    paintSoft(bgCanvas, s && s.id);
    if (queueOpen) renderQueue();
  };
  const upPlay = () => {
    if (lastPlaying !== player.isPlaying) { lastPlaying = player.isPlaying; popSwap(playHold, ic(player.loading ? 'more' : player.isPlaying ? 'pause' : 'play', 36)); }
    cover.classList.toggle('playing', player.isPlaying);
    bShuf.classList.toggle('on', player.shuffle); bRep.classList.toggle('on', player.repeat > 0);
    if (lastRepeat !== player.repeat) { lastRepeat = player.repeat; bRep.replaceChildren(ic(player.repeat === 2 ? 'repeat_one' : 'repeat', 24)); }
  };
  const upPrefs = () => { bBack.title = t('cd_seek_back', player.prefs.seekSeconds); bFwd.title = t('cd_seek_forward', player.prefs.seekSeconds); };
  bus.on('track', upTrack); bus.on('playstate', upPlay); bus.on('prefs', upPrefs); bus.on('queue', () => { if (queueOpen) renderQueue(); });
  bus.on('tick', () => {
    if (!open) return;
    tPos.textContent = fmtTime(player.positionMs); tDur.textContent = fmtTime(player.durationMs);
    if (!drag && player.durationMs) { const v = player.positionMs / player.durationMs * 1000; seek.value = v; seek.style.setProperty('--p', v / 10 + '%'); }
  });
  window.addEventListener('resize', () => { if (open) { from = dockRect() || from; applyP(prog.v); } });
  upTrack(); upPlay(); upPrefs(); applyP(0);
}

let closeQueueRef = () => {};
export function closeQueue() { closeQueueRef(); }

export function openPlayer() {
  if (!player.current || open) return;
  from = dockRect() || from; open = true; prog.to(1, 0.88, 380);
}
export function closePlayer() {
  if (!open) return;
  closeQueue(); open = false; from = dockRect() || from; prog.to(0, 0.88, 380);
}
