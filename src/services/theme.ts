import { create } from 'zustand';

/** 'auto' follows the phone or computer. */
export type ThemeChoice = 'auto' | 'light' | 'dark';

const KEY = 'union-theme'; // read by public/theme.js too
const BAR = { light: '#0a3f42', dark: '#0a3436' };
const device = window.matchMedia('(prefers-color-scheme: dark)');

function saved(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'auto';
  } catch {
    return 'auto';
  }
}
const read = () => {
  const choice = saved();
  return { choice, dark: choice === 'dark' || (choice === 'auto' && device.matches) };
};

export const useTheme = create<{ choice: ThemeChoice; dark: boolean }>(read);

function apply() {
  const next = read();
  useTheme.setState(next);
  const root = document.documentElement;
  if (next.dark) root.dataset.theme = 'dark';
  else delete root.dataset.theme;
  document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!.content = next.dark ? BAR.dark : BAR.light;
}

export function setTheme(choice: ThemeChoice) {
  try {
    if (choice === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    // storage is blocked: the choice can't be kept
  }
  apply();
}

device.addEventListener('change', apply);
window.addEventListener('storage', (e) => e.key === KEY && apply());
