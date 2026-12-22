// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const deleteEq = vi.fn().mockResolvedValue({ error: null });
let maybeSingleResult: { data: { endpoint: string } | null } = { data: { endpoint: 'https://push.example/abc' } };
const maybeSingle = vi.fn(() => Promise.resolve(maybeSingleResult));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    from: () => ({
      delete: () => ({ eq: deleteEq }),
      select: () => ({ eq: () => ({ maybeSingle }) }),
    }),
  }),
}));

import {
  WORKER_NOT_READY_MESSAGE,
  disablePushForThisDevice,
  enablePushForThisDevice,
  pushState,
  whenWorkerActive,
} from './pushSubscription';

afterEach(() => {
  vi.restoreAllMocks();
  deleteEq.mockClear();
  maybeSingle.mockClear();
  maybeSingleResult = { data: { endpoint: 'https://push.example/abc' } };
});

function mockGrantedWithSubscription(unsubscribe = vi.fn()) {
  Object.defineProperty(window, 'PushManager', { value: function () {}, configurable: true });
  Object.defineProperty(window, 'Notification', { value: { permission: 'granted' }, configurable: true });
  Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: false }), configurable: true });
  Object.defineProperty(navigator, 'serviceWorker', {
    value: {
      getRegistration: async () => ({
        pushManager: {
          getSubscription: async () => ({ endpoint: 'https://push.example/abc', unsubscribe }),
        },
      }),
    },
    configurable: true,
  });
}

describe('pushState', () => {
  it('reports unsupported when PushManager is missing', async () => {
    Object.defineProperty(window, 'PushManager', { value: undefined, configurable: true });
    expect(await pushState()).toBe('unsupported');
  });

  it('reports denied when the browser has denied permission', async () => {
    Object.defineProperty(window, 'PushManager', { value: function () {}, configurable: true });
    Object.defineProperty(window, 'Notification', { value: { permission: 'denied' }, configurable: true });
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistration: async () => undefined },
      configurable: true,
    });
    // Not installed and no registration: denied must still win over needs-install.
    Object.defineProperty(window, 'matchMedia', {
      value: () => ({ matches: false }),
      configurable: true,
    });
    expect(await pushState()).toBe('denied');
  });
});

describe('pushState without a service worker', () => {
  it('reports needs-install instead of hanging when no worker is registered', async () => {
    Object.defineProperty(window, 'PushManager', { value: function () {}, configurable: true });
    Object.defineProperty(window, 'Notification', { value: { permission: 'granted' }, configurable: true });
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistration: async () => undefined },
      configurable: true,
    });
    Object.defineProperty(window, 'matchMedia', {
      value: () => ({ matches: false }),
      configurable: true,
    });
    expect(await pushState()).toBe('needs-install');
  });
});

describe('pushState ownership check (shared/kiosk device)', () => {
  it('reports "on" when the local subscription still belongs to the current user', async () => {
    mockGrantedWithSubscription();
    maybeSingleResult = { data: { endpoint: 'https://push.example/abc' } };
    expect(await pushState()).toBe('on');
  });

  it('reports "default", not stale "on", once another user on this device has taken over the endpoint', async () => {
    mockGrantedWithSubscription();
    // RLS scopes select to the caller's own rows, so a reassigned endpoint
    // simply returns no row rather than an error.
    maybeSingleResult = { data: null };
    expect(await pushState()).toBe('default');
  });
});

describe('disablePushForThisDevice', () => {
  it('deletes the row for this endpoint and unsubscribes the browser', async () => {
    const unsubscribe = vi.fn().mockResolvedValue(true);
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: async () => ({
          pushManager: { getSubscription: async () => ({ endpoint: 'https://push.example/abc', unsubscribe }) },
        }),
      },
      configurable: true,
    });
    await disablePushForThisDevice();
    expect(deleteEq).toHaveBeenCalledWith('endpoint', 'https://push.example/abc');
    expect(unsubscribe).toHaveBeenCalled();
  });
});

describe('whenWorkerActive', () => {
  const reg = (active: unknown) => ({ active }) as unknown as ServiceWorkerRegistration;

  it('returns at once when the worker is already active', async () => {
    const r = reg({});
    expect(await whenWorkerActive(r, 50)).toBe(r);
  });

  it('waits for the worker to become active', async () => {
    const ready = reg({});
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { ready: new Promise((res) => setTimeout(() => res(ready), 10)) },
      configurable: true,
    });
    expect(await whenWorkerActive(reg(null), 1000)).toBe(ready);
  });

  it('gives up with null if the worker never activates', async () => {
    Object.defineProperty(navigator, 'serviceWorker', { value: { ready: new Promise(() => {}) }, configurable: true });
    expect(await whenWorkerActive(reg(null), 20)).toBeNull();
  });
});

describe('enablePushForThisDevice when the worker is not active yet', () => {
  it('shows a friendly message instead of the raw browser error', async () => {
    vi.stubEnv('VITE_VAPID_PUBLIC_KEY', 'x');
    Object.defineProperty(window, 'Notification', {
      value: { permission: 'granted', requestPermission: async () => 'granted' },
      configurable: true,
    });
    const subscribe = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        getRegistration: async () => ({ active: null, pushManager: { subscribe } }),
        ready: new Promise(() => {}),
      },
      configurable: true,
    });
    vi.useFakeTimers();
    const result = enablePushForThisDevice().catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(await result).toBe(WORKER_NOT_READY_MESSAGE);
    expect(subscribe).not.toHaveBeenCalled();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
});
