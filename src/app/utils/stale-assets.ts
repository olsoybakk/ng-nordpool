/**
 * Recovery from bundles that vanished in a deploy.
 *
 * GitHub Pages serves index.html with `max-age=600`, so a browser can run a stale index.html or
 * main.js whose hashed chunks no longer exist on the server. The inline script in
 * `src/index.html` handles a failed <script>/<link>; this covers the lazy route's dynamic
 * `import()`, which fails as a rejected promise instead. Both share STALE_RELOAD_KEY, so the page
 * reloads at most once per session window — a genuinely broken deploy can't loop.
 */
export const STALE_RELOAD_KEY = 'reloadedForStaleAssets';

/** True for the error a browser raises when a dynamic `import()` of a chunk fails to fetch. */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|Importing a module script failed|ChunkLoadError|error loading dynamically imported module/i.test(
    message,
  );
}

/**
 * Reloads once with a cache-busting `?v=` query, which misses both the browser and CDN cache so a
 * fresh index.html is fetched. Returns false (and does nothing) when a reload was already tried or
 * sessionStorage is unavailable — without the guard we could not prevent a reload loop.
 */
export function reloadForStaleAssets(
  loc: Pick<Location, 'href' | 'replace'> = location,
  storage: Pick<Storage, 'getItem' | 'setItem'> = sessionStorage,
): boolean {
  try {
    if (storage.getItem(STALE_RELOAD_KEY)) return false;
    storage.setItem(STALE_RELOAD_KEY, '1');
  } catch {
    return false;
  }
  const url = new URL(loc.href);
  url.searchParams.set('v', String(Date.now()));
  loc.replace(url.toString());
  return true;
}
