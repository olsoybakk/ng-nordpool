export type Theme = 'dark' | 'light';

/** localStorage key for an explicit in-app theme choice. Also read by the inline script in index.html. */
export const THEME_KEY = 'theme';

/** The theme the user picked with the in-app toggle, or null when they never did. */
export function savedTheme(): Theme | null {
  const v = localStorage.getItem(THEME_KEY);
  return v === 'dark' || v === 'light' ? v : null;
}

/** Forgets the in-app choice, so the OS scheme applies again (also on the next load). */
export function clearSavedTheme(): void {
  try {
    localStorage.removeItem(THEME_KEY);
  } catch {
    // Best-effort, like safeLocalStorageSet.
  }
}

/** iPhone / iPad. iPadOS reports a Mac user agent, so a touch-capable "Mac" counts too. */
export function isIOS(nav: Navigator = navigator): boolean {
  return (
    /iPhone|iPad|iPod/.test(nav.userAgent) ||
    (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)
  );
}

/**
 * True on iOS, in a Safari tab and in a home-screen app alike. iOS picks the colour behind the
 * status bar once, when the page loads, and ignores theme-color, background and color-scheme
 * changes afterwards, so a theme toggle there needs a reload. No other platform needs it.
 */
export function needsReloadForThemeChange(nav: Navigator = navigator): boolean {
  return isIOS(nav);
}
