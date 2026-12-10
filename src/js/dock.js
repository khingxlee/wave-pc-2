import { el, bus, fmtTime, clamp } from './util.js';
import { ic } from './icons.js';
import { t } from './i18n.js';
import { player } from './player.js';
import { titleOf, artistOf, coverBox, setCover } from './meta.js';
import { popSwap } from './motion.js';
import { openPlayer } from './nowplaying.js';

/** The floating glass mini player. */
export function buildDock(onRefreshList) {
  const dock = document.getElementById('dock');
  const cover = coverBox(null, { size: 26, lazy: false });
  const dT = el('div', { class: 'r-title', style: { fontSize: '15px', fontWeight: 700 } }), dA = el('div', { class: 'r-sub' });
  const left = el('button', { class: 'd-left', title: t('cd_collapse'), onclick: () => openPlayer() }, cover, el('div', { class: 'r-text' }, dT, dA));
  const btn = (n, title, fn, s = 20) => el('button', { class: 'ib', title, onclick: fn }, ic(n, s));
  const bShuf = btn('shuffle', t('cd_shuffle'), () => player.toggleShuffle(), 19);
  const bPrev = btn('prev', t('cd_previous'), () => player.prev(), 24);
  const playHold = el('span', { class: 'swap' });
  const bPlay = el('button', { class: 'play-btn', title: t('cd_play_pause'), onclick: () => player.toggle() }, playHold);
  const bNext = btn('next', t('cd_next'), () => player.next(), 24);
  const bRep = el('button', { class: 'ib', title: t('cd_repeat'), onclick: () => player.cycleRepeat() });
  const tp = el('span', { class: 't' }), td = el('span', { class: 't' });
  const seek = el('input', { type: 'range', min: 0, max: 1000, value: 0 });
  let drag = false;
  seek.addEventListener('pointerdown', () => { drag = true; });
  seek.addEventListener('input', () => { seek.style.setProperty('--p', seek.value / 10 + '%'); if (player.durationMs) player.seek(seek.value / 1000 * player.durationMs); });
  seek.addEventListener('pointerup', () => { drag = false; });
  const mid = el('div', { class: 'd-mid' }, el('div', { class: 'd-ctrl' }, bShuf, bPrev, bPlay, bNext, bRep), el('div', { class: 'seek-row' }, tp, seek, td));

  const vIcon = el('button', { class: 'ib', title: t('volume') });
  const vol = el('input', { class: 'vol', type: 'range', min: 0, max: 100, value: Math.round(player.prefs.volume * 100), title: t('volume') });
  let lastVol = player.prefs.volume || 1;
  const setVol = (v) => { player.engine.setVolume(v); player.setPref('volume', v); vol.value = Math.round(v * 100); vol.style.setProperty('--p', vol.value + '%'); vIcon.replaceChildren(ic(v === 0 ? 'mute' : 'volume', 21)); };
  vol.addEventListener('input', () => { const v = vol.value / 100; if (v > 0) lastVol = v; setVol(v); });
  vIcon.onclick = () => setVol(player.prefs.volume > 0 ? 0 : lastVol);
  vol.addEventListener('wheel', (e) => { e.preventDefault(); setVol(clamp(player.prefs.volume + (e.deltaY < 0 ? 0.05 : -0.05), 0, 1)); }, { passive: false });
  setVol(player.prefs.volume);
  const right = el('div', { class: 'd-right' }, vIcon, vol, el('button', { class: 'ib', title: t('cd_collapse'), onclick: () => openPlayer() }, ic('up', 24)));
  dock.replaceChildren(left, mid, right);

  let shown = false, lastPlaying = null, lastRepeat = -1;
  const show = (on) => {
    if (on === shown) return; shown = on;
    document.body.classList.toggle('has-mini', on);
    if (on) { dock.classList.remove('hidden', 'leave'); dock.classList.remove('enter'); void dock.offsetWidth; dock.classList.add('enter'); }
    else { dock.classList.remove('enter'); dock.classList.add('leave'); setTimeout(() => { if (!shown) dock.classList.add('hidden'); }, 210); }
  };
  const upTrack = () => {
    const s = player.current; show(!!s);
    if (!s) return;
    dT.textContent = titleOf(s); dA.textContent = artistOf(s); setCover(cover, s.id, false);
  };
  const upPlay = () => {
    if (lastPlaying !== (player.isPlaying)) { lastPlaying = player.isPlaying; popSwap(playHold, ic(player.loading ? 'more' : player.isPlaying ? 'pause' : 'play', 26)); }
    bShuf.classList.toggle('on', player.shuffle); bRep.classList.toggle('on', player.repeat > 0);
    if (lastRepeat !== player.repeat) { lastRepeat = player.repeat; bRep.replaceChildren(ic(player.repeat === 2 ? 'repeat_one' : 'repeat', 19)); }
    onRefreshList();
  };
  bus.on('track', () => { upTrack(); onRefreshList(); });
  bus.on('playstate', upPlay);
  bus.on('tick', () => {
    tp.textContent = fmtTime(player.positionMs); td.textContent = fmtTime(player.durationMs);
    if (!drag && player.durationMs) { const v = player.positionMs / player.durationMs * 1000; seek.value = v; seek.style.setProperty('--p', v / 10 + '%'); }
  });
  upTrack(); upPlay();
}
