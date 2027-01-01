// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const put = vi.hoisted(() => ({
  state: 'default',
  enable: vi.fn(async () => {}),
  apple: true,
  window: { available: false, install: vi.fn(async () => true) },
}));
vi.mock('@/features/notifications/pushSubscription', () => ({ pushState: async () => put.state, enablePushForThisDevice: put.enable }));
vi.mock('@/app/device', () => ({ isAppleTouch: () => put.apple, isHandheld: () => true }));
vi.mock('@/app/useInstallPrompt', () => ({ useInstallWindow: () => put.window, isInstalled: () => false }));
vi.mock('@/app/clinicContext', () => ({ useClinic: () => ({ id: 'c1' }) }));
vi.mock('@/app/useEntitlements', () => ({ useEntitlements: () => ({ can: () => false }) }));
vi.mock('@/services', () => ({ repos: { catalog: { list: async () => [{ id: 's1', name: 'Physiotherapy', basePricePaise: 80000, active: true }] } } }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a> }));

import { AlertsSheet, InstallSheet } from './DeviceSheets';
import { PracticeVisitSheet } from './PracticeVisitSheet';
import { useDeviceSteps } from './useDeviceSteps';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  put.state = 'default';
  put.apple = true;
  put.window.available = false;
});

describe('the home screen window', () => {
  it('gives an iPhone its steps, and takes the person’s word', () => {
    const onDone = vi.fn();
    render(<InstallSheet onClose={() => {}} onDone={onDone} />);
    expect(screen.getByText('Tap the Share button in your browser.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'I have added it' }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('installs in one press where the browser can', async () => {
    put.window.available = true;
    const onDone = vi.fn();
    render(<InstallSheet onClose={() => {}} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  });
});

describe('the alerts window', () => {
  it('turns alerts on', async () => {
    const onDone = vi.fn();
    render(<AlertsSheet onClose={() => {}} onDone={onDone} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
    expect(put.enable).toHaveBeenCalledOnce();
  });

  it('says why when it could not', async () => {
    put.enable.mockRejectedValueOnce(new Error('Blocked on this phone.'));
    const onDone = vi.fn();
    render(<AlertsSheet onClose={() => {}} onDone={onDone} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText('Blocked on this phone.')).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('on an iPhone not on the home screen yet, says that comes first', async () => {
    put.state = 'needs-install';
    render(<AlertsSheet onClose={() => {}} onDone={() => {}} />);
    expect(await screen.findByText(/First add TheraNet to your home screen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
  });
});

describe('the device steps', () => {
  const Steps = ({ on = true }) => <p>{JSON.stringify(useDeviceSteps(on) ?? 'finding out')}</p>;
  it.each([
    ['needs-install', '{"install":"todo","alerts":"todo"}'],
    ['on', '{"install":"todo","alerts":"done"}'],
    ['denied', '{"install":"todo"}'],
  ])('with alerts %s', async (state, text) => {
    put.state = state;
    render(<Steps />);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });
  it('are not asked once the list was finished here', () => {
    render(<Steps on={false} />);
    expect(screen.getByText('{}')).toBeInTheDocument();
  });
});

describe('the practice visit', () => {
  it('shows what a visit gives, with the clinic’s own service, and offers a real one', async () => {
    const onTried = vi.fn();
    render(<PracticeVisitSheet onClose={() => {}} onTried={onTried} />);
    const save = screen.getByRole('button', { name: 'Save practice visit' });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Pay later' }));
    fireEvent.click(save);
    expect(screen.getByText('The amount stays due until you collect it.')).toBeInTheDocument();
    expect(screen.getByText('This was only practice. Nothing was saved.')).toBeInTheDocument();
    expect(screen.getByText('From there you write the note.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Log a real visit' })).toHaveAttribute('href', '/visits/new');
    expect(onTried).toHaveBeenCalledOnce();
  });
});
