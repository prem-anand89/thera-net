import { useEffect, useState } from 'react';
import { isAppleTouch } from '@/app/device';
import { useInstallWindow } from '@/app/useInstallPrompt';
import { Steps } from '@/components/Steps';
import { btnPrimary, btnSecondary, SheetDialog } from '@/components/ui';
import { enablePushForThisDevice, pushState, type PushState } from '@/features/notifications/pushSubscription';

/** How to put TheraNet on this phone's or tablet's home screen; one press where the browser can do it itself. */
export function InstallSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { available, install } = useInstallWindow();
  const steps = available
    ? ['Press Install below and confirm.', 'Open TheraNet from its new icon.']
    : isAppleTouch()
      ? ['Tap the Share button in your browser.', 'Tap “Add to Home Screen”, then Add.', 'Open TheraNet from its new icon and sign in once more. Your records are there.']
      : ['Open your browser’s menu, usually three dots.', 'Choose “Install app” or “Add to Home screen”.', 'Open TheraNet from its new icon.'];
  return (
    <SheetDialog
      open
      title="Add TheraNet to your home screen"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onDone}>
            {available ? 'Skip' : 'I have added it'}
          </button>
          {available ? (
            <button type="button" className={btnPrimary} onClick={() => void install().then((yes) => yes && onDone())}>
              Install
            </button>
          ) : (
            <button type="button" className={btnPrimary} onClick={onClose}>
              Close
            </button>
          )}
        </>
      }
    >
      <Steps items={steps} />
    </SheetDialog>
  );
}

/** Alerts on this device. An iPhone or iPad asks for the home screen app first, so it says that instead. */
export function AlertsSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void pushState().then(setState, () => setState('unsupported'));
  }, []);
  async function turnOn() {
    setBusy(true);
    setError(null);
    try {
      await enablePushForThisDevice();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not turn on alerts.');
      setBusy(false);
    }
  }
  const ready = state === 'default' || state === 'on';
  return (
    <SheetDialog
      open
      title="Turn on alerts"
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} disabled={busy} onClick={onDone}>
            Skip
          </button>
          <button type="button" className={btnPrimary} disabled={busy || state === null} onClick={() => (ready ? void turnOn() : onClose())}>
            {!ready ? 'Close' : busy ? 'Turning on…' : 'Turn on'}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-[var(--ink)]">
        <p>You get new booking requests and schedule changes. You can hide patient names in Alert settings.</p>
        <p className="text-[var(--muted)]">
          {state === null || ready
            ? 'Your device asks once. Choose Allow.'
            : state === 'denied'
              ? 'Alerts are blocked for TheraNet on this device. Allow them in its settings, then come back.'
              : 'First add TheraNet to your home screen and open it from there. Then turn alerts on.'}
        </p>
      </div>
    </SheetDialog>
  );
}
