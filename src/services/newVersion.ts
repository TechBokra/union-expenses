const KEY = 'reloaded-for-new-version';
const CHECK_MS = 30 * 60_000;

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

const entry = (html: string) => html.match(/<script[^>]+src="(\/assets\/[^"]+)"/)?.[1];
let outdated = false;
let checkedAt = Date.now();

/** An app kept open for days would go on running old code: look for a new version when the person comes back to it. */
export function watchVersion(): () => void {
  const mine = document.querySelector('script[type=module][src^="/assets/"]')?.getAttribute('src');
  const look = async () => {
    if (!mine || outdated || document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - checkedAt < CHECK_MS) return;
    checkedAt = Date.now();
    // An address the service worker doesn't answer from its cache.
    const res = await fetch('/version-check', { cache: 'no-store' }).catch(() => null);
    const now = res?.ok ? entry(await res.text()) : undefined;
    outdated = !!now && now !== mine;
  };
  document.addEventListener('visibilitychange', look);
  return () => document.removeEventListener('visibilitychange', look);
}

/** Moving to another screen is the safe moment to load the new version: nothing half-written is lost. */
export function reloadIfOutdated() {
  if (!outdated) return;
  outdated = false;
  location.reload();
}
