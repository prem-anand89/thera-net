import { describe, expect, it } from 'vitest';
import { autoCredits } from './visitLines';
import {
  applyShareChoice,
  clearShareKind,
  isValidSharePct,
  shareCandidates,
  shareChips,
  type ShareFields,
} from './shareChoice';
import type { VisitItem } from './types';

const A = 'therapist-a'; // the visit's primary
const B = 'therapist-b';
const C = 'therapist-c';
const none: ShareFields = { assistingTherapistId: null, sessionShare: null };

/** One live line, built the way the form builds it (`draftLinesToItems`), then run through the real credit maths. */
function line(fields: ShareFields, pricePaise: number, isPackageLine = false): VisitItem {
  return {
    id: 'l1',
    clinicId: 'c1',
    visitId: 'draft',
    position: 0,
    serviceCatalogId: 's1',
    serviceName: 'Service',
    catalogPricePaise: pricePaise,
    pricePaise,
    assistingTherapistId: fields.assistingTherapistId,
    ...(fields.sessionShare
      ? { sessionShareTherapistId: fields.sessionShare.therapistId, sessionSharePct: fields.sessionShare.pct }
      : {}),
    durationMinutes: null,
    isPackageLine,
    deleted: false,
    updatedAt: '',
  };
}
const credits = (fields: ShareFields, rupees: number, isPackage = false) =>
  Object.fromEntries(
    autoCredits([line(fields, rupees * 100, isPackage)], A, rupees * 100, { splitEnabled: true }).map((c) => [
      c.therapistId,
      c.amountPaise / 100,
    ]),
  );

describe('the one Share control gives the same stored fields, and the same money, as the old two controls', () => {
  it('"Did this service" = the old "Done by": the colleague is the deliverer and gets the whole line', () => {
    const next = applyShareChoice(none, { kind: 'did', therapistId: B }, A);
    expect(next).toEqual({ assistingTherapistId: B, sessionShare: null });
    expect(credits(next, 1000)).toEqual({ [A]: 0, [B]: 1000 });
  });

  it.each([
    [50, 500, 500],
    [30, 300, 700],
    [20, 200, 800],
    [33, 330, 670],
  ])('"Helped" at %s%% = the old "Share": they get %s of ₹1,000, the visit therapist keeps %s', (pct, theirs, mine) => {
    const next = applyShareChoice(none, { kind: 'pct', therapistId: B, pct }, A);
    expect(next).toEqual({ assistingTherapistId: null, sessionShare: { therapistId: B, pct } });
    expect(credits(next, 1000)).toEqual({ [A]: mine, [B]: theirs });
  });

  it('a percentage rounds half-up to the rupee, like autoCredits has always done', () => {
    const next = applyShareChoice(none, { kind: 'pct', therapistId: B, pct: 30 }, A);
    expect(credits(next, 1005)).toEqual({ [A]: 703, [B]: 302 }); // 30% of 1,005 = 301.5 → 302
  });

  it('a percentage on a package line moves no money through the visit shares (package attribution handles it)', () => {
    const next = applyShareChoice(none, { kind: 'pct', therapistId: B, pct: 30 }, A);
    expect(next.sessionShare).toEqual({ therapistId: B, pct: 30 });
    expect(credits(next, 4200, true)).toEqual({ [A]: 4200 });
  });

  it('"Did this service" by the visit therapist clears the tag (null means the primary does it)', () => {
    const tagged: ShareFields = { assistingTherapistId: B, sessionShare: null };
    expect(applyShareChoice(tagged, { kind: 'did', therapistId: A }, A)).toEqual(none);
  });

  it('nobody can share a service with the person who does it', () => {
    // B does it: a percentage to B is dropped
    const tagged: ShareFields = { assistingTherapistId: B, sessionShare: null };
    expect(applyShareChoice(tagged, { kind: 'pct', therapistId: B, pct: 30 }, A).sessionShare).toBeNull();
    // the primary does it: a percentage to the primary is dropped
    expect(applyShareChoice(none, { kind: 'pct', therapistId: A, pct: 30 }, A).sessionShare).toBeNull();
  });

  it('making someone the doer drops the percentage they were holding', () => {
    const shared: ShareFields = { assistingTherapistId: null, sessionShare: { therapistId: B, pct: 30 } };
    expect(applyShareChoice(shared, { kind: 'did', therapistId: B }, A)).toEqual({
      assistingTherapistId: B,
      sessionShare: null,
    });
  });

  it('a new percentage replaces the old one; a new "did" replaces the old "did"', () => {
    const shared: ShareFields = { assistingTherapistId: null, sessionShare: { therapistId: B, pct: 30 } };
    expect(applyShareChoice(shared, { kind: 'pct', therapistId: C, pct: 20 }, A).sessionShare).toEqual({
      therapistId: C,
      pct: 20,
    });
    const tagged: ShareFields = { assistingTherapistId: B, sessionShare: null };
    expect(applyShareChoice(tagged, { kind: 'did', therapistId: C }, A).assistingTherapistId).toBe(C);
  });

  it('two colleagues on one line stays possible: C did it and B helped at 30%', () => {
    const both = applyShareChoice(
      applyShareChoice(none, { kind: 'did', therapistId: C }, A),
      { kind: 'pct', therapistId: B, pct: 30 },
      A,
    );
    expect(both).toEqual({ assistingTherapistId: C, sessionShare: { therapistId: B, pct: 30 } });
    expect(credits(both, 1000)).toEqual({ [A]: 0, [C]: 700, [B]: 300 });
    expect(shareChips(both).map((c) => c.kind)).toEqual(['did', 'pct']);
  });

  it('a custom percentage still being typed is kept as NaN, exactly like the old Share box', () => {
    const pending = applyShareChoice(none, { kind: 'pct', therapistId: B, pct: NaN }, A);
    expect(Number.isNaN(pending.sessionShare!.pct)).toBe(true);
    expect(isValidSharePct(pending.sessionShare!.pct)).toBe(false);
  });

  it('only whole numbers from 1 to 99 are valid percentages', () => {
    expect([0, 1, 50, 99, 100, 30.5, -5].map(isValidSharePct)).toEqual([false, true, true, true, false, false, false]);
  });
});

describe('clearing and listing', () => {
  it('× on the "did" chip returns the service to the visit therapist and keeps a percentage to someone else', () => {
    const both: ShareFields = { assistingTherapistId: C, sessionShare: { therapistId: B, pct: 30 } };
    expect(clearShareKind(both, 'did', A)).toEqual({ assistingTherapistId: null, sessionShare: { therapistId: B, pct: 30 } });
  });

  it('× on the "did" chip drops a percentage that was going to the visit therapist (they now do it)', () => {
    const both: ShareFields = { assistingTherapistId: C, sessionShare: { therapistId: A, pct: 30 } };
    expect(clearShareKind(both, 'did', A)).toEqual(none);
  });

  it('× on the percentage chip removes only the percentage', () => {
    const both: ShareFields = { assistingTherapistId: C, sessionShare: { therapistId: B, pct: 30 } };
    expect(clearShareKind(both, 'pct', A)).toEqual({ assistingTherapistId: C, sessionShare: null });
  });

  it('chips list what is stored; an untouched row has none', () => {
    expect(shareChips(none)).toEqual([]);
    expect(shareChips({ assistingTherapistId: B, sessionShare: null })).toEqual([{ kind: 'did', therapistId: B }]);
  });

  it('candidates are the active therapists other than whoever does the service', () => {
    const team = [
      { id: A, active: true },
      { id: B, active: true },
      { id: C, active: false },
    ];
    expect(shareCandidates(team, none, A).map((t) => t.id)).toEqual([B]);
    expect(shareCandidates(team, { assistingTherapistId: B }, A).map((t) => t.id)).toEqual([A]);
  });
});
