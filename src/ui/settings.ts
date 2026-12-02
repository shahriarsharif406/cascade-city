import type { SettingsState } from './types';

const KEY = 'cc.settings';
export function defaultSettings(): SettingsState {
  return { quality: 'medium', lighting: 'golden_hour', reducedMotion: false, showLinks: true, narration: false };
}
export function loadSettings(): SettingsState {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const p = JSON.parse(raw) as Partial<SettingsState>;
    return {
      quality: p.quality === 'high' || p.quality === 'low' || p.quality === 'medium' ? p.quality : d.quality,
      lighting: p.lighting === 'day' ? 'day' : 'golden_hour',
      reducedMotion: !!p.reducedMotion, showLinks: p.showLinks !== false, narration: false,
    };
  } catch {
    return d;
  }
}
export function saveSettings(s: SettingsState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch { /* private mode */ }
}
