// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AttendanceSession } from '@/services/attendanceService';
import { csvField, downloadCsv, registerCsv, registerFilename, sessionsCsv } from './csv';
import { buildRegister } from './monthRegister';

const sess = (o: Partial<AttendanceSession> = {}): AttendanceSession => ({
  sessionId: 's1', kind: 'therapist', personId: 'a', name: 'Sama', source: 'desk_pin', atDesk: true, startedAt: '2026-12-15T03:30:00Z', endedAt: '2026-12-15T11:30:00Z',
  endKind: null, needsCheck: false, offDay: false, scheduledStartAt: null, scheduledEndAt: null, clockedByName: null, endedByName: null, edited: false, pendingRequest: null, ...o,
});

afterEach(() => vi.restoreAllMocks());

describe('csvField', () => {
  it('quotes commas, quotes and line breaks (RFC 4180)', () => {
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('a\nb')).toBe('"a\nb"');
    expect(csvField('plain')).toBe('plain');
    expect(csvField(null)).toBe('');
    expect(csvField(3.5)).toBe('3.5');
    expect(csvField('  =1+1')).toBe("'  =1+1");
    expect(csvField(' \t@x')).toBe("' \t@x");
  });
  it.each(['=1+1', '+5', '-5', '@SUM(A1)', '\tx', '\rx'])('guards a formula start %j', (v) => {
    expect(csvField(v).replace(/^"/, '').startsWith("'")).toBe(true);
  });
});

describe('registerCsv', () => {
  const reg = buildRegister({
    year: 2026, month: 12, zone: 'Asia/Kolkata', today: '2026-12-19', now: new Date('2026-12-19T10:00:00Z'), leaveDaysByPerson: new Map(),
    people: [{ key: 't:a', name: '=Sama, Dr', kind: 'therapist', personId: 'a', tracked: true, firstSessionDay: '2026-01-01', workingOn: () => [{ start: 540, end: 1020 }], closedOn: () => false }],
    sessions: [sess(), sess({ sessionId: 's2', startedAt: '2026-12-16T03:30:00Z', endedAt: '2026-12-16T11:30:00Z', needsCheck: true })],
  });
  const text = registerCsv(reg);
  const lines = text.trim().split('\r\n');
  it('has a header with every date and the total columns', () => {
    expect(lines[0].startsWith('Name,2026-12-01,2026-12-02')).toBe(true);
    expect(lines[0].endsWith('2026-12-31,Present days,Absent days,Leave days,Hours')).toBe(true);
  });
  it('guards and quotes the name, and writes codes, check marks and totals', () => {
    expect(lines[1].startsWith(`"'=Sama, Dr",`)).toBe(true);
    expect(lines[1]).toContain(',P,P?,'); // 15th is P, 16th is P and needs a check
    expect(lines[1].endsWith(',16')).toBe(true);
  });
  it('ends with a line break and has one row per person', () => {
    expect(text.endsWith('\r\n')).toBe(true);
    expect(lines).toHaveLength(2);
  });
});

describe('sessionsCsv', () => {
  it('writes clinic-zone times, sources and flags', () => {
    const lines = sessionsCsv([sess({ edited: true })], 'Asia/Kolkata').trim().split('\r\n');
    expect(lines[0]).toBe('Person,Date,In,Out,Hours,Source,How it ended,Needs check,Edited');
    expect(lines[1]).toBe('Sama,2026-12-15,09:00,17:00,8,PIN at the desk,Clocked out,No,Yes');
  });
  it('shows the out date for a night shift, and blanks for one still in', () => {
    const rows = sessionsCsv([sess({ startedAt: '2026-12-14T16:30:00Z', endedAt: '2026-12-15T00:30:00Z', needsCheck: true }), sess({ sessionId: 's3', endedAt: null })], 'Asia/Kolkata').trim().split('\r\n');
    expect(rows[1]).toContain('2026-12-14,22:00,2026-12-15 06:00,8,');
    expect(rows[1]).toContain('Auto-closed,Yes');
    expect(rows[2]).toContain('09:00,,,');
    expect(rows[2]).toContain('Still in');
  });
  it('guards a name that starts like a formula', () => {
    expect(sessionsCsv([sess({ name: '@evil' })], 'UTC')).toContain("'@evil");
  });
});

describe('downloadCsv', () => {
  it('revokes the URL after a second', () => {
    vi.useFakeTimers();
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: revoke });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    downloadCsv('a.csv', 'x');
    vi.advanceTimersByTime(999);
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revoke).toHaveBeenCalledWith('blob:x');
    vi.useRealTimers();
  });
  it('saves a BOM-prefixed UTF-8 blob through a temporary link', async () => {
    let blob: Blob | undefined;
    const create = vi.fn((b: Blob) => ((blob = b), 'blob:x'));
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    downloadCsv(registerFilename(2026, 12), 'a,b\r\n');
    expect(click).toHaveBeenCalledTimes(1);
    expect(document.querySelector('a[download]')).toBeNull();
    expect(blob!.type).toContain('text/csv');
    const bytes = await new Promise<number[]>((res) => {
      const fr = new FileReader();
      fr.onload = () => res(Array.from(new Uint8Array(fr.result as ArrayBuffer)));
      fr.readAsArrayBuffer(blob!);
    });
    expect(bytes.slice(0, 3)).toEqual([0xef, 0xbb, 0xbf]);
  });
  it('names files like attendance-register-2026-12.csv', () => {
    expect(registerFilename(2026, 12)).toBe('attendance-register-2026-12.csv');
    expect(registerFilename(2026, 3)).toBe('attendance-register-2026-03.csv');
  });
});
