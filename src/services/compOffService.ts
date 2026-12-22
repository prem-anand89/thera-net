import type { UUID } from '@/domain/types';
import { call, needOnline, who, DeskError, type DeskWho } from './deskService';

/**
 * Comp-off: a day worked on an off day, approved by an admin or HR manager as half or a full day of time off. Every call
 * is online only. `comp_off_decide` returns `{ error }` for a refusal; it is thrown here as a `DeskError` carrying the
 * server's own message ("This day has already been decided."). Using a credit is a normal leave request (see leaveService).
 */
export interface CompOffCandidate {
  sessionId: UUID;
  kind: 'therapist' | 'staff';
  personId: UUID;
  name: string;
  /** The clinic day, YYYY-MM-DD. */
  workDate: string;
  hours: number;
  startedAt: string;
  endedAt: string;
}

export interface CompOffBalance {
  kind: 'therapist' | 'staff';
  personId: UUID;
  name: string;
  available: number;
  expiringOn: string | null;
  expiringAmount: number;
}

export interface CompOffCredit {
  id: UUID;
  sessionId: UUID | null;
  workDate: string;
  status: 'approved' | 'declined' | 'revoked';
  /** The session behind an approved credit was changed afterwards: an admin keeps or revokes it. */
  reviewNeeded: boolean;
  amount: number | null;
  remaining: number | null;
  expiresOn: string | null;
  expired: boolean;
  note: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
}

/** An approved credit whose session was changed after approval (waiting for Keep or Revoke). */
export interface CompOffReview {
  creditId: UUID;
  kind: 'therapist' | 'staff';
  personId: UUID;
  name: string;
  workDate: string;
  amount: number;
  remaining: number;
  startedAt: string | null;
  endedAt: string | null;
}

export interface CompOffUse {
  requestId: UUID;
  status: string;
  startDate: string;
  endDate: string;
  days: number;
  dayList: { date: string; part: string }[];
  createdAt: string | null;
}

export interface CompOffSummary {
  available: number;
  expiringNext: { date: string; amount: number } | null;
  credits: CompOffCredit[];
  uses: CompOffUse[];
}

export interface CompOffDecision {
  creditId: UUID;
  status: 'approved' | 'declined';
  expiresOn: string | null;
}

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const kindOf = (v: unknown): 'therapist' | 'staff' | null => (v === 'therapist' || v === 'staff' ? v : null);
const rows = (data: unknown): Row[] => (Array.isArray(data) ? (data as Row[]) : []);

function summary(data: unknown): CompOffSummary {
  const d = (data && typeof data === 'object' && !Array.isArray(data) ? data : {}) as Row;
  const next = d.expiring_next && typeof d.expiring_next === 'object' ? (d.expiring_next as Row) : null;
  const nextDate = next ? str(next.date) : null;
  return {
    available: num(d.available) ?? 0,
    expiringNext: next && nextDate ? { date: nextDate, amount: num(next.amount) ?? 0 } : null,
    credits: rows(d.credits).map((c) => ({
      id: c.id as UUID,
      sessionId: (c.session_id as UUID | null) ?? null,
      workDate: String(c.work_date),
      status: c.status === 'declined' ? 'declined' : c.status === 'revoked' ? 'revoked' : 'approved',
      reviewNeeded: Boolean(c.review_needed),
      amount: num(c.amount),
      remaining: num(c.remaining),
      expiresOn: str(c.expires_on),
      expired: Boolean(c.expired),
      note: str(c.note),
      decidedByName: str(c.decided_by_name),
      decidedAt: str(c.decided_at),
    })),
    uses: rows(d.uses).map((u) => ({
      requestId: u.request_id as UUID,
      status: String(u.status ?? ''),
      startDate: String(u.start_date),
      endDate: String(u.end_date),
      days: num(u.days) ?? 0,
      dayList: rows(u.day_list).map((x) => ({ date: String(x.date), part: String(x.part ?? 'full') })),
      createdAt: str(u.created_at),
    })),
  };
}

export const compOffService = {
  /** Closed off-day sessions with no decision yet (admins and HR managers). */
  async candidates(clinicId: UUID): Promise<CompOffCandidate[]> {
    needOnline('Comp-off needs a connection.');
    return rows(await call('comp_off_candidates', { p_clinic: clinicId })).flatMap((r) => {
      const kind = kindOf(r.kind);
      if (!kind) return [];
      return [
        {
          sessionId: r.session_id as UUID,
          kind,
          personId: r.person_id as UUID,
          name: String(r.name ?? ''),
          workDate: String(r.work_date),
          hours: num(r.hours) ?? 0,
          startedAt: String(r.started_at),
          endedAt: String(r.ended_at),
        },
      ];
    });
  },

  /** Approve as 0.5 or 1 day, or decline (amount is sent as null). A refusal is thrown with the server's message. */
  async decide(sessionId: UUID, approve: boolean, amount: 0.5 | 1 | null, note?: string): Promise<CompOffDecision> {
    needOnline('Deciding needs a connection.');
    const data = (await call('comp_off_decide', {
      p_session: sessionId,
      p_approve: approve,
      p_amount: approve ? amount : null,
      p_note: note?.trim() ? note.trim() : null,
    })) as Row | null;
    if (data && typeof data.error === 'string' && data.error) throw new DeskError(data.error);
    return {
      creditId: (data?.credit_id as UUID) ?? ('' as UUID),
      status: data?.status === 'declined' ? 'declined' : 'approved',
      expiresOn: str(data?.expires_on),
    };
  },

  /** Approved credits whose session was changed afterwards (admins and HR managers). */
  async reviewList(clinicId: UUID): Promise<CompOffReview[]> {
    needOnline('Comp-off needs a connection.');
    return rows(await call('comp_off_review_list', { p_clinic: clinicId })).flatMap((r) => {
      const kind = kindOf(r.kind);
      return kind
        ? [{ creditId: r.credit_id as UUID, kind, personId: r.person_id as UUID, name: String(r.name ?? ''), workDate: String(r.work_date), amount: num(r.amount) ?? 0, remaining: num(r.remaining) ?? 0, startedAt: str(r.started_at), endedAt: str(r.ended_at) }]
        : [];
    });
  },

  /** Take back an approved credit that none of which is used on leave. A refusal is thrown with the server's message. */
  async revoke(creditId: UUID, note?: string): Promise<void> {
    needOnline('Revoking needs a connection.');
    const data = (await call('comp_off_revoke', { p_credit: creditId, p_note: note?.trim() ? note.trim() : null })) as Row | null;
    if (data && typeof data.error === 'string' && data.error) throw new DeskError(data.error);
  },

  /** Keep a credit whose session was changed (clears the review flag). */
  async keep(creditId: UUID): Promise<void> {
    needOnline('Keeping needs a connection.');
    const data = (await call('comp_off_keep', { p_credit: creditId })) as Row | null;
    if (data && typeof data.error === 'string' && data.error) throw new DeskError(data.error);
  },

  /** One row per person with an approved credit (admins and HR managers). */
  async balances(clinicId: UUID): Promise<CompOffBalance[]> {
    needOnline('Comp-off needs a connection.');
    return rows(await call('comp_off_balances', { p_clinic: clinicId })).flatMap((r) => {
      const kind = kindOf(r.kind);
      return kind
        ? [{ kind, personId: r.person_id as UUID, name: String(r.name ?? ''), available: num(r.available) ?? 0, expiringOn: str(r.expiring_on), expiringAmount: num(r.expiring_amount) ?? 0 }]
        : [];
    });
  },

  /** The signed-in person's own balance, credits and uses (last 12 months). */
  async mine(clinicId: UUID): Promise<CompOffSummary> {
    needOnline('Comp-off needs a connection.');
    return summary(await call('my_comp_off', { p_clinic: clinicId }));
  },

  /** One person's whole history (admins and HR managers, or that person). */
  async ledger(clinicId: UUID, person: DeskWho): Promise<CompOffSummary> {
    needOnline('Comp-off needs a connection.');
    const w = who(person);
    return summary(await call('comp_off_ledger', { p_clinic: clinicId, p_therapist: w.p_therapist, p_staff: w.p_staff }));
  },
};
