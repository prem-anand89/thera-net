// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AppointmentRequest } from '@/domain/types';
import { EnquiriesList } from './EnquiriesList';

afterEach(cleanup);

const req = (id: string, over: Partial<AppointmentRequest> = {}): AppointmentRequest =>
  ({
    id,
    clinicId: 'c1',
    name: id,
    phone: '9820000002',
    email: null,
    preferredTherapistId: null,
    notes: null,
    preferredDate: null,
    preferredTimeText: null,
    status: 'pending',
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '',
    ...over,
  }) as AppointmentRequest;

function setup(requests: AppointmentRequest[], limit = 3, bookedNoteFor?: (r: AppointmentRequest) => string | null) {
  const fns = { onBook: vi.fn(), onMessage: vi.fn(), onContacted: vi.fn(), onClose: vi.fn(), onReopen: vi.fn(), onSeeAll: vi.fn() };
  render(<EnquiriesList requests={requests} today="2026-11-05" limit={limit} therapistNameFor={(id) => (id ? 'Prem Anand' : null)} sourceNameFor={(id) => (id === 's1' ? 'Google' : null)} bookedNoteFor={bookedNoteFor} {...fns} />);
  return fns;
}

describe('EnquiriesList full page', () => {
  function full(requests: AppointmentRequest[]) {
    render(
      <EnquiriesList full requests={requests} today="2026-11-05" limit={3} therapistNameFor={() => null} sourceNameFor={() => null}
        onBook={vi.fn()} onMessage={vi.fn()} onContacted={vi.fn()} onClose={vi.fn()} onReopen={vi.fn()} onSeeAll={vi.fn()} />
    );
  }
  it('lists every open row (no cap) and filters by kind', () => {
    full([req('a'), req('b'), req('c'), req('d', { kind: 'general' })]);
    expect(screen.getAllByRole('listitem').length).toBe(4);
    fireEvent.click(screen.getByRole('button', { name: /General enquiries/ }));
    expect(screen.getAllByRole('listitem').length).toBe(1);
  });
  it('searches by name or phone digits', () => {
    full([req('Meera', { phone: '9820000111' }), req('Ravi', { phone: '9811112222' })]);
    fireEvent.change(screen.getByLabelText('Search enquiries by name or phone'), { target: { value: '98200' } });
    expect(screen.getAllByRole('listitem').length).toBe(1);
    expect(screen.getByText('Meera')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search enquiries by name or phone'), { target: { value: 'rav' } });
    expect(screen.getByText('Ravi')).toBeInTheDocument();
  });
  it('pages closed history 20 at a time', () => {
    const closed = Array.from({ length: 25 }, (_, i) => req(`x${i}`, { status: 'declined', closedAt: `2026-11-0${(i % 4) + 1}T10:00:00Z` }));
    full(closed);
    fireEvent.click(screen.getByRole('tab', { name: /Closed/ }));
    expect(screen.getAllByRole('listitem').length).toBe(21);
    fireEvent.click(screen.getByRole('button', { name: /Show 5 more/ }));
    expect(screen.getAllByRole('listitem').length).toBe(25);
  });
});

describe('EnquiriesList', () => {
  it('shows who, how long ago, the phone, when and with whom, and the reason, with nothing truncated', () => {
    setup([req('Meera', { preferredDate: '2026-11-06', preferredTimeOfDay: 'morning', preferredTherapistId: 't1', notes: 'Right shoulder pain' })]);
    const when = screen.getByText(/Fri, 6 Nov, morning/).parentElement!;
    expect(when).toHaveTextContent('with Prem Anand');
    expect(when).toHaveTextContent('Right shoulder pain');
    expect(when.className).not.toContain('truncate');
    expect(screen.getByRole('link', { name: '9820000002' })).toHaveAttribute('href', 'tel:9820000002');
  });

  it('tags a request from the booking page "Online", and not a staff entry', () => {
    setup([req('web', { source: 'online' }), req('desk', { source: 'staff' }), req('old')]);
    expect(screen.getAllByText('Online')).toHaveLength(1);
  });

  it('says "Already booked for …" on a row whose person has an upcoming appointment', () => {
    setup([req('Ananya'), req('Other')], 3, (r) => (r.name === 'Ananya' ? 'Already booked for Fri, 6 Nov, 9:30 am' : null));
    expect(screen.getAllByText(/Already booked for/)).toHaveLength(1);
  });

  it('Book, WhatsApp and Dismiss each act on their own row', () => {
    const f = setup([req('a', { createdAt: '2026-11-01T10:00:00Z' }), req('b', { createdAt: '2026-11-02T10:00:00Z' })]);
    fireEvent.click(screen.getByRole('button', { name: 'Book b' }));
    fireEvent.click(screen.getByRole('button', { name: 'WhatsApp a' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close a' }));
    expect(f.onBook).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }));
    expect(f.onMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
    expect(f.onClose).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });

  it('puts a past entry last, marked "Preferred date passed (3 Nov)", and still lets it be booked', () => {
    const f = setup([req('old', { createdAt: '2026-10-01T10:00:00Z', preferredDate: '2026-11-03' }), req('fresh', { createdAt: '2026-11-04T10:00:00Z' })]);
    const names = screen.getAllByRole('button', { name: /^Book / }).map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Book fresh', 'Book old']);
    expect(screen.getByText('Preferred date passed (3 Nov)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Book old' }));
    expect(f.onBook).toHaveBeenCalledTimes(1);
  });

  it('caps the list and counts the rest', () => {
    const f = setup([1, 2, 3, 4].map((i) => req(`p${i}`, { createdAt: `2026-11-0${i}T10:00:00Z` })));
    const list = screen.getByRole('list', { name: 'Open enquiries' });
    expect(within(list).getAllByRole('button', { name: /^Book / })).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'See all 4 open enquiries' }));
    expect(f.onSeeAll).toHaveBeenCalled();
  });

  describe('age cues', () => {
    const now = new Date('2026-11-05T12:00:00Z').getTime();
    const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
    const renderAt = (requests: AppointmentRequest[]) =>
      render(<EnquiriesList requests={requests} today="2026-11-05" limit={5} now={now} therapistNameFor={() => null} sourceNameFor={() => null} onBook={vi.fn()} onMessage={vi.fn()} onContacted={vi.fn()} onClose={vi.fn()} onReopen={vi.fn()} onSeeAll={vi.fn()} />);

    it('shows a plain chip when fresh, amber over 24 h and rust over 3 days, with a stripe on the overdue rows', () => {
      renderAt([req('fresh', { createdAt: ago(2) }), req('late', { createdAt: ago(27) }), req('old', { createdAt: ago(24 * 4) })]);
      expect(screen.getByText('2 h ago')).toHaveAttribute('data-age', 'normal');
      expect(screen.getByText('27 h ago')).toHaveAttribute('data-age', 'amber');
      expect(screen.getByText('4 days ago')).toHaveAttribute('data-age', 'rust');
      const rows = screen.getAllByRole('listitem');
      const rowOf = (name: string) => rows.find((r) => r.textContent?.includes(name))!;
      expect(rowOf('fresh').className).not.toContain('inset');
      expect(rowOf('late').className).toContain('var(--amber)');
      expect(rowOf('old').className).toContain('var(--rust)');
    });

    it('says the preferred date passed on a request whose day has gone', () => {
      renderAt([req('x', { createdAt: ago(1), preferredDate: '2026-11-03' })]);
      expect(screen.getByText('Preferred date passed (3 Nov)')).toBeInTheDocument();
    });
  });

  describe('Enquiries: kinds, contact state, tabs', () => {
    const now = new Date('2026-11-05T12:00:00Z').getTime();
    const renderAt = (requests: AppointmentRequest[]) => {
      const fns = { onBook: vi.fn(), onMessage: vi.fn(), onContacted: vi.fn(), onClose: vi.fn(), onReopen: vi.fn(), onSeeAll: vi.fn() };
      render(<EnquiriesList requests={requests} today="2026-11-05" limit={5} now={now} therapistNameFor={() => null} sourceNameFor={(id) => (id === 's1' ? 'Google' : null)} {...fns} />);
      return fns;
    };

    it('an appointment request leads with Book; a general enquiry leads with Contacted and keeps Book second', () => {
      renderAt([req('appt'), req('ask', { kind: 'general', topic: 'fees', createdAt: '2026-11-02T10:00:00Z' })]);
      const buttonNames = (row: string) =>
        within(screen.getAllByRole('listitem').find((r) => r.textContent?.includes(row))!)
          .getAllByRole('button')
          .map((b) => b.textContent);
      expect(buttonNames('appt')).toEqual(['Book', 'Contacted', 'WhatsApp', 'Close']);
      expect(buttonNames('ask')).toEqual(['Contacted', 'Book', 'WhatsApp', 'Close']);
      expect(screen.getByText('General enquiry')).toBeInTheDocument();
      expect(screen.getByText('Fees')).toBeInTheDocument();
    });

    it('shows New until contacted, then Contacted with the last contact and a follow-up that is due', () => {
      renderAt([
        req('fresh'),
        req('talked', { firstContactAt: '2026-11-05T10:00:00Z', lastContactAt: '2026-11-05T10:00:00Z', lastContactResult: 'spoke', lastContactNote: 'Wants Friday', followUpOn: '2026-11-05' }),
      ]);
      const fresh = screen.getAllByRole('listitem').find((r) => r.textContent?.includes('fresh'))!;
      const talked = screen.getAllByRole('listitem').find((r) => r.textContent?.includes('talked'))!;
      expect(within(fresh).getByText('New')).toBeInTheDocument();
      expect(within(talked).getByText('Contacted', { selector: 'span' })).toBeInTheDocument();
      expect(talked).toHaveTextContent('Last contact: Spoke to them, 2 h ago');
      expect(talked).toHaveTextContent('Wants Friday');
      expect(talked).toHaveTextContent('Follow up today (5 Nov)');
    });

    it('shows the Source name on a row', () => {
      renderAt([req('a', { referringSourceId: 's1' })]);
      expect(screen.getByText('Source: Google')).toBeInTheDocument();
    });

    it('Contacted acts on its own row', () => {
      const f = renderAt([req('a')]);
      fireEvent.click(screen.getByRole('button', { name: 'Contacted a' }));
      expect(f.onContacted).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
    });

    it('has Open, Booked and Closed tabs with counts; Closed shows the reason and a Reopen pill', () => {
      const f = renderAt([
        req('open1'),
        req('done', { status: 'confirmed', appointmentId: 'ap1' }),
        req('gone', { status: 'declined', closedReason: 'cost', closedAt: '2026-11-04T10:00:00Z' }),
        req('stale', { status: 'declined', closedReason: 'lapsed', closedAt: '2026-11-03T10:00:00Z' }),
        req('legacy', { status: 'declined' }),
        req('wasBooked', { status: 'declined', appointmentId: 'ap2', closedReason: 'other', closedNote: 'moved' }),
      ]);
      expect(screen.getByRole('tab', { name: 'Open 1' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Booked 1' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('tab', { name: 'Booked 1' }));
      expect(screen.getByText('done')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Book / })).toBeNull();
      fireEvent.click(screen.getByRole('tab', { name: 'Closed 4' }));
      const rowOf = (name: string) => screen.getAllByRole('listitem').find((r) => r.textContent?.includes(name))!;
      expect(rowOf('gone')).toHaveTextContent('Cost');
      expect(rowOf('stale')).toHaveTextContent('Lapsed');
      expect(rowOf('legacy')).toHaveTextContent('Not recorded');
      expect(within(rowOf('wasBooked')).queryByRole('button', { name: /Reopen/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Reopen gone' }));
      expect(f.onReopen).toHaveBeenCalledWith(expect.objectContaining({ id: 'gone' }));
    });
  });
});
