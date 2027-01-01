import { useEffect, useState } from 'react';
import { isAppleTouch, isHandheld } from '@/app/device';
import { isInstalled } from '@/app/useInstallPrompt';
import { pushState, type PushState } from '@/features/notifications/pushSubscription';
import type { DeviceSteps } from '@/domain/setupGuide';

/**
 * The two setup steps that are about this phone or computer, not the clinic: the home screen and alerts. Undefined while it is
 * being found out; a step that cannot be done here is left out.
 */
export function useDeviceSteps(enabled: boolean): DeviceSteps | undefined {
  const [push, setPush] = useState<PushState | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let gone = false;
    // Asking can take the server, which may be far or offline: the list does not wait for it.
    const late = new Promise<PushState>((resolve) => setTimeout(() => resolve('unsupported'), 1500));
    Promise.race([pushState(), late]).then(
      (s) => !gone && setPush(s),
      () => !gone && setPush('unsupported')
    );
    return () => {
      gone = true;
    };
  }, [enabled]);
  if (!enabled) return {};
  if (push === null) return undefined;
  const installed = isInstalled();
  // An iPhone or iPad can have alerts only from the home screen app, so there the step waits for the one before it.
  const waits = push === 'needs-install' || (push === 'unsupported' && isAppleTouch() && !installed);
  return {
    install: installed ? 'done' : isHandheld() ? 'todo' : undefined,
    alerts: push === 'on' ? 'done' : push === 'default' || (waits && isHandheld()) ? 'todo' : undefined,
  };
}
