/**
 * Sports / ACL pathway: shared types (spec 6.1, 6.12, 4). Pure data shapes, no logic.
 * The pathway object lives in the assessment payload (additive, no migration); the test row is
 * read defensively from `payload.objective.tests` (see readMeasure.ts).
 */

export type Side = 'R' | 'L';

export type PathwayKind = 'aclr' | 'revision' | 'nonop';

export type PathwayStatus =
  | 'planned_surgery'
  | 'active'
  | 'paused'
  | 'cleared'
  | 'discharged'
  | 'reinjury'
  | 'referred_back';

/** Only meaningful when status is 'discharged' (left before clearance). */
export type DischargeReason = 'moved' | 'cost' | 'stopped_attending' | 'other';

export type Graft = 'bptb' | 'hamstring' | 'quad_tendon' | 'allograft';

export type OtherProcedure = 'meniscus_repair' | 'mcl' | 'cartilage' | 'lateral_tenodesis';

/** Phase 0 is Pre-op; 1 to 5 are the rehab phases. */
export type PhaseNumber = 0 | 1 | 2 | 3 | 4 | 5;

export type MilestoneKind =
  | 'return_to_running'
  | 'return_to_training'
  | 'first_match'
  | 'return_to_performance';

export interface PathwayMilestone {
  kind: MilestoneKind;
  /** YYYY-MM-DD */
  date: string;
  note?: string;
}

export type PathwayEventType =
  | 'surgery'
  | 'phase_confirmed'
  | 'step_back'
  | 'flare'
  | 'override'
  | 'questionnaire'
  | 'clearance'
  | 'reinjury'
  | 'status_change'
  | 'joined';

export interface PathwayEvent {
  type: PathwayEventType;
  /** YYYY-MM-DD */
  date: string;
  phase?: PhaseNumber;
  note?: string;
}

export interface Pathway {
  kind: PathwayKind;
  status: PathwayStatus;
  dischargeReason?: DischargeReason;
  /** The involved (injured) side. */
  side: Side;
  /** `YYYY-MM` (month only) or `YYYY-MM-DD`. Absent for a non-operative pathway. */
  surgeryDate?: string;
  graft?: Graft;
  procedures?: OtherProcedure[];
  surgeon?: string;
  /** Current phase = latest confirmed. */
  phase: PhaseNumber;
  templateVersion: string;
  milestones: PathwayMilestone[];
  events: PathwayEvent[];
}

export type LandingQuality = 'good' | 'fair' | 'poor';
export type LandingFault = 'knee_collapse' | 'stiff_landing' | 'trunk_lean';

export interface TestSideEntry {
  /** Single value, used when no trials were typed. */
  value?: number;
  trials?: number[];
}

export interface LandingEntry {
  quality?: LandingQuality;
  faults?: LandingFault[];
}

export type FatigueProtocol = 'post_fitness_test' | 'two_min_block' | 'custom';

/** One battery test row inside an assessment or session note (spec section 4). */
export interface TestRow {
  measureId: string;
  /** Side values, always right and left (never "involved / uninvolved"). */
  right?: TestSideEntry;
  left?: TestSideEntry;
  /** Value for tests that have no sides (scores, times). */
  value?: number;
  unit?: string;
  /** Equipment used: hhd, 1rm, isokinetic, none, tape ... */
  tool?: string;
  /** Test position, e.g. "seated 90" ", "supine". */
  position?: string;
  /** Pain during the test, 0 to 10. */
  pain?: number;
  landing?: { R?: LandingEntry; L?: LandingEntry };
  fatigued?: boolean;
  fatigueProtocol?: FatigueProtocol;
  measuredBy?: string;
  /** Body weight at the test, when typed on the row. */
  bodyWeightKg?: number;
  /** Free-text grade (e.g. effusion "Trace"). */
  grade?: string;
  /** 'external' for results typed in from another clinic (join mid-rehab). */
  source?: 'external';
  /** Date for an external result (YYYY-MM-DD). */
  date?: string;
}

export type ConfirmationKind =
  | 'phase_change'
  | 'step_back'
  | 'clearance'
  | 'manual_tick'
  | 'proceed_anyway';

export interface ConfirmationGateRecord {
  gateId: string;
  label: string;
  status: 'met' | 'not_met' | 'not_tested';
  /** The value used, as a plain string for audit. */
  value?: string;
}

/** Stored only when the physio confirms something (spec 6.12). Gate results are otherwise derived. */
export interface ConfirmationSnapshot {
  kind: ConfirmationKind;
  phase: PhaseNumber;
  /** Phase moved to (phase_change / step_back). */
  toPhase?: PhaseNumber;
  gates: ConfirmationGateRecord[];
  thresholdVersion: string;
  by: string;
  /** ISO timestamp. */
  at: string;
  reason?: string;
}
