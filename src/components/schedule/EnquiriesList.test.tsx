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
  const fns = { onBook: vi.fn(), onMessage: vi.fn(), onUpdate: vi.fn(), onReopen: vi.fn(), onSeeAll: vi.fn() };
  render(<EnquiriesList table requests={requests} today="2026-11-05" limit={limit} therapistNameFor={(id) => (id ? 'Prem Anand' : null)} sourceNameFor={(id) => (id === 's1' ? 'Google' : null)} bookedNoteFor={bookedNoteFor} {...fns} />);
  return fns;
}

describe('EnquiriesList full page', () => {
  function full(requests: AppointmentRequest[]) {
    render(
      <EnquiriesList full requests={requests} today="2026-11-05" limit={3} therapistNameFor={() => null} sourceNameFor={() => null}
        onBook={vi.fn()} onMessage={vi.fn()} onUpdate={vi.fn()} onReopen={vi.fn()} onSeeAll={vi.fn()} />
    );
  }
  it('lists every open row (no cap)', () => {
    full([req('a'), req('b'), req('c'), req('d', { kind: 'general' })]);
    for (const name of ['a', 'b', 'c', 'd']) expect(screen.getByRole('link', { name: `Call ${name}` })).toBeInTheDocument();
  });
  it('groups by what to do next, what is due first', () => {
    full([
      req('later', { lastContactResult: 'spoke', followUpOn: '2026-11-09' }),
      req('new'),
      req('undated', { lastContactResult: 'spoke' }),
      req('due', { lastContactResult: 'spoke', followUpOn: '2026-11-05' }),
    ]);
    const text = document.body.textContent ?? '';
    const at = ['Follow-up due', 'New enquiries', 'Scheduled follow-ups', 'No follow-up date'].map((h) => text.indexOf(h));
    expect(at.every((n) => n >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(screen.getAllByRole('link', { name: /^Call / }).map((l) => l.getAttribute('aria-label'))).toEqual(['Call due', 'Call new', 'Call later', 'Call undated']);
  });
  it('says how they got in touch, beside the referral source', () => {
    full([req('Meera', { source: 'staff', contactMode: 'walk_in' })]);
    expect(screen.getByText('Walk-in')).toBeInTheDocument();
  });
  it('searches by name or phone digits', () => {
    full([req('Meera', { phone: '9820000111' }), req('Ravi', { phone: '9811112222' })]);
    fireEvent.change(screen.getByLabelText('Search enquiries'), { target: { value: '98200' } });
    expect(screen.queryByText('Ravi')).toBeNull();
    expect(screen.getByText('Meera')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search enquiries'), { target: { value: 'rav' } });
    expect(screen.getByText('Ravi')).toBeInTheDocument();
  });
  it('searches notes, topic and Source too, and says when nothing matches', () => {
    render(
      <EnquiriesList full requests={[req('Meera', { notes: 'Right shoulder' }), req('Ravi', { kind: 'general', topic: 'fees' }), req('Tara', { referringSourceId: 's1' })]} today="2026-11-05" limit={3} therapistNameFor={() => null} sourceNameFor={(id) => (id === 's1' ? 'Google' : null)}
        onBook={vi.fn()} onMessage={vi.fn()} onUpdate={vi.fn()} onReopen={vi.fn()} onSeeAll={vi.fn()} />
    );
    const search = (value: string) => fireEvent.change(screen.getByLabelText('Search enquiries'), { target: { value } });
    search('shoulder');
    expect(screen.getAllByRole('link', { name: /^Call / }).map((r) => r.getAttribute('aria-label'))).toEqual(['Call Meera']);
    search('fees');
    expect(screen.getAllByRole('link', { name: /^Call / }).map((r) => r.getAttribute('aria-label'))).toEqual(['Call Ravi']);
    search('google');
    expect(screen.getAllByRole('link', { name: /^Call / }).map((r) => r.getAttribute('aria-label'))).toEqual(['Call Tara']);
    search('zzz');
    expect(screen.getByText('Nothing matches')).toBeInTheDocument();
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
    expect(screen.getByText('9820000002')).toBeInTheDocument();
    const when = screen.getByText(/Fri, 6 Nov, morning/).parentElement!.parentElement!;
    expect(when).toHaveTextContent('with Prem Anand');
    expect(when).toHaveTextContent('Right shoulder pain');
    expect(when.className).not.toContain('truncate');
    expect(screen.getByRole('link', { name: 'Call Meera' })).toHaveAttribute('href', 'tel:+919820000002');
  });

  it('tags a request from the booking page "Online", and not a staff entry', () => {
    setup([req('web', { source: 'online' }), req('desk', { source: 'staff' }), req('old')]);
    expect(screen.getAllByText('Online')).toHaveLength(1);
  });

  it('says "Already booked for …" on a row whose person has an upcoming appointment', () => {
    setup([req('Ananya'), req('Other')], 3, (r) => (r.name === 'Ananya' ? 'Already booked for Fri, 6 Nov, 9:30 am' : null));
    expect(screen.getAllByText(/Already booked for/)).toHaveLength(1);
  });

  it('Book, WhatsApp and Update each act on their own row', () => {
    const f = setup([req('a', { createdAt: '2026-11-01T10:00:00Z' }), req('b', { createdAt: '2026-11-02T10:00:00Z' })]);
    fireEvent.click(screen.getByRole('button', { name: 'Book b' }));
    fireEvent.click(screen.getByRole('button', { name: 'WhatsApp a' }));
    fireEvent.click(screen.getByRole('button', { name: 'Update a' }));
    expect(f.onBook).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }));
    expect(f.onMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
    expect(f.onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });

  it('puts a past entry nobody has called first, marked "Preferred date passed (3 Nov)", and still lets it be booked', () => {
    const f = setup([req('old', { createdAt: '2026-10-01T10:00:00Z', preferredDate: '2026-11-03' }), req('fresh', { createdAt: '2026-11-04T10:00:00Z' })]);
    const names = screen.getAllByRole('button', { name: /^Book / }).map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Book old', 'Book fresh']);
    expect(screen.getByText('Preferred date passed (3 Nov)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Book old' }));
    expect(f.onBook).toHaveBeenCalledTimes(1);
  });

  it('marks a request made on a full day as Waitlist', () => {
    setup([req('w', { createdAt: '2026-11-04T10:00:00Z', isWaitlist: true }), req('n', { createdAt: '2026-11-04T10:00:00Z' })]);
    expect(screen.getAllByText('Waitlist')).toHaveLength(1);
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
      render(<EnquiriesList table requests={requests} today="2026-11-05" limit={5} now={now} therapistNameFor={() => null} sourceNameFor={() => null} onBook={vi.fn()} onMessage={vi.fn()} onUpdate={vi.fn()} onReopen={vi.fn()} onSeeAll={vi.fn()} />);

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

    it('goes quiet by age once there is a later reminder, and colours the row again when the call is due', () => {
      const spoke = { createdAt: ago(24 * 9), lastContactResult: 'spoke' as const, lastContactAt: ago(20) };
      renderAt([req('waiting', { ...spoke, followUpOn: '2026-11-09' }), req('due', { ...spoke, followUpOn: '2026-11-05' }), req('missed', { ...spoke, followUpOn: '2026-11-03' })]);
      const rowOf = (name: string) => screen.getAllByRole('listitem').find((r) => r.textContent?.includes(name))!;
      expect(rowOf('waiting').className).not.toContain('inset');
      expect(within(rowOf('waiting')).getByText('9 days ago')).toHaveAttribute('data-age', 'normal');
      expect(rowOf('due').className).toContain('var(--amber)');
      expect(rowOf('missed').className).toContain('var(--rust)');
    });

    it('says the preferred date passed on a request whose day has gone', () => {
      renderAt([req('x', { createdAt: ago(1), preferredDate: '2026-11-03' })]);
      expect(screen.getByText('Preferred date passed (3 Nov)')).toBeInTheDocument();
    });
  });

  describe('Enquiries: kinds, contact state, tabs', () => {
    const now = new Date('2026-11-05T12:00:00Z').getTime();
    const renderAt = (requests: AppointmentRequest[]) => {
      const fns = { onBook: vi.fn(), onMessage: vi.fn(), onUpdate: vi.fn(), onReopen: vi.fn(), onSeeAll: vi.fn(), onHistory: vi.fn() };
      render(<EnquiriesList table requests={requests} today="2026-11-05" limit={5} now={now} appointmentLabelFor={(r) => (r.appointmentId === 'ap1' ? 'Appointment Fri, 6 Nov, 9:30 am' : null)} therapistNameFor={() => null} sourceNameFor={(id) => (id === 's1' ? 'Google' : null)} {...fns} />);
      return fns;
    };

    it('every open row has Update, Book and WhatsApp; the filled one is Book, or Update for a general enquiry', () => {
      renderAt([req('appt'), req('ask', { kind: 'general', topic: 'fees', createdAt: '2026-11-02T10:00:00Z' })]);
      const buttonNames = (row: string) =>
        within(screen.getAllByRole('listitem').find((r) => r.textContent?.includes(row))!)
          .getAllByRole('button')
          .map((b) => b.textContent);
      expect(buttonNames('appt')).toEqual(['WhatsApp', 'Update', 'Book']);
      expect(buttonNames('ask')).toEqual(['WhatsApp', 'Update', 'Book']);
      expect(screen.getByRole('button', { name: 'Book appt' }).className).toContain('text-white');
      expect(screen.getByRole('button', { name: 'Update ask' }).className).toContain('text-white');
      expect(screen.getByText('Question about fees')).toBeInTheDocument();
      expect(screen.getByText('Appointment, any day')).toBeInTheDocument();
    });

    it('shows New until contacted, then what to do next, with the last contact and its note', () => {
      renderAt([
        req('fresh'),
        req('talked', { firstContactAt: '2026-11-05T10:00:00Z', lastContactAt: '2026-11-05T10:00:00Z', lastContactResult: 'spoke', lastContactNote: 'Wants Friday', followUpOn: '2026-11-05' }),
        req('later', { lastContactResult: 'no_reply', followUpOn: '2026-11-08' }),
      ]);
      const fresh = screen.getAllByRole('listitem').find((r) => r.textContent?.includes('fresh'))!;
      const talked = screen.getAllByRole('listitem').find((r) => r.textContent?.includes('talked'))!;
      expect(within(fresh).getByText('New')).toBeInTheDocument();
      expect(within(talked).getByText('Follow-up today')).toBeInTheDocument();
      expect(screen.getByText('Follow-up 8 Nov')).toBeInTheDocument();
      expect(talked).toHaveTextContent('Spoke, 2 h ago · Wants Friday');
      expect(talked).toHaveTextContent('Wants Friday');
    });

    it('shows the Source name on a row', () => {
      renderAt([req('a', { referringSourceId: 's1' })]);
      expect(screen.getByText('Google')).toBeInTheDocument();
    });

    it('offers History on Booked and Closed rows that had a contact; an open row has it inside Update', () => {
      const f = renderAt([
        req('fresh', { lastContactResult: 'spoke' }),
        req('done', { status: 'confirmed', appointmentId: 'ap1', lastContactResult: 'spoke' }),
        req('gone', { status: 'declined', closedReason: 'cost', lastContactResult: 'spoke' }),
      ]);
      expect(screen.queryByRole('button', { name: 'Contact history fresh' })).toBeNull();
      fireEvent.click(screen.getByRole('tab', { name: 'Booked 1' }));
      fireEvent.click(screen.getByRole('button', { name: 'Contact history done' }));
      expect(f.onHistory).toHaveBeenCalledWith(expect.objectContaining({ id: 'done' }));
      fireEvent.click(screen.getByRole('tab', { name: 'Closed 1' }));
      expect(screen.getByRole('button', { name: 'Contact history gone' })).toBeInTheDocument();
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
      expect(screen.getByText('Appointment Fri, 6 Nov, 9:30 am')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Book / })).toBeNull();
      fireEvent.click(screen.getByRole('tab', { name: 'Closed 4' }));
      const rowOf = (name: string) => screen.getAllByRole('listitem').find((r) => r.textContent?.includes(name))!;
      expect(rowOf('gone')).toHaveTextContent('Cost');
      expect(rowOf('stale')).toHaveTextContent('Closed automatically');
      expect(rowOf('legacy')).toHaveTextContent('Not recorded');
      expect(within(rowOf('wasBooked')).queryByRole('button', { name: /Reopen/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Reopen gone' }));
      expect(f.onReopen).toHaveBeenCalledWith(expect.objectContaining({ id: 'gone' }));
    });
  });
});

describe('EnquiriesList cards, where there is no room for columns', () => {
  const now = new Date('2026-11-05T12:00:00Z').getTime();
  const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  function cards(requests: AppointmentRequest[]) {
    const f = { onBook: vi.fn(), onMessage: vi.fn(), onUpdate: vi.fn(), onReopen: vi.fn(), onSeeAll: vi.fn(), onHistory: vi.fn() };
    render(<EnquiriesList requests={requests} today="2026-11-05" limit={5} now={now} therapistNameFor={(id) => (id ? 'Prem Anand' : null)} sourceNameFor={() => null} {...f} />);
    return f;
  }
  const card = (name: string) => screen.getAllByRole('listitem').find((r) => r.textContent?.includes(name))!;

  it('says who, what they want and the number to call, with one main button', () => {
    const f = cards([req('Meera', { createdAt: ago(3), preferredTherapistId: 't1', notes: 'Knee pain' }), req('Ravi', { createdAt: ago(2), kind: 'general', topic: 'fees' })]);
    expect(card('Meera')).toHaveTextContent('Appointment, any day, with Prem Anand');
    expect(card('Meera')).toHaveTextContent('Knee pain');
    expect(within(card('Meera')).getByRole('link', { name: 'Call Meera' })).toHaveTextContent('9820000002');
    expect(within(card('Meera')).queryByRole('button', { name: 'Update Meera' })).toBeNull();
    fireEvent.click(within(card('Meera')).getByRole('button', { name: 'Book Meera' }));
    fireEvent.click(within(card('Ravi')).getByRole('button', { name: 'Update Ravi' }));
    expect(f.onBook).toHaveBeenCalledWith(expect.objectContaining({ id: 'Meera' }));
    expect(f.onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: 'Ravi' }));
  });

  it('keeps the other action under the menu', () => {
    const f = cards([req('Meera', { createdAt: ago(3) })]);
    fireEvent.click(screen.getByRole('button', { name: 'More for Meera' }));
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(f.onUpdate).toHaveBeenCalledWith(expect.objectContaining({ id: 'Meera' }));
  });

  it('says how long someone nobody has called has waited, then the follow-up instead', () => {
    cards([req('late', { createdAt: ago(27) }), req('due', { createdAt: ago(60), lastContactResult: 'no_reply', lastContactAt: ago(26), followUpOn: '2026-11-05' })]);
    expect(within(card('late')).getByText(/Waiting/)).toHaveAttribute('data-age', 'amber');
    expect(card('due')).toHaveTextContent('Follow-up today');
    expect(card('due')).toHaveTextContent('No answer, 26 h ago');
    expect(card('due')).not.toHaveTextContent('Waiting');
  });

  it('shows why a closed one ended, and reopens it', () => {
    const f = cards([req('gone', { status: 'declined', closedReason: 'cost', closedAt: '2026-11-04T10:00:00Z' })]);
    fireEvent.click(screen.getByRole('tab', { name: 'Closed 1' }));
    expect(card('gone')).toHaveTextContent('Cost · 4 Nov');
    fireEvent.click(screen.getByRole('button', { name: 'Reopen gone' }));
    expect(f.onReopen).toHaveBeenCalled();
  });
});
