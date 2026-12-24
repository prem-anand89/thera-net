/**
 * The phase check of notes written before 2026-12-23. Moving on no longer needs one (see `moveOn` in overrides.ts); the
 * shape stays so those notes load, and the phase report and the "Testing due" reminder still read it.
 */
import type { PhaseNumber } from './types';

export interface PhaseCheck {
  /** The phase the pathway was in when the check began. */
  phase: PhaseNumber;
  /** Clinic date, YYYY-MM-DD. */
  startedOn: string;
  by: string;
  marked?: ('chiefComplaint' | 'history')[];
  confirmationsAtStart?: number;
}
