import { sameAthleteProfile, type AthleteProfile } from '@/domain/athleteProfile';
import { patientService } from '@/services';

/**
 * One serialized "latest profile" save per patient, shared by everything that edits the athlete profile (the Athlete
 * block and the shank length on the Strength card). Each edit builds on the latest profile committed so far, not on
 * the last-rendered copy, and saves run one after another, so two quick edits from different places both persist.
 */
type Slot = { latest: AthleteProfile | null; pending: number; queue: Promise<void> };
const slots = new Map<string, Slot>();

function slotFor(patientId: string): Slot {
  let s = slots.get(patientId);
  if (!s) {
    s = { latest: null, pending: 0, queue: Promise.resolve() };
    slots.set(patientId, s);
  }
  return s;
}

/** Follow the patient record (front desk edit, our own save landing) unless a save is still in flight. */
export function syncAthleteLatest(patientId: string, live: AthleteProfile | null): void {
  const s = slotFor(patientId);
  if (s.pending === 0) s.latest = live;
}

export function latestAthleteProfile(patientId: string, fallback: AthleteProfile | null): AthleteProfile | null {
  return slotFor(patientId).latest ?? fallback;
}

/** Drops keys whose value is undefined, so the saved object never holds an explicit undefined. */
export function compactProfile(p: AthleteProfile): AthleteProfile {
  return Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as unknown as AthleteProfile;
}

export function commitAthleteProfile(
  patientId: string,
  fallback: AthleteProfile | null,
  build: (cur: AthleteProfile) => AthleteProfile,
  hooks: { onStart?: () => void; onSaved?: (saved: AthleteProfile) => void; onError?: (e: unknown) => void } = {},
): void {
  const s = slotFor(patientId);
  const prior = s.latest ?? fallback;
  const base = prior;
  if (!base) return;
  const clean = compactProfile(build(base));
  if (sameAthleteProfile(clean, prior)) return;
  s.latest = clean;
  s.pending += 1;
  hooks.onStart?.();
  s.queue = s.queue.then(async () => {
    try {
      await patientService.update(patientId, { athleteProfile: clean });
      hooks.onSaved?.(clean);
    } catch (e) {
      if (s.latest === clean) s.latest = prior;
      hooks.onError?.(e);
    } finally {
      s.pending -= 1;
    }
  });
}
