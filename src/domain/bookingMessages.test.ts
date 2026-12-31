import { describe, expect, it } from 'vitest';
import { followUpMessage, leaveConflictMessage, patientMessage, requestDeclinedMessage, shortPatientName, therapistDayListMessage, therapistMessage } from './bookingMessages';
import { localDateTime } from './schedule';

const at = (date: string, time: string) => localDateTime(date, time).toISOString();

describe('booking messages', () => {
  it('shortens patient names for therapist messages', () => {
    expect(shortPatientName('Priya Nair')).toBe('Priya N.');
    expect(shortPatientName('  Anil   Kumar Rao ')).toBe('Anil R.');
    expect(shortPatientName('Madonna')).toBe('Madonna');
  });

  it('words each patient message', () => {
    const input = { patientName: 'Priya', clinicName: 'BM Physio', scheduledAt: at('2026-10-02', '10:30'), therapistName: 'Dr Asha' };
    expect(patientMessage('booked', input)).toMatch(/^Hi Priya, your appointment at BM Physio with Dr Asha is confirmed for Fri, 2 Oct.*10:30/);
    expect(patientMessage('rescheduled', input)).toContain('has been moved to');
    expect(patientMessage('cancelled', input)).toContain('has been cancelled');
    expect(patientMessage('reminder', input)).toContain('a reminder of your appointment');
  });

  it('says where to come for a clinic visit, and "home visit" for one at home', () => {
    const input = { patientName: 'Priya', clinicName: 'BM Physio', scheduledAt: at('2026-10-02', '10:30'), clinicAddress: '1st floor, Test House,\nTest Road\n' };
    for (const kind of ['booked', 'rescheduled', 'reminder'] as const) expect(patientMessage(kind, input)).toMatch(/\n1st floor, Test House, Test Road$/);
    expect(patientMessage('cancelled', input)).not.toContain('Test Road');
    const home = patientMessage('booked', { ...input, location: 'home' });
    expect(home).toContain('your home visit from BM Physio is confirmed');
    expect(home).not.toContain('Test Road');
    expect(patientMessage('booked', { ...input, clinicAddress: null })).toMatch(/See you then!$/);
  });

  it('never puts the full patient name in therapist messages', () => {
    const text = therapistMessage('booked', { therapistName: 'Asha', patientName: 'Priya Nair', scheduledAt: at('2026-10-02', '10:30') });
    expect(text).toContain('Priya N.');
    expect(text).not.toContain('Nair');
  });

  it('lists a therapist’s day in time order', () => {
    const text = therapistDayListMessage({
      therapistName: 'Asha',
      date: '2026-10-02',
      appointments: [
        { scheduledAt: at('2026-10-02', '11:00'), patientName: 'Rohit Verma', durationMinutes: 30 },
        { scheduledAt: at('2026-10-02', '09:00'), patientName: 'Priya Nair', durationMinutes: 45 },
      ],
    });
    expect(text.split('\n')[0]).toBe('Hi Asha, your 2 appointments on Friday, 2 Oct:');
    expect(text.indexOf('Priya N.')).toBeLessThan(text.indexOf('Rohit V.'));
    expect(text).toContain('(45 min)');
    expect(therapistDayListMessage({ therapistName: 'Asha', date: '2026-10-02', appointments: [] })).toContain('no appointments');
  });
});

describe('requestDeclinedMessage', () => {
  it('thanks the patient, names what they asked for and offers another time', () => {
    const text = requestDeclinedMessage({ patientName: 'Kavin', clinicName: 'BM Physio', requestedFor: 'Sat, 31 Oct, 12:00 PM' });
    expect(text).toContain('Hi Kavin');
    expect(text).toContain('Sat, 31 Oct, 12:00 PM');
    expect(text).toContain('another time');
  });

  it('copes with a request that named no time', () => {
    expect(requestDeclinedMessage({ patientName: 'Kavin', clinicName: 'BM', requestedFor: '' })).toBe(
      "Hi Kavin, thank you for your request at BM. We couldn't fit that time. Reply here and we'll find another time that suits you."
    );
  });
});

describe('followUpMessage', () => {
  const input = { patientName: 'Kavin', clinicName: 'BM Physio', therapistName: 'Dr Asha', date: '2026-10-30' };

  it('asks a patient with a review due what time suits', () => {
    const text = followUpMessage('due', input);
    expect(text).toMatch(/^Hi Kavin, Dr Asha would like to see you for a review around Fri, 30 Oct at BM Physio\./);
    expect(text).toContain('What time suits you?');
  });

  it('asks a missed one whether they still plan to come, and a no-show whether to rebook', () => {
    expect(followUpMessage('missed', input)).toContain('still planning to come in');
    expect(followUpMessage('no_show', input)).toContain('we missed you at BM Physio on Fri, 30 Oct');
  });

  it('copes with no therapist named', () => {
    expect(followUpMessage('due', { ...input, therapistName: null })).toContain('Hi Kavin, we would like to see you');
  });
});

describe('leaveConflictMessage', () => {
  it('asks to find another time and never says why', () => {
    const text = leaveConflictMessage({ patientName: 'Asha', clinicName: 'Calm Physio', scheduledAt: '2026-12-21T10:00:00', therapistName: 'Dr Rao' });
    expect(text).toContain('Hi Asha');
    expect(text).toContain('with Dr Rao');
    expect(text).toContain('another time');
    expect(text.toLowerCase()).not.toContain('leave');
    expect(text.toLowerCase()).not.toContain('sick');
  });
});
