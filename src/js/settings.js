import { el, bus, toast } from './util.js';
import { ic } from './icons.js';
import { t, LANGS } from './i18n.js';
import { player } from './player.js';
import { PAL_DARK, PAL_LIGHT } from './theme.js';
import { modal } from './dialogs.js';

function row(title, sub, control, onClick) {
  return el('div', { class: 'setting' + (onClick ? ' click' : ''), onclick: onClick }, el('div', { class: 't' }, el('div', {}, title), sub ? el('div', {}, sub) : null), control || null);
}
function select(options, value, onChange) {
  const s = el('select', { onchange: () => onChange(s.options[s.selectedIndex].dataset.v) },
    options.map(([v, label]) => el('option', { value: String(v), dataset: { v: String(v) }, selected: String(v) === String(value) }, label)));
  return s;
}
function toggle(on, onChange) {
  const sw = el('button', { class: 'switch' + (on ? ' on' : ''), onclick: (e) => { e.stopPropagation(); onChange(!on); } });
  return sw;
}
const group = (title, ...rows) => [el('div', { class: 'group-h' }, title), el('div', { class: 'group' }, rows)];

export function openHelp() {
  const close = modal([
    el('h2', {}, t('drawer_help')),
    el('div', { class: 'msg' }, t('help_text_pc')),
    el('h2', { style: { fontSize: '16px' } }, t('shortcuts')),
    el('div', { class: 'msg', style: { fontFamily: 'Consolas, monospace', fontSize: '13px' } }, t('shortcuts_text')),
    el('div', { class: 'btns' }, el('button', { class: 'btn primary', onclick: () => close() }, t('close')))
  ]);
}

export function renderSettings(view, { openFolders }) {
  const p = player, pf = p.prefs;
  const set = (k) => (v) => p.setPref(k, v);
  const num = (k) => (v) => p.setPref(k, parseInt(v, 10));
  const sec = (n) => t('sec_' + n);

  const playback = [
    row(t('st_seek'), null, select([1, 2, 5, 10, 15, 30].map((v) => [v, sec(v)]), pf.seekSeconds, num('seekSeconds')))
  ];

  const swatches = (pal, key) => el('div', { class: 'swatches' }, pal.map((c, i) => el('button', { class: 'swatch' + (pf[key] === i ? ' on' : ''), style: { background: c }, onclick: (e) => { e.stopPropagation(); p.setPref(key, i); } })));
  const appearance = [
    row(t('st_theme'), null, select([[0, t('th_dark')], [1, t('th_light')], [2, t('th_system')]], pf.themeMode, num('themeMode'))),
    row(t('st_dark_green'), t('st_dark_green_sub'), toggle(pf.darkGreen, set('darkGreen')), () => p.setPref('darkGreen', !pf.darkGreen)),
    row(t('st_amoled_black'), t('st_amoled_black_sub'), toggle(pf.amoled, set('amoled')), () => p.setPref('amoled', !pf.amoled)),
    row(t('st_accent_dark'), null, swatches(PAL_DARK, 'accentDarkIdx')),
    row(t('st_accent_light'), null, swatches(PAL_LIGHT, 'accentLightIdx')),
    row(t('st_lyrics_style'), null, select([[0, t('ls_default')], [1, t('ls_sweep')]], pf.lyricsStyle, num('lyricsStyle'))),
    row(t('st_language'), t('st_language_sub'), select(LANGS.map(([c, n]) => [c, n || t('language_auto')]), pf.language, (v) => { p.setPref('language', v); bus.emit('lang'); }))
  ];

  const library = [
    row(t('st_min_length'), null, select([[0, t('opt_none')], [15, t('opt_15s')], [30, t('opt_30s')], [60, t('opt_60s')]], pf.minDurationSec, (v) => { p.setPref('minDurationSec', +v); bus.emit('songs'); })),
    row(t('sources'), t('sources_sub'), ic('folder', 22), openFolders),
    row(t('st_refresh'), t('st_refresh_sub'), ic('refresh', 22), async () => { await p.rescan(); toast(t('refreshed_toast')); })
  ];

  const backup = [
    row(t('st_export'), t('st_export_sub'), ic('add', 22), async () => { const r = await window.wave.backup.export(); if (r.ok) toast(t('st_export_done')); }),
    row(t('st_import'), t('st_import_sub'), ic('refresh', 22), async () => { const r = await window.wave.backup.import(); if (r.ok) { await p.refreshPlaylists(); toast(t('st_import_done')); } else if (!r.canceled) toast(t('st_import_failed')); })
  ];

  const about = [
    row(t('version_x', p.version || ''), t('about_text')),
    row(t('contact_label'), t('contact_email'), ic('mail', 22), () => window.wave.win.openMail()),
    row(t('st_contact'), null, null, () => window.wave.win.openMail()),
    row(t('shortcuts'), null, null, () => openHelp())
  ];

  const keep = view.querySelector('.scroll') ? view.querySelector('.scroll').scrollTop : 0;
  view.replaceChildren(
    el('div', { class: 'page-head' }, el('h1', {}, t('settings'))),
    el('div', { class: 'scroll' },
      group(t('st_playback'), ...playback), group(t('st_library'), ...library),
      group(t('st_appearance'), ...appearance), group(t('st_backup'), ...backup), group(t('st_about'), ...about)));
  view.querySelector('.scroll').scrollTop = keep;
}
