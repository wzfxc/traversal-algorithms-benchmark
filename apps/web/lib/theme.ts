/** The colour theme: the system's, or one the user chose; kept in the browser. */

export const THEME_CHOICES = ['system', 'light', 'dark'] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

export const THEME_KEY = 'theme';
const CHANGED = 'theme-changed';

export const parseChoice = (value: string | null): ThemeChoice =>
  THEME_CHOICES.find((choice) => choice === value) ?? 'system';

/** The next choice when the button is pressed. */
export const nextChoice = (choice: ThemeChoice): ThemeChoice =>
  THEME_CHOICES[(THEME_CHOICES.indexOf(choice) + 1) % THEME_CHOICES.length]!;

export const isDark = (choice: ThemeChoice, systemDark: boolean): boolean =>
  choice === 'dark' || (choice === 'system' && systemDark);

/**
 * Runs before the first paint, so that a dark page does not flash white. It is kept in step
 * with `applyChoice` and `parseChoice`.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;

export function readChoice(): ThemeChoice {
  try {
    return parseChoice(localStorage.getItem(THEME_KEY));
  } catch {
    return 'system';
  }
}

export function applyChoice(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Private mode: the choice lasts until the page is closed.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** For `useSyncExternalStore`: the choice, and the system preference it may defer to. */
export function subscribeTheme(changed: () => void): () => void {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', changed);
  window.addEventListener(CHANGED, changed);
  window.addEventListener('storage', changed);
  return () => {
    media.removeEventListener('change', changed);
    window.removeEventListener(CHANGED, changed);
    window.removeEventListener('storage', changed);
  };
}

export const systemDark = (): boolean => window.matchMedia('(prefers-color-scheme: dark)').matches;
