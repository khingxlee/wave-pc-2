import { el, bus, fmtTime, clamp, toast, coverUrl } from './util.js';
import { ic } from './icons.js';
import { t } from './i18n.js';
import { player, LYR } from './player.js';
import { titleOf, artistOf, albumOf, coverBox, setCover, softCanvas, paintSoft } from './meta.js';
import { popSwap } from './motion.js';

let open = false, root, body, scale = 1.69, idx = -1, lines = [];
export const isLyricsOpen = () => open;

export function buildLyrics(host) {
  root = host;
  const bg = el('div', { class: 'lyr-bg' }); const bgCanvas = softCanvas(); bg.append(bgCanvas);
  const small = coverBox(null, { size: 24, lazy: false });
  const hT = el('b'), hAl = el('span', { class: 'al' }), hAr = el('span', { class: 'ar' });
  const bClose = el('button', { class: 'cbtn', title: t('cd_collapse'), onclick: () => closeLyrics() }, ic('down', 26));
  const bTr = el('button', { class: 'cbtn', title: t('cd_translate'), onclick: async () => {
    if (player.translated) { player.translated = null; render(); bTr.classList.remove('on'); return; }
    toast('…', 1200);
    const r = await player.translateLyrics();
    if (r === 'english') toast(t('lyr_already_english')); else if (r === 'failed') toast(t('lyr_translate_failed')); else bTr.classList.add('on');
  } }, ic('translate', 22));
  const bSize = el('button', { class: 'cbtn', title: t('cd_text_size'), onclick: () => {
    player.setPref('lyricsLevel', (player.prefs.lyricsLevel + 2) % 3);   // 2 big -> 1 medium -> 0 small -> big
    bSize.animate([{ transform: 'scale(.82)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.3,1.6,.5,1)' });
  } });
  const bAlign = el('button', { class: 'cbtn', title: t('cd_adjust'), onclick: () => player.setPref('lyricsCenter', !player.prefs.lyricsCenter) });
  const head = el('div', { class: 'ly-head' }, bClose, small, el('div', { class: 't' }, hT, hAl, hAr), bTr, bSize, bAlign);

  body = el('div', { class: 'lyr-body' });
  /* floating glass player card */
  const playHold = el('span', { class: 'swap' });
  const bPlay = el('button', { class: 'play-btn', onclick: () => player.toggle() }, playHold);
  const seek = el('input', { type: 'range', min: 0, max: 1000, value: 0 });
  const tp = el('span', { class: 't' }), td = el('span', { class: 't' });
  let drag = false;
  seek.addEventListener('pointerdown', () => { drag = true; });
  seek.addEventListener('input', () => { seek.style.setProperty('--p', seek.value / 10 + '%'); if (player.durationMs) player.seek(seek.value / 1000 * player.durationMs); });
  seek.addEventListener('pointerup', () => { drag = false; });
  const card = el('div', { class: 'ly-card' },
    el('button', { class: 'ib', onclick: () => player.prev() }, ic('prev', 24)), bPlay, el('button', { class: 'ib', onclick: () => player.next() }, ic('next', 24)),
    el('div', { class: 'seek-row' }, tp, seek, td));
  root.replaceChildren(bg, head, body, card);

  let lastPlaying = null;
  const upHead = () => {
    const s = player.current;
    hT.textContent = s ? titleOf(s) : t('nothing_playing'); hAl.textContent = s ? albumOf(s) : ''; hAr.textContent = s ? artistOf(s) : '';
    setCover(small, s && s.id, false);
    paintSoft(bgCanvas, s && s.id);
  };
  const upPlay = () => { if (lastPlaying !== player.isPlaying) { lastPlaying = player.isPlaying; popSwap(playHold, ic(player.isPlaying ? 'pause' : 'play', 26)); } };
  const upPrefs = () => {
    scale = [1, 1.3, 1.69][player.prefs.lyricsLevel] || 1.69;
    root.style.setProperty('--ls', scale);
    bSize.replaceChildren(ic('textsize', [18, 22, 27][player.prefs.lyricsLevel] || 22));
    bSize.title = t('cd_text_size') + ' · ' + ['S', 'M', 'L'][player.prefs.lyricsLevel];
    bAlign.replaceChildren(ic(player.prefs.lyricsCenter ? 'aligncenter' : 'alignleft', 22));
    bAlign.title = player.prefs.lyricsCenter ? t('lyr_align_center') : t('lyr_align_left');
    render(); idx = -1; syncActive(true);
  };
  bus.on('track', upHead); bus.on('playstate', upPlay); bus.on('lyrics', render);
  bus.on('prefs', (k) => { if (['lyricsLevel', 'lyricsCenter', 'lyricsStyle'].includes(k)) upPrefs(); });
  bus.on('tick', () => {
    if (!open) return;
    tp.textContent = fmtTime(player.positionMs); td.textContent = fmtTime(player.durationMs);
    if (!drag && player.durationMs) { const v = player.positionMs / player.durationMs * 1000; seek.value = v; seek.style.setProperty('--p', v / 10 + '%'); }
    syncActive();
  });
  upHead(); upPlay(); upPrefs();
  root._refresh = () => { upHead(); upPlay(); };
}

const swapBody = (nb) => { body.replaceWith(nb); body = nb; };
function message(text, small, retry) {
  return el('div', { class: 'lyr-msg' }, el('div', {}, text, small ? el('small', {}, small) : null,
    retry ? el('div', { style: { marginTop: '14px' } }, el('button', { class: 'btn', onclick: () => player.loadLyrics(player.current, true) }, t('lyrics_retry'))) : null));
}

function render() {
  if (!body) return;
  const st = player.lyricsStatus, center = player.prefs.lyricsCenter, sweep = player.prefs.lyricsStyle === 1;
  idx = -1;
  if (st === LYR.LOADING || st === LYR.IDLE) return swapBody(el('div', { class: 'lyr-msg' }, el('span', { class: 'spin' })));
  if (st === LYR.NONE) return swapBody(message(t('lyrics_none'), null, true));
  if (st === LYR.ERROR) return swapBody(message(t('lyrics_error'), player.lyricsError, true));
  if (st === LYR.PLAIN) {
    const tr = player.translated;
    return swapBody(el('div', { class: 'lyr-plain', style: { textAlign: center ? 'center' : 'start' } }, player.lyricsPlain.trim(), tr ? el('div', { style: { opacity: .75, marginTop: '1.4em', fontSize: '.8em' } }, tr.join('\n')) : null));
  }
  lines = player.lyricLines;
  const tr = player.translated;
  swapBody(el('div', { class: 'lyr-body' }, lines.map((l, i) => el('div', { class: 'lyr-line' + (center ? ' center' : '') + (sweep ? ' sweep' : ''), dataset: { i }, onclick: () => player.seek(l.timeMs) },
    el('span', { class: 'sw' }, l.text || '♪'), tr && tr[i] && tr[i].trim() ? el('span', { class: 'tr' }, tr[i]) : null))));
  syncActive(true);
}

function syncActive(force) {
  if (!open || player.lyricsStatus !== LYR.SYNCED || !lines.length) return;
  const pos = player.positionMs + 120;
  let i = -1;
  for (let k = 0; k < lines.length; k++) { if (lines[k].timeMs <= pos) i = k; else break; }
  const nodes = body.children;
  if (i !== idx || force) {
    idx = i;
    for (let k = 0; k < nodes.length; k++) {
      const n = nodes[k], d = i < 0 ? k + 1 : Math.abs(k - i);
      n.classList.toggle('cur', k === i);
      n.style.setProperty('--b', (k === i ? 0 : d === 1 ? 3 : d === 2 ? 6 : 9) + 'px');
    }
    if (i >= 0 && nodes[i]) nodes[i].scrollIntoView({ block: 'center', behavior: force ? 'auto' : 'smooth' });
  }
  if (i >= 0 && player.prefs.lyricsStyle === 1 && nodes[i]) {
    const a = lines[i].timeMs, b = i + 1 < lines.length ? lines[i + 1].timeMs : a + 4000;
    nodes[i].style.setProperty('--sp', clamp((player.positionMs - a) / Math.max(400, Math.min(b - a, 8000)), 0, 1) * 100 + '%');
  }
}

export function openLyrics() {
  if (!player.current) return;
  open = true; root.classList.add('live'); root.setAttribute('aria-hidden', 'false');
  root._refresh();
  if (player.lyricsStatus === LYR.IDLE) player.loadLyrics(player.current); else render();
  setTimeout(() => syncActive(true), 60);
}
export function closeLyrics() { open = false; root.classList.remove('live'); root.setAttribute('aria-hidden', 'true'); }
