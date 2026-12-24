import { create } from 'zustand';

/** Chrome's own install dialog. Other browsers don't offer one, so people get written steps instead. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

export type InstallWay = 'prompt' | 'ios' | 'android' | 'none';

/** How this device can install the app. 'none': already installed, or a computer without an install dialog. */
export function installWay(p: { installed: boolean; hasPrompt: boolean; userAgent: string; touchPoints: number }): InstallWay {
  if (p.installed) return 'none';
  if (p.hasPrompt) return 'prompt';
  // iPads introduce themselves as a Mac; a Mac has no touch screen.
  if (/iPhone|iPad|iPod/.test(p.userAgent) || (/Macintosh/.test(p.userAgent) && p.touchPoints > 1)) return 'ios';
  return /Android/.test(p.userAgent) ? 'android' : 'none';
}

export const runsInstalled = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const useInstallState = create<{ event: InstallPromptEvent | null; installed: boolean }>(() => ({ event: null, installed: runsInstalled() }));

// The browser announces it once, early, so listen from the start.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  useInstallState.setState({ event: e as InstallPromptEvent });
});
window.addEventListener('appinstalled', () => useInstallState.setState({ event: null, installed: true }));

export function useInstall() {
  const { event, installed } = useInstallState();
  return {
    way: installWay({ installed, hasPrompt: !!event, userAgent: navigator.userAgent, touchPoints: navigator.maxTouchPoints }),
    async install() {
      await event?.prompt();
      useInstallState.setState({ event: null }); // each event opens the dialog only once
    },
  };
}
