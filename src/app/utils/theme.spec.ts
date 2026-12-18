import { THEME_KEY, clearSavedTheme, needsReloadForThemeChange, savedTheme } from './theme';

describe('savedTheme', () => {
  beforeEach(() => localStorage.clear());

  it('returns null when nothing is saved', () => {
    expect(savedTheme()).toBeNull();
  });

  it('returns a saved dark or light choice', () => {
    localStorage.setItem(THEME_KEY, 'light');
    expect(savedTheme()).toBe('light');
    localStorage.setItem(THEME_KEY, 'dark');
    expect(savedTheme()).toBe('dark');
  });

  it('ignores an unknown value', () => {
    localStorage.setItem(THEME_KEY, 'sepia');
    expect(savedTheme()).toBeNull();
  });

  it('returns null after clearSavedTheme', () => {
    localStorage.setItem(THEME_KEY, 'light');
    clearSavedTheme();
    expect(savedTheme()).toBeNull();
  });
});

describe('needsReloadForThemeChange', () => {
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_3 like Mac OS X) AppleWebKit/605.1.15';
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15';
  const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0';
  const nav = (userAgent: string, standalone?: boolean, maxTouchPoints = 0) =>
    ({ userAgent, standalone, maxTouchPoints }) as unknown as Navigator;

  it('is true in an iPhone Safari tab', () => {
    expect(needsReloadForThemeChange(nav(IPHONE, false, 5))).toBe(true);
  });

  it('is true in an iPad Safari tab, which reports a Mac user agent', () => {
    expect(needsReloadForThemeChange(nav(MAC, false, 5))).toBe(true);
  });

  it('is true in an iOS home-screen app', () => {
    expect(needsReloadForThemeChange(nav(IPHONE, true, 5))).toBe(true);
  });

  it('is false in desktop Safari, even if navigator.standalone is false', () => {
    expect(needsReloadForThemeChange(nav(MAC, false, 0))).toBe(false);
  });

  it('is false on Android', () => {
    expect(needsReloadForThemeChange(nav(ANDROID, undefined, 5))).toBe(false);
  });
});
