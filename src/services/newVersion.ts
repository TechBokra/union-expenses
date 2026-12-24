const KEY = 'reloaded-for-new-version';

/**
 * After an update, a page that was left open asks for files of the old version that are gone.
 * One reload brings the new version. Not twice within a minute, so a real fault can't loop.
 */
export function reloadWhenOutdated() {
  window.addEventListener('vite:preloadError', () => {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (!navigator.onLine || Date.now() - last < 60_000) return;
    sessionStorage.setItem(KEY, String(Date.now()));
    location.reload();
  });
}
