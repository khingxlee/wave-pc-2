export const PAL_DARK = ['#6FDC9C', '#22C55E', '#7FBFFF', '#3B82F6', '#A78BFA', '#F472B6', '#FB923C', '#FACC15'];
export const PAL_LIGHT = ['#2E7D52', '#16A34A', '#2F80ED', '#1D4ED8', '#7C3AED', '#DB2777', '#EA580C', '#CA8A04'];

/** Same colours as the Android theme: dark (navy / green / pure black) or light, plus the chosen accent. */
export function computeTheme(p, systemDark) {
  const dark = p.themeMode === 0 || (p.themeMode === 2 && systemDark);
  let bg, panel, text, dim, accent;
  if (!dark) {
    bg = '#F3F7F4'; panel = '#FFFFFF'; text = '#16231B'; dim = '#5B6B62';
    accent = PAL_LIGHT[Math.min(Math.max(p.accentLightIdx, 0), 7)];
  } else {
    accent = PAL_DARK[Math.min(Math.max(p.accentDarkIdx, 0), 7)];
    text = p.darkGreen ? '#E6F0EA' : '#EDEEFA';
    dim = p.darkGreen ? '#86A394' : '#9EA0C8';
    if (p.amoled) { bg = '#000000'; panel = '#0C0C0C'; }
    else if (p.darkGreen) { bg = '#0F1A15'; panel = '#16251E'; }
    else { bg = '#0E0F26'; panel = '#181B44'; }
  }
  return { dark, bg, panel, text, dim, accent, onAccent: dark ? bg : '#FFFFFF' };
}

export function applyTheme(p) {
  const sys = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const c = computeTheme(p, sys);
  const r = document.documentElement.style;
  r.setProperty('--bg', c.bg); r.setProperty('--panel', c.panel); r.setProperty('--text', c.text);
  r.setProperty('--dim', c.dim); r.setProperty('--accent', c.accent); r.setProperty('--on-accent', c.onAccent);
  document.documentElement.dataset.theme = c.dark ? 'dark' : 'light';
  window.wave.win.titleBar({ color: c.bg, symbolColor: c.text });
  return c;
}
