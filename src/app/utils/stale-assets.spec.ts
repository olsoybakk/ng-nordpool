import { isChunkLoadError, reloadForStaleAssets, STALE_RELOAD_KEY } from './stale-assets';

function fakeStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

describe('isChunkLoadError', () => {
  it('recognises Chrome, Safari and Firefox dynamic-import failures', () => {
    expect(
      isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: x.js')),
    ).toBe(true);
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module'))).toBe(true);
  });

  it('ignores unrelated errors', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
  });
});

describe('reloadForStaleAssets', () => {
  it('reloads once with a cache-busting query', () => {
    const replace = vi.fn();
    const storage = fakeStorage();
    const loc = { href: 'https://example.com/ng-nordpool/?a=1', replace };

    expect(reloadForStaleAssets(loc, storage)).toBe(true);
    expect(storage.data[STALE_RELOAD_KEY]).toBe('1');
    const url = new URL(replace.mock.calls[0][0]);
    expect(url.pathname).toBe('/ng-nordpool/');
    expect(url.searchParams.get('a')).toBe('1');
    expect(url.searchParams.get('v')).toMatch(/^\d+$/);
  });

  it('does not reload again when a reload was already tried', () => {
    const replace = vi.fn();
    const loc = { href: 'https://example.com/', replace };

    expect(reloadForStaleAssets(loc, fakeStorage({ [STALE_RELOAD_KEY]: '1' }))).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it('does not reload when sessionStorage is unavailable', () => {
    const replace = vi.fn();
    const storage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => undefined,
    };

    expect(reloadForStaleAssets({ href: 'https://example.com/', replace }, storage)).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });
});
