// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

let mockPathname = '/workspace';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, ...rest }: { children?: React.ReactNode; [k: string]: unknown }) => (
    <a {...rest}>{children}</a>
  ),
  Outlet: () => <div data-testid="shell-outlet" />,
  useNavigate: () => vi.fn(),
  useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => unknown }) =>
    select({ location: { pathname: mockPathname } }),
}));

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: () => [],
}));

vi.mock('./useSession', () => ({
  useSession: () => ({
    session: { user: { id: 'u1', email: 'doc@example.com', user_metadata: {} } },
    loading: false,
  }),
}));

vi.mock('@/app/useActiveClinic', () => ({
  useActiveClinic: () => ({
    clinic: { id: 'c1', name: 'Physio Clinic', active: true, features: {} },
    clinics: [{ id: 'c1', name: 'Physio Clinic', active: true, features: {} }],
    loading: false,
    needsClinic: false,
    setActiveClinic: vi.fn(),
  }),
}));

vi.mock('./useClinicRole', () => ({
  useClinicRole: () => ({ role: 'admin', loading: false }),
}));

vi.mock('./DepartmentContext', () => ({
  DepartmentProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/components/SyncBadge', () => ({
  SyncBadge: () => <span data-testid="sync-badge" />,
  SyncStatusBanners: () => null,
}));

vi.mock('@/components/NotificationBell', () => ({
  NotificationBell: () => null,
}));

vi.mock('./useSelfPresence', () => ({ SelfPresence: () => null }));
vi.mock('./AccountMenu', () => ({
  AccountMenu: () => <span data-testid="account-menu" />,
}));

vi.mock('./ClinicSwitcher', () => ({
  ClinicSwitcher: () => <span data-testid="clinic-switcher" />,
}));

vi.mock('@/components/DepartmentSwitch', () => ({
  DepartmentSwitch: () => null,
}));

vi.mock('@/components/UpdateBanner', () => ({
  UpdateBanner: () => null,
}));

vi.mock('@/lib/db', () => ({
  ALL_SYNCED_TABLES: [],
  db: {
    meta: {
      get: async () => undefined,
      put: async () => undefined,
    },
  },
}));

vi.mock('@/sync/engine', () => ({
  syncEngine: { start: vi.fn(), stop: vi.fn(), schedule: vi.fn() },
}));

vi.mock('@/lib/persistStorage', () => ({
  requestPersistentStorage: vi.fn(),
}));

vi.mock('@/lib/appHeaderHeight', () => ({
  trackAppHeaderHeight: () => () => {},
}));

vi.mock('@/lib/supabase', () => ({
  getSupabase: () => null,
  publicLogoUrl: () => null,
}));

vi.mock('@/services', () => ({
  repos: {
    therapists: { list: async () => [] },
    appointmentRequests: { countPending: async () => 0 },
  },
}));

import { Shell } from './Shell';

describe('Shell page width tiers and full-width header', () => {
  afterEach(cleanup);

  it('applies form (max-w-5xl) on /visits/new and keeps header full-width without max-w-7xl', () => {
    mockPathname = '/visits/new';
    const { container } = render(<Shell />);

    const headerRow = container.querySelector('header > div');
    expect(headerRow?.className).toContain('w-full');
    expect(headerRow?.className).not.toContain('max-w-7xl');

    const main = container.querySelector('main');
    expect(main?.className).toContain('max-w-5xl');
    expect(main?.className).not.toContain('max-w-7xl');
    expect(main?.className).not.toContain('data-wide-main');
  });

  it('applies standard (max-w-[1440px]) on /patients/x', () => {
    mockPathname = '/patients/x';
    const { container } = render(<Shell />);

    const main = container.querySelector('main');
    expect(main?.className).toContain('max-w-[1440px]');
  });

  it('applies wide (max-w-[1920px] + desktop:px-6) on /schedule', () => {
    mockPathname = '/schedule';
    const { container } = render(<Shell />);

    const main = container.querySelector('main');
    expect(main?.className).toContain('max-w-[1920px]');
    expect(main?.className).toContain('desktop:px-6');
  });
});
