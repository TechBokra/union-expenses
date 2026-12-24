import { create } from 'zustand';
import { supabase } from '../data/supabase';
import { runsInstalled } from './install';

/**
 * Notifications on this device.
 * 'none': can't work here · 'install': an iPhone gets them only after adding the app to the home screen ·
 * 'denied': blocked in the phone's settings.
 */
export type PushState = 'loading' | 'none' | 'install' | 'denied' | 'off' | 'on';

export function pushState(p: { supported: boolean; ios: boolean; installed: boolean; permission: string; subscribed: boolean }): PushState {
  if (p.ios && !p.installed) return 'install';
  if (!p.supported) return 'none';
  if (p.permission === 'denied') return 'denied';
  return p.permission === 'granted' && p.subscribed ? 'on' : 'off';
}

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const usePush = create<{ state: PushState }>(() => ({ state: 'loading' }));
let serverKey = '';

async function currentSubscription() {
  if (!supported()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

async function save(sub: PushSubscription) {
  const { endpoint, keys } = sub.toJSON();
  const { error } = await supabase!.rpc('save_push_subscription', { p_endpoint: endpoint, p_p256dh: keys?.p256dh, p_auth: keys?.auth });
  if (error) throw new Error(error.message);
}

/** Reads where this device stands, and refreshes its address on the server because browsers change it now and then. */
export async function loadPush() {
  if (!supabase) return usePush.setState({ state: 'none' });
  const { data } = await supabase.rpc('push_public_key');
  serverKey = (data as string | null) ?? '';
  if (!serverKey) return usePush.setState({ state: 'none' }); // not switched on for the site
  const sub = await currentSubscription();
  const state = pushState({
    supported: supported(),
    ios: isIos(),
    installed: runsInstalled(),
    permission: supported() ? Notification.permission : 'default',
    subscribed: !!sub,
  });
  if (state === 'on') await save(sub!).catch((e) => console.error('push', e));
  usePush.setState({ state });
}

/** Must run straight from a tap: iPhones refuse to ask otherwise. */
export async function enablePush() {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return usePush.setState({ state: permission === 'denied' ? 'denied' : 'off' });
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey }).catch(() => {
    throw new Error('الموبايل ما قدرش يشغّل الإشعارات. اتأكد من النت وجرّب تاني.');
  });
  await save(sub);
  usePush.setState({ state: 'on' });
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (sub) {
    await supabase!.rpc('drop_push_subscription', { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  }
  usePush.setState({ state: 'off' });
}

/** After signing out, by any route, this phone must not show the building's news. The server drops the dead address on the next send. */
export async function forgetPush() {
  await (await currentSubscription())?.unsubscribe();
  usePush.setState({ state: 'loading' });
}

export async function testPush() {
  const sub = await currentSubscription();
  const { error } = await supabase!.rpc('test_push', { p_endpoint: sub?.endpoint ?? '' });
  if (error) throw new Error(error.message);
}

/** The number on the app's icon. */
export function showUnread(n: number) {
  if (!('setAppBadge' in navigator)) return;
  (n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}
