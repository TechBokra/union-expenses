/**
 * The public try-out copy lives under /demo and is a separate world: it never creates the server client, its data is
 * made in the browser and kept for this tab only, and nothing it does touches a visitor's real account in other tabs.
 * Without server settings (local development) the whole app runs this way.
 */
const hasServer = !!import.meta.env.VITE_SUPABASE_URL && !!import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const isDemoPath = (path: string) => /^\/demo(\/|$)/.test(path);

const underDemo = typeof location !== 'undefined' && isDemoPath(location.pathname);
export const isDemo = !hasServer || underDemo;

/** What every address of this copy of the app starts with. */
export const APP_BASE = underDemo ? '/demo' : '';
export const appUrl = (path: string) => `${location.origin}${APP_BASE}${path}`;

/** Where the app keeps its own data in the browser: for good normally, for this tab only in the demo. */
export const appStorage = (): Storage => (isDemo ? sessionStorage : localStorage);
