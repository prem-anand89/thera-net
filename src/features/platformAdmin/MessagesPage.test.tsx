// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminClinic } from '@/services/platformAdminService';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ getSupabase: () => ({ rpc: (...a: unknown[]) => rpc(...a) }) }));
const { MessagesPage } = await import('./MessagesPage');

const now = Date.parse('2027-01-10T10:00:00Z');
const at = (days: number) => new Date(now - days * 86_400_000).toISOString();
const clinic = (change: Partial<AdminClinic>) => ({ id: 'c1', name: 'Apex', joinedAt: at(30), tier: 'solo', mark: 'normal', visits: 9, lastVisitSavedAt: at(1), ...change }) as AdminClinic;
const clinics = [clinic({}), clinic({ id: 'c2', name: 'Bay', tier: 'lite', visits: 0, lastVisitSavedAt: null }), clinic({ id: 'c3', name: 'Test', mark: 'test' })];
const calls = (fn: string) => rpc.mock.calls.filter((c) => c[0] === fn).map((c) => c[1]);
beforeEach(() => {
  rpc.mockReset().mockImplementation(async (fn: string, args: { p_clinics?: string[] }) => {
    if (fn === 'admin_audience') return { data: { people: args.p_clinics!.map((id) => ({ email: `${id}@x.com`, name: 'Asha', clinic: 'Apex' })), stopped: 0 }, error: null };
    if (fn === 'admin_broadcasts') return { data: [{ id: 'b1', kind: 'news', subject: 'Old news', at: at(2), total: 3, sent: 2, failing: 1, notDelivered: 1 }], error: null };
    return { data: 2, error: null };
  });
});
afterEach(cleanup);

const write = () => {
  fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Hello {clinic}' } });
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Hi {name}' } });
};

describe('messaging clinics', () => {
  it('counts the people, leaves test clinics out, previews and sends once confirmed', async () => {
    render(<MessagesPage clinics={clinics} now={now} />);
    expect(await screen.findByText('Goes to 2 people.')).toBeInTheDocument();
    expect(calls('admin_audience').at(-1)).toEqual({ p_clinics: ['c1', 'c2'], p_kind: 'notice' });
    expect(await screen.findByText(/2 of 3 sent · 1 being tried again/)).toHaveTextContent('1 not delivered');
    write();
    expect(within(screen.getByRole('group', { name: 'Preview' })).getByText('Hello Apex')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(calls('admin_send_broadcast')).toHaveLength(0);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('2 emails on the way.')).toBeInTheDocument();
    expect(calls('admin_send_broadcast')[0]).toMatchObject({ p_subject: 'Hello {clinic}', p_body: 'Hi {name}', p_kind: 'notice', p_clinics: ['c1', 'c2'] });
    expect(screen.getByLabelText('Subject')).toHaveValue('');
  });

  it('narrows by plan, stage or by hand, and sends a test', async () => {
    render(<MessagesPage clinics={clinics} now={now} />);
    const to = screen.getByLabelText('Send to');
    fireEvent.change(to, { target: { value: 'lite' } });
    await waitFor(() => expect(calls('admin_audience').at(-1)).toMatchObject({ p_clinics: ['c2'] }));
    fireEvent.change(to, { target: { value: 'inUse' } });
    await waitFor(() => expect(calls('admin_audience').at(-1)).toMatchObject({ p_clinics: ['c1'] }));
    fireEvent.change(to, { target: { value: 'pick' } });
    expect(await screen.findByText('Goes to 0 people.')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Bay'));
    fireEvent.click(screen.getByRole('radio', { name: /Product news/ }));
    await waitFor(() => expect(calls('admin_audience').at(-1)).toEqual({ p_clinics: ['c2'], p_kind: 'news' }));
    write();
    fireEvent.click(screen.getByRole('button', { name: 'Send me a test' }));
    expect(await screen.findByText('A test is on its way to your own email.')).toBeInTheDocument();
    expect(calls('admin_send_test')[0]).toMatchObject({ p_kind: 'news' });
  });

  it('starts from a template, waits for the brackets, and asks before replacing typed words', async () => {
    render(<MessagesPage clinics={clinics} now={now} />);
    await screen.findByText('Goes to 2 people.');
    const template = screen.getByLabelText('Start from a template');
    fireEvent.change(template, { target: { value: 'Something new' } });
    expect(screen.getByLabelText('Subject')).toHaveValue('New on TheraNet: [what is new]');
    expect(screen.getByRole('radio', { name: /Product news/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    // Untouched, another goes straight in.
    fireEvent.change(template, { target: { value: 'Ask for feedback' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'My own words' } });
    fireEvent.change(template, { target: { value: 'Add the app again (new icon)' } });
    expect(screen.getByLabelText('Subject')).toHaveValue('My own words');
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(screen.getByLabelText('Subject')).toHaveValue('Get the new TheraNet icon');
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toContain('everything has synced');
  });
});

describe('automatic emails', () => {
  const email = { kind: 'welcome', on: false, subject: 'Welcome, {clinic}', body: 'Hi {name}', sent: 0 };
  beforeEach(() => {
    rpc.mockImplementation(async (fn: string) => {
      if (fn === 'admin_auto_emails') return { data: [email, { ...email, kind: 'upgrade', on: true, subject: 'Pay', body: '{paylink}', sent: 2 }, { ...email, kind: 'alert', subject: 'Ready?', body: 'Log one.' }, { ...email, kind: 'call', body: 'Left: {pending}' }], error: null };
      if (fn === 'admin_audience') return { data: { people: [], stopped: 0 }, error: null };
      return { data: [], error: null };
    });
  });
  const openTab = async () => {
    render(<MessagesPage clinics={clinics} now={now} />);
    fireEvent.click(screen.getByRole('button', { name: 'Automatic' }));
    return screen.findByRole('switch', { name: 'Welcome' });
  };

  it('asks before turning one on, and turns one off at once', async () => {
    const welcome = await openTab();
    fireEvent.click(welcome);
    expect(calls('admin_save_auto_email')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(calls('admin_save_auto_email')[0]).toMatchObject({ p_kind: 'welcome', p_on: true }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Finish your upgrade' })).toBeEnabled());
    fireEvent.click(screen.getByRole('switch', { name: 'Finish your upgrade' }));
    await waitFor(() => expect(calls('admin_save_auto_email')[1]).toMatchObject({ p_kind: 'upgrade', p_on: false }));
  });

  it('the phone alert shows its words before it is turned on, and has nothing to edit', async () => {
    await openTab();
    fireEvent.click(screen.getByRole('switch', { name: 'Setup alert on the phone' }));
    expect(screen.getByText('It will then go by itself: “Ready? Log one.”')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Setup alert on the phone' })).toBeNull();
  });

  it('a setup reminder can name what is left to do', async () => {
    await openTab();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Setup reminder, day 7' }));
    expect(screen.getByText(/\{pending\} lists what the clinic has not set up yet/)).toBeInTheDocument();
  });

  it('edits the wording without changing the switch, and sends a filled-in test', async () => {
    await openTab();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Welcome' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Send me a test' }));
    expect(await dialog.findByText('On its way to your email.')).toBeInTheDocument();
    expect(calls('admin_send_test')[0]).toMatchObject({ p_subject: 'Welcome, Apex Physio', p_body: 'Hi Asha', p_kind: 'notice' });
    fireEvent.change(dialog.getByLabelText('Subject'), { target: { value: 'New words' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls('admin_save_auto_email')[0]).toMatchObject({ p_kind: 'welcome', p_on: false, p_subject: 'New words' }));
  });
});
