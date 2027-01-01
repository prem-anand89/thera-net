import { useEffect, useState } from 'react';
import { isAppleTouch, isHandheld } from './device';

/** Chrome/Edge/Samsung's install event (not in the TS DOM lib). */
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const DISMISS_KEY = 'thera-net:install-nudge-dismissed';
const VISITS_KEY = 'thera-net:install-nudge-visits';
/** "Not now" hides the nudge for two weeks, then it may come back once more. */
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

// Captured once at module load so an event fired before any component mounts isn't lost.
let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    listeners.forEach((notify) => notify());
  });
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode / blocked storage: the nudge just shows again next time.
  }
}

export function isInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

/** The browser's own install window, where it has one (Chrome, Edge, Samsung). `install` says whether it was accepted. */
export function useInstallWindow(): { available: boolean; install: () => Promise<boolean> } {
  const [available, setAvailable] = useState(() => deferred !== null);
  useEffect(() => {
    const notify = () => setAvailable(deferred !== null);
    listeners.add(notify);
    return () => {
      listeners.delete(notify);
    };
  }, []);
  return {
    available,
    async install() {
      if (!deferred) return false;
      const event = deferred;
      await event.prompt();
      const { outcome } = await event.userChoice;
      // One event opens the window once.
      deferred = null;
      listeners.forEach((notify) => notify());
      return outcome === 'accepted';
    },
  };
}

/**
 * Whether to show the "add to home screen" nudge, and how to install.
 * Phones and tablets only, not already installed, from the second visit on, until
 * dismissed on this device. Dismissal is a per-device convenience, so
 * localStorage (with try/catch) is the right place for it.
 */
export function useInstallPrompt() {
  const { available: canPrompt, install } = useInstallWindow();
  const [dismissed, setDismissed] = useState(() => {
    const at = Number(read(DISMISS_KEY) ?? '0');
    return at > 0 && Date.now() - at < SNOOZE_MS;
  });
  const [visits] = useState(() => {
    const next = Number(read(VISITS_KEY) ?? '0') + 1;
    write(VISITS_KEY, String(next));
    return next;
  });

  const show = isHandheld() && !isInstalled() && !dismissed && visits >= 2 && (canPrompt || isAppleTouch());

  return {
    show,
    /** Android/Chrome: native install dialog available. iPhone: show instructions. */
    mode: canPrompt ? ('prompt' as const) : ('ios' as const),
    async install() {
      if (await install()) setDismissed(true);
    },
    dismiss() {
      write(DISMISS_KEY, String(Date.now()));
      setDismissed(true);
    },
  };
}
