import type { Appointment, AppointmentRequest, Visit } from './types';
import { CLOSE_REASONS, TOPICS, closeReasonLabel, enquiryKind, enquiryStage } from './enquiry';
import { dateInZone } from './assessment/clinicalPicture';
import type { Paise } from './money';

const DAY_MS = 86_400_000;
/** A first visit newer than this is too recent to say whether the person came back. */
const COME_BACK_DAYS = 14;

export interface DateRange {
  from: string;
  to: string;
}

export interface LabelCount {
  label: string;
  count: number;
}

export interface EnquiryJourney {
  /** Appointment requests received in the range. */
  asked: number;
  booked: number;
  /** Booked, with the appointment still ahead. */
  toCome: number;
  /** Booked less those still to come: the number `came` is out of. */
  dueSoFar: number;
  came: number;
  /** Came, and either has a second visit or first came at least 14 days ago. */
  backEligible: number;
  cameBack: number;
  /** Came too recently to be counted in `backEligible`. */
  tooSoon: number;
  /** Billed to those who came, from the appointment's date onwards. */
  billedPaise: Paise;
  /** Contacted, or given an appointment, within 24 hours. */
  repliedWithinDay: number;
  stillOpen: number;
  whyNot: LabelCount[];
  /** People whose first message was a question (a request with a topic was one too). */
  questions: { total: number; becameRequest: number; answered: number; droppedOut: number; stillOpen: number };
  topics: LabelCount[];
  addedByStaff: number;
  cameOnline: number;
}

/**
 * What became of the enquiries received in `range` (Numbers › Trends). Pure. Dates are the clinic's. Rows closed as
 * duplicates are not people, so they are left out of every count.
 */
export function enquiryJourney(
  requests: readonly AppointmentRequest[],
  appointments: readonly Appointment[],
  visits: readonly Visit[],
  range: DateRange,
  ctx: { now: number; today: string; timeZone: string }
): EnquiryJourney {
  const inRange = requests.filter((r) => {
    if (r.status === 'declined' && r.closedReason === 'duplicate') return false;
    const day = dateInZone(r.createdAt, ctx.timeZone);
    return day >= range.from && day <= range.to;
  });
  const appts = new Map<string, Appointment[]>();
  for (const a of appointments) if (a.requestId) appts.set(a.requestId, [...(appts.get(a.requestId) ?? []), a]);
  const visitsByPatient = new Map<string, Visit[]>();
  for (const v of visits) {
    if (!v.deleted) visitsByPatient.set(v.patientId, [...(visitsByPatient.get(v.patientId) ?? []), v]);
  }
  const recent = dateInZone(new Date(ctx.now - COME_BACK_DAYS * DAY_MS), ctx.timeZone);

  const out: EnquiryJourney = {
    asked: 0,
    booked: 0,
    toCome: 0,
    dueSoFar: 0,
    came: 0,
    backEligible: 0,
    cameBack: 0,
    tooSoon: 0,
    billedPaise: 0,
    repliedWithinDay: 0,
    stillOpen: 0,
    whyNot: [],
    questions: { total: 0, becameRequest: 0, answered: 0, droppedOut: 0, stillOpen: 0 },
    topics: [],
    addedByStaff: 0,
    cameOnline: 0,
  };
  const reasons = new Map<string, number>();
  const topics = new Map<string, number>();
  const billedVisits = new Map<string, Paise>();

  for (const r of inRange) {
    const isRequest = enquiryKind(r) === 'appointment';
    if (!isRequest || r.topic) {
      const q = out.questions;
      q.total += 1;
      if (r.topic) topics.set(r.topic, (topics.get(r.topic) ?? 0) + 1);
      if (isRequest) q.becameRequest += 1;
      else if (r.status === 'pending') q.stillOpen += 1;
      else if (r.closedReason === 'information_only') q.answered += 1;
      else q.droppedOut += 1;
    }
    if (!isRequest) continue;

    out.asked += 1;
    if (r.source === 'online') out.cameOnline += 1;
    else if (r.source === 'staff') out.addedByStaff += 1;

    const mine = appts.get(r.id) ?? [];
    const received = new Date(r.createdAt).getTime();
    const replies = [r.firstContactAt, ...mine.map((a) => a.createdAt)].filter(Boolean) as string[];
    if (replies.some((at) => new Date(at).getTime() - received <= DAY_MS)) out.repliedWithinDay += 1;

    if (r.status === 'pending') out.stillOpen += 1;
    else if (r.status === 'declined') {
      const key = r.closedReason ?? 'not_recorded';
      reasons.set(key, (reasons.get(key) ?? 0) + 1);
    } else if (r.status === 'confirmed') {
      out.booked += 1;
      const arrived = mine
        .filter((a) => a.status === 'arrived')
        .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
      if (!arrived) {
        const ahead = mine.some(
          (a) => (a.status === 'confirmed' || a.status === 'rescheduled') && new Date(a.scheduledAt).getTime() > ctx.now
        );
        if (ahead) out.toCome += 1;
        continue;
      }
      out.came += 1;
      const firstDay = dateInZone(arrived.scheduledAt, ctx.timeZone);
      const since = arrived.patientId
        ? (visitsByPatient.get(arrived.patientId) ?? []).filter((v) => v.visitDate >= firstDay)
        : [];
      for (const v of since) billedVisits.set(v.id, v.actualBillPaise);
      if (since.length >= 2) {
        out.backEligible += 1;
        out.cameBack += 1;
      } else if (firstDay <= recent) out.backEligible += 1;
      else out.tooSoon += 1;
    }
  }

  out.dueSoFar = out.booked - out.toCome;
  out.billedPaise = [...billedVisits.values()].reduce((a, b) => a + b, 0);
  out.whyNot = [...CLOSE_REASONS.map((x) => x.value as string), 'lapsed', 'not_recorded']
    .filter((key) => reasons.has(key))
    .map((key) => ({
      label: key === 'not_recorded' ? closeReasonLabel(null) : closeReasonLabel(key as never),
      count: reasons.get(key)!,
    }))
    .sort((a, b) => b.count - a.count);
  out.topics = TOPICS.filter((t) => topics.has(t.value)).map((t) => ({ label: t.label, count: topics.get(t.value)! }));
  return out;
}

/** What is waiting right now, whatever period the page is showing. */
export function openEnquiries(requests: readonly AppointmentRequest[], today: string) {
  const open = requests.filter((r) => r.status === 'pending');
  return {
    open: open.length,
    callsOverdue: open.filter((r) => r.followUpOn && r.followUpOn < today).length,
    notContacted: open.filter((r) => enquiryStage(r) === 'new').length,
  };
}
